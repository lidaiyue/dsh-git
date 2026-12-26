import { lstat, readdir, realpath, rmdir } from "node:fs/promises";
import { dirname, resolve as resolvePath, sep } from "node:path";
import {
  bustCache,
  bustRootCache,
  discoverRepos,
  failText,
  git,
  gitOk,
  gitOperation,
  loadHeads,
  loadState,
  looksLikeOption,
  notRepoFail,
  refIssue,
  repoRoot,
  safeToken
} from "./git.js";

const repoLocks = new Map();

function withRepoLock(root, fn) {
  const key = resolvePath(String(root || ""));
  const prev = repoLocks.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(() => fn());
  const tail = run.then(() => {}, () => {});
  repoLocks.set(key, tail);
  tail.then(() => {
    if (repoLocks.get(key) === tail) repoLocks.delete(key);
  });
  return run;
}

function outputOf(out) {
  return String(out || "").trim().slice(0, 800);
}

async function runGitUnlocked(root, args, opts) {
  try {
    const out = await git(root, args, opts);
    bustCache(root);
    return { ok: true, output: outputOf(out) };
  } catch (error) {
    return { ok: false, error: failText(error) };
  }
}

async function runGit(cwd, args, opts) {
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, () => runGitUnlocked(found.root, args, opts));
}

/**
 * Why a checkout or merge refused to touch the worktree, or "" if it failed
 * for some other reason.
 *
 * The two wordings git actually emits are kept apart from a generic failure:
 * tracked local edits ("Your local changes…") versus untracked files sitting
 * where the incoming tree wants to write. Only the second needs `-u`.
 */
function blockKind(error) {
  const stderr = error && typeof error.stderr === "string" ? error.stderr : "";
  const text = stderr || (error && error.message ? String(error.message) : "");
  if (!/would be overwritten by (?:checkout|merge)|would be removed by (?:checkout|merge)|before you switch branches|before you merge/i.test(text)) {
    return "";
  }
  return /untracked working tree files/i.test(text) ? "untracked" : "tracked";
}

async function stashTip(root) {
  return (await gitOk(root, ["rev-parse", "-q", "--verify", "refs/stash"])).trim();
}

async function stashPop(root) {
  try {
    return await git(root, ["stash", "pop", "--index"], { timeout: 30000 });
  } catch (indexed) {
    // `--index` refuses before touching the worktree when the index cannot be
    // restored exactly. Only that wording is retried as a plain pop; a content
    // conflict has already applied, and a second pop would apply it again.
    const text = failText(indexed);
    if (!/conflicts in index|Try without --index/i.test(text)) throw indexed;
    return await git(root, ["stash", "pop"], { timeout: 30000 });
  }
}

/**
 * Stash the local changes that blocked `args`, run the command, then restore.
 *
 * Steps: record `refs/stash`; `stash push` (with `-u` only when git named
 * untracked files); retry the same command; `stash pop`. If the command still
 * fails, pop immediately so the worktree is what the user had. A pop conflict
 * after a successful command is reported as `stash-conflict` with `switched`
 * set — the branch (or pull) already moved, and git keeps the stash entry.
 *
 * @returns a result, or null when there was nothing to stash.
 */
async function runKeepingChanges(root, kind, args, timeout) {
  const before = await stashTip(root);
  const stashArgs = ["stash", "push", "-m", "dsh-git-manager: autostash"];
  if (kind === "untracked") stashArgs.push("--include-untracked");
  let pushed;
  try {
    pushed = await git(root, stashArgs, { timeout: 30000 });
  } catch (error) {
    return { ok: false, error: failText(error) };
  }
  if (/No local changes to save/i.test(String(pushed || ""))) return null;
  const after = await stashTip(root);
  if (after === "" || after === before) return null;
  try {
    const out = await git(root, args, { timeout });
    try {
      const popped = await stashPop(root);
      bustCache(root);
      return { ok: true, stashed: true, output: outputOf(String(out || "") + "\n" + String(popped || "")) };
    } catch (error) {
      bustCache(root);
      return { ok: false, switched: true, error: "stash-conflict" };
    }
  } catch (error) {
    const commandError = failText(error);
    try {
      await stashPop(root);
    } catch (again) {
      bustCache(root);
      return { ok: false, error: commandError + " | " + failText(again) };
    }
    bustCache(root);
    return { ok: false, error: commandError };
  }
}

/**
 * Confirm a token really names a branch or tag in this repository.
 *
 * `refIssue` only validates *shape*, and a file name is a perfectly legal ref
 * shape -- but `git checkout <name>` resolves a name that is both a path and a
 * ref as a **path** and overwrites the worktree file, silently discarding
 * uncommitted edits. Revision expressions (`HEAD~1`) are unambiguous refs and
 * discard work the same way. So the name is matched against the refs that
 * actually exist, which is the same universe the branch panel renders:
 * `refs/heads`, `refs/remotes`, `refs/tags`.
 *
 * The match must be EXACT. `for-each-ref refs/heads/<name>` filters by pattern
 * and matches descendants, so a repository holding a branch `data.txt/evil`
 * would report `refs/heads/data.txt` for the query `data.txt` -- and `data.txt`
 * is exactly the file name a checkout would then clobber. `%(refname:lstrip=2)`
 * yields the short name, which is compared for equality instead.
 *
 * @returns true when the exact name is an existing ref of one of those kinds.
 */
async function isKnownRef(root, name) {
  const out = await gitOk(root, [
    "for-each-ref", "--format=%(refname:lstrip=2)",
    "refs/heads", "refs/remotes", "refs/tags"
  ]);
  const wanted = name.replace(/^refs\/(?:heads|remotes|tags)\//, "");
  const names = String(out || "").split("\n");
  for (let i = 0; i < names.length; i++) {
    if (names[i].trim() === wanted) return true;
  }
  return false;
}

async function doCheckout(cwd, ref) {
  const rawTarget = safeToken(ref, "");
  if (rawTarget === "") return { ok: false, error: "ref-required" };
  // A ref, not a revision expression. `HEAD~1`, `main@{yesterday}` and friends
  // are legal `git checkout` arguments that detach HEAD and overwrite
  // uncommitted work, so the same shape gate the branch routes use applies here
  // (ops.js previously only ran `safeToken`, which just blocks a leading "-").
  const issue = refIssue(rawTarget);
  if (issue !== "") return { ok: false, error: issue };
  const target = rawTarget.replace(/^refs\/heads\//, "");
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    if (!(await isKnownRef(found.root, rawTarget))) return { ok: false, error: "ref-missing" };
    // A remote-tracking row ("origin/feature-x") must not be checked out as-is:
    // `git checkout origin/feature-x` detaches HEAD instead of creating the local
    // branch, leaving the panel showing "HEAD" with nothing under local.
    // `--track` names the new local branch after the ref and wires upstream;
    // when the local branch already exists, switch to it instead of detaching.
    let checkoutTarget = target;
    const args = ["checkout"];
    const remoteTrimmed = target.replace(/^refs\/remotes\//, "");
    const slash = remoteTrimmed.indexOf("/");
    if (slash > 0 && !rawTarget.startsWith("refs/heads/")) {
      const remote = remoteTrimmed.slice(0, slash);
      const branch = remoteTrimmed.slice(slash + 1);
      const isLocal = await gitOk(found.root, ["show-ref", "--verify", "refs/heads/" + branch]);
      const isRemote = await gitOk(found.root, ["show-ref", "--verify", "refs/remotes/" + remote + "/" + branch]);
      if (String(isRemote).trim() !== "") {
        if (String(isLocal).trim() === "") args.push("--track");
        else checkoutTarget = branch;
      }
    }
    args.push(checkoutTarget, "--");
    try {
      const out = await git(found.root, args, { timeout: 20000 });
      bustCache(found.root);
      return { ok: true, output: outputOf(out) };
    } catch (error) {
      const kind = blockKind(error);
      if (kind !== "") {
        const recovered = await runKeepingChanges(found.root, kind, args, 20000);
        if (recovered) return recovered;
      }
      return { ok: false, error: failText(error) };
    }
  });
}

/**
 * Whether `<remote>` still has `<branch>` on the server.
 *
 * The panel draws remote rows from `refs/remotes`, which only changes on fetch,
 * so a branch someone else deleted keeps showing up and `git push --delete`
 * then fails with "remote ref does not exist". Probing first turns that into a
 * local cleanup instead of an error.
 *
 * @returns "yes" | "no" | "unknown" — "unknown" covers auth/network failures,
 *   where the push must still be attempted rather than assumed gone.
 */
async function remoteBranchState(root, remote, branch) {
  try {
    const out = await git(root, ["ls-remote", "--exit-code", "--heads", remote, "refs/heads/" + branch], { timeout: 30000 });
    return String(out || "").trim() === "" ? "no" : "yes";
  } catch (error) {
    // `--exit-code` exits 2 with empty stderr when nothing matched; any other
    // failure (auth, unreachable host, bad remote) is not evidence of absence.
    if (error && error.code === 2 && !String(error.stderr || "").trim()) return "no";
    return "unknown";
  }
}

/** Drop a stale `refs/remotes/<remote>/<branch>`; a missing ref is not an error. */
async function dropTrackingRef(root, remote, branch) {
  await gitOk(root, ["update-ref", "-d", "refs/remotes/" + remote + "/" + branch]);
}

async function doDeleteBranch(cwd, ref, kind) {
  const target = safeToken(ref, "");
  if (target === "") return { ok: false, error: "ref-required" };
  if (refIssue(target) !== "") return { ok: false, error: "branch-invalid" };
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    try {
      const heads = await loadHeads(found.root);
      if (heads.error) return heads.error;
      if (kind === "remote") {
        // Remote-tracking row: the branch part is everything after <remote>/, and
        // the remote itself must be a real remote -- never a leading path segment
        // guessed from the name.
        const cut = target.indexOf("/");
        const remote = cut > 0 ? safeToken(target.slice(0, cut), "") : "";
        const branch = cut > 0 ? safeToken(target.slice(cut + 1), "") : "";
        if (remote === "" || branch === "") return { ok: false, error: "branch-invalid" };
        const remotes = (await gitOk(found.root, ["remote"])).split("\n").map((line) => line.trim()).filter(Boolean);
        if (!remotes.includes(remote)) return { ok: false, error: "branch-invalid" };
        // The row may be stale: someone else already deleted the branch on the
        // server. Clean up the local tracking ref and report success instead of
        // surfacing `remote ref does not exist`.
        if (await remoteBranchState(found.root, remote, branch) === "no") {
          await dropTrackingRef(found.root, remote, branch);
          bustCache(found.root);
          return { ok: true, pruned: true };
        }
        try {
          await git(found.root, ["push", "--delete", "--", remote, "refs/heads/" + branch], { timeout: 30000 });
        } catch (error) {
          // Same stale-row case, when the probe was inconclusive (or the branch
          // went away between the probe and the push). Match only "remote ref
          // does not exist" so protected-branch / hook rejections are not
          // misclassified as pruned.
          if (!/remote ref does not exist/i.test(failText(error))) throw error;
          await dropTrackingRef(found.root, remote, branch);
          bustCache(found.root);
          return { ok: true, pruned: true };
        }
      } else {
        // Local row. "/" is legal in a local branch name (`feature/login`), so the
        // name is matched against the real branch list instead of being split on
        // it -- proven present first, which also makes a stale UI row fail loudly
        // rather than being reinterpreted as a remote.
        if (!(heads.local || []).some((b) => b.name === target)) return { ok: false, error: "branch-missing" };
        if (heads.head === target) return { ok: false, error: "current-branch" };
        await git(found.root, ["branch", "-d", target], { timeout: 15000 });
      }
      bustCache(found.root);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: failText(error) };
    }
  });
}

async function doCreateBranch(cwd, ref, startPoint) {
  const name = typeof ref === "string" ? ref.trim() : "";
  const issue = refIssue(name);
  if (issue !== "") return { ok: false, error: issue };
  const from = typeof startPoint === "string" ? safeToken(startPoint, "") : "";
  if (typeof startPoint === "string" && startPoint.trim() !== "" && from === "") {
    return { ok: false, error: "ref-invalid" };
  }
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    const heads = await loadHeads(found.root);
    if (heads.error) return heads.error;
    if ((heads.local || []).some((b) => b.name === name)) return { ok: false, error: "branch-exists" };
    try {
      await git(heads.root, ["check-ref-format", "--branch", name], { timeout: 5000 });
    } catch {
      return { ok: false, error: "branch-invalid" };
    }
    const args = ["checkout", "-b", name];
    if (from !== "" && !heads.unborn) args.push(from);
    try {
      await git(heads.root, args, { timeout: 20000 });
      bustCache(heads.root);
      return { ok: true, created: name };
    } catch (error) {
      const kind = blockKind(error);
      if (kind !== "") {
        const recovered = await runKeepingChanges(heads.root, kind, args, 20000);
        if (recovered) return recovered.ok ? { ...recovered, created: name } : recovered;
      }
      return { ok: false, error: failText(error) };
    }
  });
}

async function doRenameBranch(cwd, ref, next) {
  const from = safeToken(ref, "");
  const to = typeof next === "string" ? next.trim() : "";
  if (from === "") return { ok: false, error: "ref-required" };
  const issue = refIssue(to);
  if (issue !== "") return { ok: false, error: issue };
  if (from === to) return { ok: false, error: "branch-same" };
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    const heads = await loadHeads(found.root);
    if (heads.error) return heads.error;
    const isCurrent = from === heads.head;
    if (!isCurrent && !(heads.local || []).some((b) => b.name === from)) return { ok: false, error: "branch-missing" };
    if ((heads.local || []).some((b) => b.name === to)) return { ok: false, error: "branch-exists" };
    try {
      try {
        await git(heads.root, ["check-ref-format", "--branch", to], { timeout: 5000 });
      } catch {
        return { ok: false, error: "branch-invalid" };
      }
      await git(heads.root, ["branch", "-m", from, to], { timeout: 15000 });
      bustCache(heads.root);
      return { ok: true, renamed: to };
    } catch (error) {
      return { ok: false, error: failText(error) };
    }
  });
}

async function doOperation(cwd, action) {
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    const operation = await gitOperation(found.root);
    const kind = operation && operation.kind ? operation.kind : "";
    if (kind === "") return { ok: false, error: "no-operation" };
    if (action !== "abort" && action !== "continue") return { ok: false, error: "action-invalid" };
    const wantAbort = action === "abort";
    const cmds = {
      merge: wantAbort ? ["merge", "--abort"] : ["merge", "--continue"],
      "cherry-pick": wantAbort ? ["cherry-pick", "--abort"] : ["cherry-pick", "--continue"],
      revert: wantAbort ? ["revert", "--abort"] : ["revert", "--continue"],
      rebase: wantAbort ? ["rebase", "--abort"] : ["rebase", "--continue"]
    };
    const args = cmds[kind];
    if (args === undefined) return { ok: false, error: "no-operation" };
    try {
      const out = await git(found.root, args, { timeout: 60000, env: { GIT_EDITOR: "true" } });
      bustCache(found.root);
      return { ok: true, output: String(out || "").trim().slice(0, 800) };
    } catch (error) {
      return { ok: false, error: failText(error) };
    }
  });
}

async function doInit(cwd) {
  let lockKey = cwd;
  try {
    lockKey = await realpath(cwd);
  } catch {
    // Fall back to cwd if realpath fails.
  }
  return withRepoLock(lockKey, async () => {
    try {
      await lstat(resolvePath(cwd, ".git"));
      return { ok: true, created: false };
    } catch {}
    try {
      const out = await git(cwd, ["init"], { timeout: 20000 });
      bustRootCache(cwd);
      bustCache();
      return { ok: true, created: true, output: String(out || "").trim().slice(0, 800) };
    } catch (error) {
      return { ok: false, error: failText(error) };
    }
  });
}

/**
 * `git pull` arguments: merge (OpenIDEA's default) or rebase, plus an optional
 * `remote/branch` ref. `--autostash` is kept so a dirty worktree does not abort
 * the fetch/merge half of the pull.
 */
function pullArgs(ref, rebase) {
  const args = rebase === true
    ? ["pull", "--autostash", "--rebase"]
    : ["pull", "--autostash", "--no-rebase", "--ff"];
  const token = safeToken(ref, "");
  if (token === "") {
    // An empty/absent ref means a bare pull. A ref that was supplied but
    // rejected by safeToken (e.g. a leading "-") must not silently degrade
    // into one -- fail loudly instead.
    if (typeof ref === "string" && ref.trim() !== "") return { ok: false, error: "ref-invalid" };
    return { ok: true, args };
  }
  const slash = token.indexOf("/");
  if (slash <= 0 || slash === token.length - 1) return { ok: false, error: "ref-required" };
  // Both halves become separate argv elements. `safeToken` on the whole string
  // only rejects a leading "-", so `origin/--upload-pack=/x` used to reach git
  // as two args and execute an arbitrary program. Validate each half on its own.
  const remote = safeToken(token.slice(0, slash), "");
  const branch = safeToken(token.slice(slash + 1), "");
  if (remote === "" || branch === "") return { ok: false, error: "ref-invalid" };
  if (refIssue(remote) !== "" || refIssue(branch) !== "") return { ok: false, error: "ref-invalid" };
  args.push(remote, branch);
  return { ok: true, args, remote, branch };
}

function defaultPushRemote(remotes) {
  const names = [];
  if (Array.isArray(remotes)) {
    for (let i = 0; i < remotes.length; i++) {
      const name = String(remotes[i] || "").trim();
      if (name !== "") names.push(name);
    }
  }
  if (names.includes("origin")) return "origin";
  return names[0] || "";
}

/**
 * `git push` arguments. A branch with an upstream is a plain push; one without
 * sets upstream on `origin` (or the first remote), matching OpenIDEA's
 * `set_upstream: true when !tracked`.
 */
function pushArgs(opts) {
  const options = opts === undefined || opts === null ? {} : opts;
  if (options.tracked === true) return { ok: true, args: ["push"] };
  const branch = typeof options.branch === "string" ? options.branch.trim() : "";
  if (branch === "") return { ok: false, error: "detached-head" };
  if (refIssue(branch) !== "") return { ok: false, error: "ref-invalid" };
  const remote = defaultPushRemote(options.remotes);
  if (remote === "") return { ok: false, error: "no-remote" };
  if (looksLikeOption(remote) || remote.includes("\0") || /\s/.test(remote)) {
    return { ok: false, error: "ref-invalid" };
  }
  return { ok: true, args: ["push", "-u", "--", remote, "refs/heads/" + branch] };
}

function summarizeRepoOps(results) {
  const list = Array.isArray(results) ? results : [];
  const failed = [];
  for (let i = 0; i < list.length; i++) {
    if (!list[i] || list[i].ok !== true) failed.push(list[i]);
  }
  const summary = { ok: list.length > 0 && failed.length === 0, all: true, results: list };
  if (!summary.ok) {
    summary.error = list.length === 0 ? "not-a-repo" : (failed.length === list.length ? "all-failed" : "partial-failure");
  }
  return summary;
}

async function runOnDiscoveredRepos(cwd, runOne, allowRepo) {
  const discovered = await discoverRepos(cwd);
  let repos = discovered && Array.isArray(discovered.repos) ? discovered.repos : [];
  if (typeof allowRepo === "function" && repos.length > 0) {
    const checks = await Promise.all(repos.map((repo) => allowRepo(repo.path)));
    repos = repos.filter((_, index) => checks[index] === true);
  }
  if (repos.length === 0) {
    return {
      ok: false,
      all: true,
      results: [],
      error: discovered && discovered.error ? discovered.error : "not-a-repo"
    };
  }
  // Pull/push across repositories is network-bound and independent per repo;
  // a small bounded worker pool keeps results in discovery order while not
  // serializing up to MAX_REPOS remote round trips.
  const results = new Array(repos.length);
  const CONCURRENCY = 3;
  let cursor = 0;
  const work = async () => {
    while (cursor < repos.length) {
      const i = cursor++;
      const repo = repos[i];
      const path = repo && repo.path ? repo.path : "";
      const name = repo && repo.name ? String(repo.name) : path;
      let result;
      try {
        result = await runOne(path);
      } catch (error) {
        result = { ok: false, error: failText(error) };
      }
      const row = {
        name: name || path,
        path,
        ok: !!(result && result.ok === true)
      };
      if (result && result.ok === false) row.error = result.error || "failed";
      if (result && result.switched === true) row.switched = true;
      if (result && result.output) row.output = result.output;
      results[i] = row;
    }
  };
  const workers = [];
  for (let i = 0; i < Math.min(CONCURRENCY, repos.length); i += 1) workers.push(work());
  await Promise.all(workers);
  return summarizeRepoOps(results);
}

async function doPull(cwd, ref, options) {
  const opts = options === undefined || options === null ? {} : options;
  if (opts.all === true) {
    return runOnDiscoveredRepos(cwd, (path) => doPull(path, ref, { rebase: opts.rebase === true }), opts.allowRepo);
  }
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    // `--autostash` is what stops a dirty worktree from aborting the merge half
    // of pull. A clean apply is a normal success; a conflict means the branch
    // already moved and git kept the stash entry.
    //
    // An explicit `remote/branch` ref (when the caller supplies one) runs as
    // `git pull <remote> <branch>`. A bare pull needs an upstream. Merging the
    // remote's default branch in that case would rewrite a branch the user
    // never pointed at, so the tracking error is returned as-is.
    const planned = pullArgs(ref, opts.rebase === true);
    if (!planned.ok) return planned;
    // A shaped ref still has to name a real remote. Otherwise a caller can feed
    // an arbitrary argv element as the remote half; `pullArgs` blocks options but
    // the remote list is the authority on what may be passed to `git pull`.
    if (planned.remote !== undefined) {
      const remotes = String(await gitOk(found.root, ["remote"])).split("\n").map((line) => line.trim()).filter(Boolean);
      if (!remotes.includes(planned.remote)) return { ok: false, error: "ref-invalid" };
    }
    const args = planned.args;
    const run = async (pullArgs) => {
      const out = await git(found.root, pullArgs, { timeout: 60000 });
      // git exits 0 even when applying the autostash conflicts. The conflict
      // markers and the kept stash entry are the signal; stderr is discarded by
      // a successful spawn.
      const unmerged = (await gitOk(found.root, ["diff", "--name-only", "--diff-filter=U"])).trim();
      bustCache(found.root);
      if (unmerged !== "") return { ok: false, switched: true, error: "stash-conflict" };
      return { ok: true, output: outputOf(out) };
    };
    try {
      return await run(args);
    } catch (error) {
      const text = failText(error);
      if (/Applying autostash resulted in conflicts|stash entry is kept/i.test(text)) {
        bustCache(found.root);
        return { ok: false, switched: true, error: "stash-conflict" };
      }
      const kind = blockKind(error);
      if (kind !== "") {
        const recovered = await runKeepingChanges(found.root, kind, args, 60000);
        if (recovered) return recovered;
      }
      return { ok: false, error: text };
    }
  });
}

async function doCherryPick(cwd, hash) {
  const id = safeToken(hash, "");
  if (!/^[0-9a-fA-F]{7,40}$/.test(id)) return { ok: false, error: "hash-required" };
  return runGit(cwd, ["cherry-pick", id], { timeout: 30000 });
}

async function doMerge(cwd, ref) {
  const target = safeToken(ref, "");
  if (target === "") return { ok: false, error: "ref-required" };
  // Same revision-expression gate as checkout: `git merge HEAD~1` rewrites the
  // worktree and can leave conflicts, which is not what "merge that branch"
  // means.
  const issue = refIssue(target);
  if (issue !== "") return { ok: false, error: issue };
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    // `git merge <path>` is not a pathspec form either -- a bare file name is
    // resolved as a ref and fails, but the guard keeps the accepted vocabulary
    // identical to checkout's instead of relying on git's own error.
    if (!(await isKnownRef(found.root, target))) return { ok: false, error: "ref-missing" };
    const head = (await gitOk(found.root, ["symbolic-ref", "--quiet", "--short", "HEAD"])).trim();
    if (head !== "" && target === head) return { ok: false, error: "already-on-branch" };
    try {
      const out = await git(found.root, ["merge", "--no-edit", target], { timeout: 30000 });
      bustCache(found.root);
      return { ok: true, output: String(out || "").trim().slice(0, 800) };
    } catch (error) {
      return { ok: false, error: failText(error) };
    }
  });
}

const PATH_CHUNK_SIZE = 200;

function chunkList(items, size = PATH_CHUNK_SIZE) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function safePaths(paths) {
  if (!Array.isArray(paths)) return [];
  const out = [];
  for (let i = 0; i < paths.length; i++) {
    const raw = paths[i];
    if (typeof raw !== "string" || raw === "" || raw.trim() === "" || raw.includes("\0")) continue;
    if (literalPathspec(raw) === "") continue;
    out.push(raw);
  }
  return out;
}

async function doStage(cwd, paths) {
  const files = safePaths(paths);
  if (files.length === 0) return { ok: false, error: "no-files" };
  const specs = files.map(literalPathspec);
  if (specs.some((spec) => spec === "")) return { ok: false, error: "bad-path" };
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    try {
      // `git add` records a deletion for a path that is already gone, and a new
      // or modified file for a path that is still on disk. One command covers
      // both, which is what moves a row into the commit list.
      for (const batch of chunkList(specs)) {
        await git(found.root, ["add", "--", ...batch], { timeout: 20000 });
      }
      bustCache(found.root);
      return { ok: true, staged: files };
    } catch (error) {
      return { ok: false, error: failText(error) };
    }
  });
}

async function doCommit(cwd, message, paths) {
  const files = safePaths(paths);
  if (files.length === 0) return { ok: false, error: "no-files" };
  // `git add` / `git commit` read their trailing arguments as *pathspecs*, so a
  // filename containing `*`, `?` or `[` — a downloaded `report[1].txt`, say —
  // would match files the user never ticked and stage them. `:(literal)` turns
  // the glob off. The specs are built from the validated relative path, so the
  // stat below still uses the real name.
  const specs = files.map(literalPathspec);
  if (specs.some((spec) => spec === "")) return { ok: false, error: "bad-path" };
  const msg = typeof message === "string" ? message.trim() : "";
  if (msg === "") return { ok: false, error: "message-required" };
  if (msg.length > 4000) return { ok: false, error: "message-too-long" };
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    try {
      // `git add <path>` fails outright when the path matches nothing in the
      // worktree — which is the normal state of a deletion: a staged `D` whose
      // file is already gone makes even a re-`add` of the same path fatal. So
      // only existing paths are staged, and the deletion itself rides on the
      // `git commit -- <path>` pathspec below, which resolves deletions from
      // HEAD fine (staged or not). A path that is neither on disk nor a real
      // change (stale UI entry) fails the commit with git's own message.
      const state = await loadState(found.root, true);
      const commitSet = new Set(files);
      if (state.ok && state.repo && Array.isArray(state.files)) {
        for (let i = 0; i < state.files.length; i++) {
          const entry = state.files[i];
          if (!entry || !entry.path || !entry.orig) continue;
          const xy = String(entry.xy || "").trim();
          if (xy[0] !== "R") continue;
          if (commitSet.has(entry.path) || commitSet.has(entry.orig)) {
            if (literalPathspec(entry.path) !== "") commitSet.add(entry.path);
            if (literalPathspec(entry.orig) !== "") commitSet.add(entry.orig);
          }
        }
      }
      const commitSpecs = [...commitSet].map(literalPathspec);
      const existing = [];
      for (const file of files) {
        try {
          await lstat(resolvePath(found.root, file));
          existing.push(file);
        } catch {
          // Already gone. The commit pathspec below records the deletion.
        }
      }
      if (existing.length > 0) {
        for (const batch of chunkList(existing.map(literalPathspec))) {
          await git(found.root, ["add", "--", ...batch], { timeout: 20000 });
        }
      }
      const args = ["commit", "-m", msg, "--pathspec-from-file=-", "--pathspec-file-nul"];
      const out = await git(found.root, args, { timeout: 20000, input: commitSpecs.join("\0") + "\0" });
      bustCache(found.root);
      return { ok: true, output: String(out || "").trim().slice(0, 800) };
    } catch (error) {
      return { ok: false, error: failText(error) };
    }
  });
}

function literalPathspec(value) {
  if (typeof value !== "string") return "";
  if (value === "" || value.trim() === "" || value.includes("\0")) return "";
  if (value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value)) return "";
  const segments = value.split(/[\\/]/);
  for (let i = 0; i < segments.length; i++) {
    if (segments[i] === "." || segments[i] === "..") return "";
  }
  return ":(literal)" + value;
}

async function restoreWouldDestroy(root, relPath) {
  const abs = resolvePath(root, relPath);
  let entries;
  try {
    entries = await readdir(abs);
  } catch {
    return false;
  }
  if (entries.length === 0) return false;
  return !entries.includes(".git");
}

async function pruneEmptyParents(root, relPath) {
  const base = resolvePath(root);
  const prefix = base.endsWith(sep) ? base : base + sep;
  let dir = dirname(resolvePath(root, relPath));
  while (dir !== base && dir.startsWith(prefix)) {
    try {
      const entries = await readdir(dir);
      if (entries.length > 0) return;
    } catch {
      return;
    }
    try {
      await rmdir(dir);
    } catch {
      return;
    }
    dir = dirname(dir);
  }
}

async function doRollback(cwd, requested) {
  const wanted = new Set();
  if (Array.isArray(requested)) {
    for (let i = 0; i < requested.length; i++) {
      const path = literalPathspec(requested[i]);
      if (path !== "") wanted.add(path);
    }
  }
  if (wanted.size === 0) return { ok: false, error: "path-required" };

  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    const state = await loadState(found.root, true);
    if (!state.repo) return notRepoFail();
    if (!state.ok) return { ok: false, error: state.error || "status-failed" };

    const statusOf = new Map();
    for (let i = 0; i < (state.files || []).length; i++) {
      const file = state.files[i];
      const xy = String(file.xy || "").trim();
      if (file.path) statusOf.set(String(file.path), xy);
      if (file.orig && xy[0] !== "C") statusOf.set(String(file.orig), xy);
    }
    const tracked = new Set();
    const stagedNew = new Set();
    const untracked = new Set();
    for (const spec of wanted) {
      const raw = spec.slice(":(literal)".length);
      if (!statusOf.has(raw)) continue;
      const xy = statusOf.get(raw);
      const isStagedNew = xy === "A" || xy === "AM" || xy === "AD" || xy === ".A"
        || ((xy[0] === "A" || xy[0] === "C") && xy !== "AA" && xy !== "AU");
      if (xy === "??") untracked.add(raw);
      else if (isStagedNew) stagedNew.add(raw);
      else tracked.add(raw);
    }
    for (let i = 0; i < (state.files || []).length; i++) {
      const file = state.files[i];
      if (!file.path || !file.orig) continue;
      const fxy = String(file.xy || "").trim();
      if (fxy[0] === "C") continue;
      if (wanted.has(":(literal)" + file.path) || wanted.has(":(literal)" + file.orig)) {
        tracked.add(String(file.path));
        tracked.add(String(file.orig));
      }
    }
    for (const path of tracked) { untracked.delete(path); stagedNew.delete(path); }
    for (const path of stagedNew) untracked.delete(path);
    if (tracked.size === 0 && stagedNew.size === 0 && untracked.size === 0) {
      return { ok: false, error: "nothing-to-rollback", rolledBack: [] };
    }

    const blocked = [];
    if (state.unborn !== true) {
      for (const path of tracked) {
        if (await restoreWouldDestroy(state.root, path)) blocked.push(path);
      }
    }
    if (blocked.length > 0) {
      return { ok: false, error: "path-is-directory:" + blocked.join(", "), rolledBack: [] };
    }

    const done = [];
    try {
      if (tracked.size > 0) {
        const args = state.unborn === true
          ? ["rm", "--force", "--quiet", "--"]
          : ["restore", "--source=HEAD", "--staged", "--worktree", "--"];
        const list = [...tracked];
        for (const batch of chunkList(list)) {
          await git(state.root, [...args, ...batch.map(literalPathspec)], { timeout: 30000 });
          for (let i = 0; i < batch.length; i++) done.push(batch[i]);
        }
      }
      if (stagedNew.size > 0) {
        const list = [...stagedNew];
        for (const batch of chunkList(list)) {
          const specs = batch.map(literalPathspec);
          await git(state.root, ["rm", "--cached", "--force", "--quiet", "--", ...specs], { timeout: 20000 });
          await git(state.root, ["clean", "-f", "-d", "--", ...specs], { timeout: 20000 });
          for (let i = 0; i < batch.length; i++) {
            await pruneEmptyParents(state.root, batch[i]);
            done.push(batch[i]);
          }
        }
      }
      if (untracked.size > 0) {
        // Batched clean avoids ARG_MAX and one subprocess per file; empty
        // parents are still pruned per path afterwards, like the tracked branch.
        const list = [...untracked];
        for (const batch of chunkList(list)) {
          await git(state.root, ["clean", "-f", "-d", "--", ...batch.map(literalPathspec)], { timeout: 20000 });
          for (let i = 0; i < batch.length; i++) {
            await pruneEmptyParents(state.root, batch[i]);
            done.push(batch[i]);
          }
        }
      }
    } catch (error) {
      bustCache(state.root);
      return { ok: false, error: failText(error), rolledBack: done };
    }
    bustCache(state.root);
    return { ok: true, rolledBack: done };
  });
}

async function readPushContext(root) {
  const [branchRaw, upstreamRaw, remotesRaw] = await Promise.all([
    gitOk(root, ["symbolic-ref", "-q", "--short", "HEAD"]),
    gitOk(root, ["rev-parse", "-q", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]),
    gitOk(root, ["remote"])
  ]);
  const branch = branchRaw.trim();
  const upstream = upstreamRaw.trim();
  const remotes = String(remotesRaw || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return { branch, tracked: upstream !== "", remotes };
}

async function doPush(cwd, options) {
  const opts = options === undefined || options === null ? {} : options;
  if (opts.all === true) {
    return runOnDiscoveredRepos(cwd, (path) => doPush(path), opts.allowRepo);
  }
  const found = await repoRoot(cwd);
  if (found.error) return found.error;
  return withRepoLock(found.root, async () => {
    const planned = pushArgs(await readPushContext(found.root));
    if (!planned.ok) return planned;
    return runGitUnlocked(found.root, planned.args, { timeout: 60000 });
  });
}

export {
  pushArgs,
  withRepoLock,
  doCheckout,
  doDeleteBranch,
  doCreateBranch,
  doRenameBranch,
  doOperation,
  doInit,
  doPull,
  doCherryPick,
  doMerge,
  doCommit,
  doRollback,
  doStage,
  doPush
};
