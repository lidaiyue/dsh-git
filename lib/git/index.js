import { isAbs, json, makeFence, parseJson as parseJsonBody } from "../http.js";
import { bustCache, bustRootCache, discoverRepos, failText, gitRoot, loadBranchCounts, loadDiff, loadLog, loadShow, loadState, loadTags } from "./git.js";
import { generateCommitMessage } from "./message.js";
import {
  doCheckout,
  doCherryPick,
  doCommit,
  doCreateBranch,
  doDeleteBranch,
  doInit,
  doMerge,
  doOperation,
  doPull,
  doPush,
  doRenameBranch,
  doRollback,
  doStage
} from "./ops.js";

const STATE_PATH = "/plugins/dsh-git/git/state";
const REPOS_PATH = "/plugins/dsh-git/git/repos";
const TAGS_PATH = "/plugins/dsh-git/git/tags";
const LOG_PATH = "/plugins/dsh-git/git/log";
const SHOW_PATH = "/plugins/dsh-git/git/show";
const DIFF_PATH = "/plugins/dsh-git/git/diff";
const CHECKOUT_PATH = "/plugins/dsh-git/git/checkout";
const PULL_PATH = "/plugins/dsh-git/git/pull";
const MERGE_PATH = "/plugins/dsh-git/git/merge";
const CHERRY_PATH = "/plugins/dsh-git/git/cherry-pick";
const DELETE_PATH = "/plugins/dsh-git/git/branch-delete";
const CREATE_PATH = "/plugins/dsh-git/git/branch-create";
const RENAME_PATH = "/plugins/dsh-git/git/branch-rename";
const OPERATION_PATH = "/plugins/dsh-git/git/operation";
const COMMIT_PATH = "/plugins/dsh-git/git/commit";
const ROLLBACK_PATH = "/plugins/dsh-git/git/rollback";
const STAGE_PATH = "/plugins/dsh-git/git/stage";
const PUSH_PATH = "/plugins/dsh-git/git/push";
const INIT_PATH = "/plugins/dsh-git/git/init";
const MESSAGE_PATH = "/plugins/dsh-git/git/generate-message";
const COUNT_PATH = "/plugins/dsh-git/git/branch-counts";

const MAX_BODY = 256 * 1024;

function parseJson(req, res, fence, peer) {
  return parseJsonBody(req, res, {
    limit: MAX_BODY,
    fence: (r, w) => fence(r, w, peer),
    contentTypeError: "content-type-required"
  });
}

/**
 * The provider/model an auxiliary commit-message call uses when the client
 * names none.
 *
 * Nothing is hard-coded. The session's own model is preferred, because that is
 * the one the user is already talking to and the one whose credentials are
 * certainly present; the deployment default is the fallback. Both are read
 * live, so a model switch in the picker takes effect without a restart.
 */
function defaultRoute(ctx, sessionId) {
  try {
    if (typeof sessionId === "string" && sessionId !== "") {
      const agents = ctx.get("agents");
      const agent = agents && typeof agents.get === "function" ? agents.get(sessionId) : undefined;
      const config = agent && agent.session && typeof agent.session.requestHeader === "function"
        ? agent.session.requestHeader()?.config
        : undefined;
      if (config && typeof config.provider === "string" && typeof config.model === "string") {
        return { provider: config.provider, model: config.model };
      }
    }
  } catch {}
  try {
    const selection = ctx.get("agentDefaultModel");
    const current = selection && typeof selection.currentSelection === "function" ? selection.currentSelection() : null;
    if (current && typeof current.provider === "string" && typeof current.model === "string") {
      return { provider: current.provider, model: current.model };
    }
  } catch {}
  return null;
}

function apply(ctx, gate) {
  // `llm` is captured through its own injection rather than the module-level
  // `inject` list: cordis refuses to read an undeclared service (the error is
  // "cannot get property ... without inject"), but declaring it globally would
  // make the whole Git panel wait on a model provider that a git-only
  // deployment never mounts. Grabbing it here keeps commit-message generation
  // optional — the panel simply reports `llm-unavailable` without one.
  let llmService = null;
  ctx.inject(["llm"], (llmCtx) => {
    llmService = llmCtx.llm;
    llmCtx.effect(() => () => { llmService = null; }, "dsh-git-manager: llm");
  });

  // Optional v0.4 auxiliary-model integration: reuse the user's configured
  // auxiliary model for commit-message generation when no explicit route is
  // requested, falling back cleanly to the session/default model on older
  // runtimes or errors.
  let auxSlot = null;
  ctx.inject(["auxiliaryModel"], (auxCtx) => {
    const bindSlot = auxCtx.auxiliaryModel?.constructor?.bindSlot;
    if (typeof bindSlot !== "function") return;
    let slot;
    try {
      slot = bindSlot(auxCtx, {
        id: "git-commit-message",
        label: { en: "Git commit message", zh: "Git 提交信息" },
        defaultModel: "auxiliary",
        defaultEffort: "lowest"
      }, "bundle");
    } catch {
      return;
    }
    auxSlot = slot;
    auxCtx.effect(() => () => {
      if (auxSlot === slot) auxSlot = null;
    }, "dsh-git-manager: auxiliary model");
  });

  ctx.inject(["webServer"], (webCtx) => {
    // Prefer the host connection fence; fall back to the tight loopback rule.
    const fence = makeFence(ctx);

    /**
     * `git` resolves upward to the real repository root. A cwd inside the
     * opened workspace can still name a parent repo that sits outside it, so
     * that resolved root is gated too. A directory that is not a repository
     * yet (init) has no root to check.
     */
    const ensureGitRootAllowed = async (cwd) => {
      let root;
      try {
        root = await gitRoot(cwd);
      } catch (error) {
        if (/not a git repository/i.test(failText(error))) return { ok: true };
        return { ok: false, error: "git-root-check-failed" };
      }
      if (typeof root !== "string" || root === "") return { ok: false, error: "git-root-check-failed" };
      if (gate === undefined) return { ok: false, error: "cwd-not-workspace" };
      const verdict = await gate.check(root);
      if (verdict.ok) return { ok: true };
      if (verdict.error === "cwd-required") return verdict;
      return { ok: false, error: "repo-outside-workspace" };
    };

    const checkWorkspace = async (cwd) => {
      if (gate === undefined) return { ok: false, error: "cwd-not-workspace" };
      return gate.check(cwd);
    };
    const route = (run, opts = {}) => async (req, res, peer) => {
      const body = await parseJson(req, res, fence, peer);
      if (body === null) return;
      if (!isAbs(body.cwd)) {
        json(res, 400, { error: "cwd-required" });
        return;
      }
      // Git mutates the working tree; the directory and the resolved git root
      // must both sit inside a workspace this host opened.
      const verdict = await checkWorkspace(body.cwd);
      if (!verdict.ok) {
        json(res, verdict.error === "cwd-required" ? 400 : 403, { error: verdict.error });
        return;
      }
      const skipGitRoot = opts.checkGitRoot === false || (opts.checkGitRoot === "unless-all" && body.all === true);
      if (!skipGitRoot) {
        const rootVerdict = await ensureGitRootAllowed(body.cwd);
        if (!rootVerdict.ok) {
          json(res, rootVerdict.error === "cwd-required" ? 400 : 403, { error: rootVerdict.error });
          return;
        }
      }
      try {
        const result = await run(body);
        if (result && result.__httpStatus) {
          const { __httpStatus, ...payload } = result;
          json(res, __httpStatus, payload);
          return;
        }
        json(res, 200, result);
      } catch (error) {
        json(res, 500, { error: failText(error) });
      }
    };

    /**
     * The commit-message route answers NDJSON rather than one JSON body: each
     * model text fragment arrives as `{"delta":"…"}` while it is being written,
     * followed by exactly one terminal `{"ok":…}` row. The browser appends
     * deltas to the message box, so generation reads as typing instead of a
     * multi-second freeze.
     *
     * Failures are reported as a terminal row rather than a non-2xx status,
     * because the status line is already sent by the time a model can fail:
     * honest progress requires committing to 200 before the first delta.
     *
     * Declared before `ROUTES` because the table below calls it while the
     * array is being built; a `const` referenced in its own temporal dead
     * zone throws and aborts the whole registration.
     */
    const messageRoute = () => async (req, res, peer) => {
      const body = await parseJson(req, res, fence, peer);
      if (body === null) return;
      if (!isAbs(body.cwd)) {
        json(res, 400, { error: "cwd-required" });
        return;
      }
      {
        const verdict = await checkWorkspace(body.cwd);
        if (!verdict.ok) {
          json(res, verdict.error === "cwd-required" ? 400 : 403, { error: verdict.error });
          return;
        }
        const rootVerdict = await ensureGitRootAllowed(body.cwd);
        if (!rootVerdict.ok) {
          json(res, rootVerdict.error === "cwd-required" ? 400 : 403, { error: rootVerdict.error });
          return;
        }
      }
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Connection": "keep-alive"
      });
      const send = (row) => {
        try { res.write(JSON.stringify(row) + "\n"); } catch {}
      };
      if (llmService === null) {
        send({ ok: false, error: "llm-unavailable" });
        res.end();
        return;
      }
      // A browser that navigates away must not leave the model call running.
      const controller = new AbortController();
      const onClose = () => controller.abort();
      res.on("close", onClose);
      let fallbackRoute = defaultRoute(ctx, body.sessionId);
      if (!body.route && auxSlot !== null && typeof auxSlot.resolve === "function") {
        try {
          const selection = await auxSlot.resolve(() => defaultRoute(ctx, body.sessionId), controller.signal);
          if (selection && selection.route && typeof selection.route.provider === "string" && typeof selection.route.model === "string") {
            fallbackRoute = selection.route;
          }
        } catch {}
      }
      if (controller.signal.aborted) {
        res.off("close", onClose);
        try { res.end(); } catch {}
        return;
      }
      let result;
      try {
        result = await generateCommitMessage(
          llmService,
          body.cwd,
          { ...body, signal: controller.signal },
          fallbackRoute,
          (text) => send({ delta: text })
        );
      } catch (error) {
        result = { ok: false, error: failText(error) };
      } finally {
        res.off("close", onClose);
      }
      if (controller.signal.aborted) {
        try { res.end(); } catch {}
        return;
      }
      send(result && result.ok === true
        ? { ok: true, message: result.message }
        : { ok: false, error: result && result.error ? String(result.error) : "generation-failed" });
      try { res.end(); } catch {}
    };

    const allowChildRepo = async (repoPath) => {
      if (!isAbs(repoPath)) return false;
      const wv = await checkWorkspace(repoPath);
      if (!wv.ok) return false;
      const rv = await ensureGitRootAllowed(repoPath);
      return rv.ok === true;
    };

    const ROUTES = [
      [STATE_PATH, route((b) => loadState(b.cwd))],
      [COUNT_PATH, route(async (b) => {
        const target = typeof b.root === "string" && b.root !== "" ? b.root : b.cwd;
        if (!isAbs(target)) return { __httpStatus: 400, ok: false, error: "cwd-required" };
        if (target !== b.cwd) {
          const verdict = await checkWorkspace(target);
          if (!verdict.ok) return { __httpStatus: verdict.error === "cwd-required" ? 400 : 403, ok: false, error: verdict.error };
          const rootVerdict = await ensureGitRootAllowed(target);
          if (!rootVerdict.ok) return { __httpStatus: rootVerdict.error === "cwd-required" ? 400 : 403, ...rootVerdict };
        }
        return loadBranchCounts(target);
      })],
      [REPOS_PATH, route(async (b) => {
        const result = await discoverRepos(b.cwd);
        if (!result.ok) return result;
        const verdicts = await Promise.all(result.repos.map((repo) => allowChildRepo(repo.path)));
        const repos = result.repos.filter((repo, index) => verdicts[index]);
        return { ok: true, repos };
      }, { checkGitRoot: false })],
      [TAGS_PATH, route((b) => loadTags(b.cwd))],
      [LOG_PATH, route((b) => loadLog(b.cwd, b))],
      [SHOW_PATH, route((b) => loadShow(b.cwd, b.hash))],
      [CHECKOUT_PATH, route((b) => doCheckout(b.cwd, b.ref))],
      [PULL_PATH, route((b) => doPull(b.cwd, b.ref, { rebase: b.rebase === true, all: b.all === true, allowRepo: allowChildRepo }), { checkGitRoot: "unless-all" })],
      [MERGE_PATH, route((b) => doMerge(b.cwd, b.ref))],
      [CHERRY_PATH, route((b) => doCherryPick(b.cwd, b.hash))],
      [DELETE_PATH, route((b) => doDeleteBranch(b.cwd, b.ref, b.kind))],
      [CREATE_PATH, route((b) => doCreateBranch(b.cwd, b.ref, b.from))],
      [RENAME_PATH, route((b) => doRenameBranch(b.cwd, b.ref, b.to))],
      [OPERATION_PATH, route((b) => doOperation(b.cwd, b.action))],
      [INIT_PATH, route((b) => doInit(b.cwd), { checkGitRoot: false })],
      [DIFF_PATH, route((b) => loadDiff(b.cwd, b.hash, b.path))],
      [COMMIT_PATH, route((b) => doCommit(b.cwd, b.message, b.paths))],
      [ROLLBACK_PATH, route((b) => doRollback(b.cwd, b.paths))],
      [STAGE_PATH, route((b) => doStage(b.cwd, b.paths))],
      [PUSH_PATH, route((b) => doPush(b.cwd, { all: b.all === true, allowRepo: allowChildRepo }), { checkGitRoot: "unless-all" })],
      [MESSAGE_PATH, messageRoute()]
    ];

    webCtx.effect(() => {
      const disposers = ROUTES.map(([path, handler]) => {
        try {
          return webCtx.webServer.register({ kind: "exact", path, handler });
        } catch (error) {
          webCtx.logger?.warn?.(`dsh-git-manager: failed to register ${path}`, error);
          return null;
        }
      });
      return () => {
        for (const dispose of disposers) {
          if (typeof dispose !== "function") continue;
          try { dispose(); } catch {}
        }
        bustCache();
        bustRootCache();
      };
    }, "dsh-git-manager: git routes");
  });
}

export { apply };
