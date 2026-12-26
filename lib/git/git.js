import { execFile } from "node:child_process";
import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, join, relative, resolve as resolvePath, sep } from "node:path";
import { promisify } from "node:util";
import { MAX_BYTES, forbidden } from "../files.js";
import { redact } from "../http.js";
import { isForbiddenPath, isSecretFile } from "../secret.js";

const execFileAsync = promisify(execFile);

// Same hard cap as file reads (files.js MAX_BYTES): a worktree "added" diff
// never reads more than this from disk.
const MAX_DIFF_BYTES = MAX_BYTES;

const MAX_LOG = 200;
const RS = "\x1e";
const FS = "\x1f";
const REF_FORMAT = "%(refname)" + FS + "%(refname:short)" + FS + "%(objectname)" + FS + "%(HEAD)" + FS + "%(upstream:short)";
const SIGNATURE_FORMAT = "%(refname)" + FS + "%(objectname)";
const COUNT_FORMAT = "%(refname:short)" + FS + "%(upstream:short)" + FS + "%(upstream:track)";
// Bumped when the log payload dropped the embedded repo state.
const CACHE_EPOCH = 4;
const CACHE_MAX_ENTRIES = 24;
const CACHE_TTL_MS = 2 * 60 * 1000;
const ROOT_TTL_MS = 30 * 1000;
// Failed `rev-parse` calls (a non-repo workspace, an opening tool that has not
// created .git yet) are cached briefly so the 15s poll does not spawn git
// twice per tick for the same "not a repository" answer.
const ROOT_FAIL_TTL_MS = 3000;
// Coalesce burst reads of /state (open, repo switch, wake + poll) without
// holding a stale worktree state for long; mutations clear it explicitly.
const STATE_TTL_MS = 1500;
const STATE_CACHE_MAX = 32;
const MAX_REPOS = 12;
const SKIP_DIRS = new Set([
  "node_modules", "dist", "build", "coverage", "vendor", "target", "out",
  ".next", ".nuxt", ".output", ".idea", ".vscode", ".git"
]);

const logCache = new Map();
const logInflight = new Map();
const stateInflight = new Map();
const stateCache = new Map();
const rootCache = new Map();

const DEFAULT_GIT_ENV = {
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
  LC_ALL: "C"
};

function failText(error) {
  if (!error) return "git-failed";
  const stderr = typeof error.stderr === "string" ? error.stderr.trim() : "";
  const msg = error.message ? String(error.message) : String(error);
  const text = redact(stderr || msg).replace(/\s+/g, " ").slice(0, 400);
  return text || "git-failed";
}

function looksLikeOption(value) {
  return typeof value === "string" && value.startsWith("-");
}

function safeToken(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (trimmed === "") return fallback;
  if (trimmed.includes("\0") || looksLikeOption(trimmed)) return fallback;
  return trimmed;
}

const REF_BAD_CHARS = /[\s~^:?*\[\\\x00-\x1f\x7f]/;

function refIssue(name) {
  if (typeof name !== "string") return "branch-required";
  const trimmed = name.trim();
  if (trimmed === "") return "branch-required";
  if (trimmed.length > 200) return "branch-too-long";
  if (looksLikeOption(trimmed)) return "branch-invalid";
  if (REF_BAD_CHARS.test(trimmed)) return "branch-invalid";
  if (trimmed === "@") return "branch-invalid";
  if (trimmed.includes("..") || trimmed.includes("@{") || trimmed.includes("//")) return "branch-invalid";
  if (trimmed.startsWith("/") || trimmed.endsWith("/")) return "branch-invalid";
  if (trimmed.endsWith(".")) return "branch-invalid";
  const parts = trimmed.split("/");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === "" || part === "." || part === "..") return "branch-invalid";
    if (part.startsWith(".") || part.endsWith(".") || part.endsWith(".lock")) return "branch-invalid";
  }
  return "";
}

function safeSince(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed === "midnight" || trimmed === "7 days ago" || trimmed === "30 days ago") return trimmed;
  return "";
}

async function git(cwd, args, opts) {
  const options = opts === undefined ? {} : opts;
  // core.quotepath=false keeps non-ASCII paths as UTF-8 instead of C-quoted
  // octal escapes (`"\350\214\201..."`), which the file list would otherwise
  // render as a string of numbers.
  const cmdArgs = ["-C", cwd, "-c", "core.quotepath=false", ...args];
  const execOpts = {
    timeout: options.timeout === undefined ? 15000 : options.timeout,
    maxBuffer: options.maxBuffer === undefined ? 8 * 1024 * 1024 : options.maxBuffer,
    encoding: "utf8",
    windowsHide: true,
    env: options.env === undefined
      ? { ...process.env, ...DEFAULT_GIT_ENV }
      : { ...process.env, ...DEFAULT_GIT_ENV, ...options.env }
  };
  if (options.input === undefined) {
    const result = await execFileAsync("git", cmdArgs, execOpts);
    return result.stdout === undefined || result.stdout === null ? "" : String(result.stdout);
  }
  return new Promise((resolve, reject) => {
    const child = execFile("git", cmdArgs, execOpts, (error, stdout, stderr) => {
      if (error) {
        if (error.stderr === undefined) error.stderr = stderr;
        if (error.stdout === undefined) error.stdout = stdout;
        reject(error);
        return;
      }
      resolve(stdout === undefined || stdout === null ? "" : String(stdout));
    });
    if (child.stdin) {
      child.stdin.on("error", () => {});
      child.stdin.end(options.input);
    }
  });
}

async function gitOk(cwd, args) {
  try {
    return await git(cwd, args);
  } catch {
    return "";
  }
}

async function gitOut(cwd, args, opts) {
  try {
    return await git(cwd, args, opts);
  } catch (error) {
    const code = error && error.code;
    if ((code === 1 || code === 2) && typeof error.stdout === "string") return String(error.stdout);
    throw error;
  }
}

function splitRecords(raw) {
  const text = String(raw || "").replace(/\n+$/, "");
  if (text === "") return [];
  return text.split(RS).map((row) => row.replace(/^\n+|\n+$/g, "")).filter((row) => row !== "");
}

function sliceAfterSpaces(str, count) {
  let pos = 0;
  for (let i = 0; i < count; i++) {
    const next = str.indexOf(" ", pos);
    if (next === -1) return "";
    pos = next + 1;
  }
  return str.slice(pos);
}

function parseStatusV2(raw) {
  const text = String(raw || "");
  if (text === "") return { head: "", oid: "", files: [] };
  const tokens = text.split("\0");
  let head = "";
  let oid = "";
  const files = [];
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (entry === "") continue;
    if (entry.startsWith("# branch.oid ")) {
      const value = entry.slice("# branch.oid ".length).trim();
      oid = value === "(initial)" ? "" : value;
      continue;
    }
    if (entry.startsWith("# branch.head ")) {
      head = entry.slice("# branch.head ".length).trim();
      continue;
    }
    if (entry.startsWith("#")) continue;

    const kind = entry.charAt(0);
    if (kind === "?") {
      files.push({ xy: "??", path: entry.slice(2), orig: "" });
      continue;
    }
    if (kind === "!") continue;
    if (kind === "1") {
      const xy = entry.slice(2, 4) || "  ";
      const path = sliceAfterSpaces(entry, 8);
      files.push({ xy, path, orig: "" });
      continue;
    }
    if (kind === "2") {
      const xy = entry.slice(2, 4) || "  ";
      const path = sliceAfterSpaces(entry, 9);
      const orig = i + 1 < tokens.length ? tokens[++i] : "";
      files.push({ xy, path, orig });
      continue;
    }
    if (kind === "u") {
      const xy = entry.slice(2, 4) || "UU";
      const path = sliceAfterSpaces(entry, 10);
      files.push({ xy, path, orig: "" });
    }
  }
  return { head, oid, files };
}

function parseRefs(raw) {
  const local = [];
  const remote = [];
  const tags = [];
  const rows = String(raw || "").split("\n").filter(Boolean);
  for (let i = 0; i < rows.length; i++) {
    const parts = rows[i].split(FS);
    const refname = parts[0] || "";
    const short = parts[1] || "";
    const hash = parts[2] || "";
    const head = parts[3] === "*";
    const upstream = parts[4] || "";
    if (refname.startsWith("refs/heads/")) {
      local.push({ name: short, hash, current: head, upstream, kind: "local" });
    } else if (refname.startsWith("refs/remotes/")) {
      if (short.endsWith("/HEAD")) continue;
      remote.push({ name: short, hash, current: false, upstream: "", kind: "remote" });
    } else if (refname.startsWith("refs/tags/")) {
      tags.push({ name: short, hash, current: false, upstream: "", kind: "tag" });
    }
  }
  return { local, remote, tags };
}

function bustRootCache(cwd) {
  if (cwd === undefined) rootCache.clear();
  else rootCache.delete(String(cwd));
}

async function gitRoot(cwd) {
  const key = String(cwd);
  const now = Date.now();
  const hit = rootCache.get(key);
  if (hit !== undefined) {
    if (hit.root === null) {
      if (now - hit.at < ROOT_FAIL_TTL_MS) throw hit.error;
    } else if (now - hit.at < ROOT_TTL_MS) {
      return hit.root;
    }
  }
  let root;
  try {
    root = (await git(cwd, ["rev-parse", "--show-toplevel"])).trim();
  } catch (error) {
    if (rootCache.size > 64) rootCache.clear();
    rootCache.set(key, { root: null, at: now, error });
    throw error;
  }
  if (rootCache.size > 64) rootCache.clear();
  rootCache.set(key, { root, at: now });
  return root;
}

async function pathExists(path) {
  if (path === "") return false;
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function hasUnmerged(root) {
  const out = await gitOk(root, ["diff", "--name-only", "--diff-filter=U"]);
  return String(out || "").trim() !== "";
}

async function gitOperation(root) {
  const probes = [
    ["MERGE_HEAD", "merge"],
    ["CHERRY_PICK_HEAD", "cherry-pick"],
    ["REVERT_HEAD", "revert"],
    ["REBASE_HEAD", "rebase"],
    ["rebase-merge", "rebase"],
    ["rebase-apply", "rebase"]
  ];
  let out = "";
  try {
    const args = ["rev-parse", "--path-format=absolute"];
    for (const [name] of probes) args.push("--git-path", name);
    out = await git(root, args, { timeout: 5000 });
  } catch {
    return { kind: "", conflicted: false };
  }
  const paths = String(out || "").split("\n").map((line) => line.trim()).filter(Boolean);
  let kind = "";
  for (let i = 0; i < probes.length && i < paths.length; i++) {
    if (await pathExists(paths[i])) {
      kind = probes[i][1];
      break;
    }
  }
  if (kind === "") return { kind: "", conflicted: false };
  return { kind, conflicted: await hasUnmerged(root) };
}

function notRepoResult(error) {
  const text = failText(error);
  const notRepo = /not a git repository/i.test(text);
  return { ok: true, repo: false, notRepo, error: notRepo ? "" : text };
}

function notRepoFail() {
  return { ok: false, error: "not-a-repo" };
}

async function repoRoot(cwd) {
  try {
    return { root: await gitRoot(cwd) };
  } catch {
    return { error: notRepoFail() };
  }
}

function withUnbornLocal(local, head, unborn) {
  const localRefs = local.slice();
  if (unborn && head !== "" && head !== "HEAD" && !localRefs.some((b) => b.name === head)) {
    localRefs.push({ name: head, hash: "", current: true, upstream: "", kind: "local" });
  }
  return localRefs;
}

/**
 * Ahead/behind counts for a set of local branches against their upstreams.
 *
 * `refs/heads` already carries every tip and `%(upstream:short)` names the
 * tracking ref, so one `for-each-ref` with `%(upstream:trackshort)` answers the
 * whole branch list without a rev-list walk per branch.
 *
 * @param {string} root
 * @returns {Promise<Record<string, {ahead: number, behind: number}>>}
 */
async function loadBranchCounts(root) {
  const raw = await gitOk(root, ["for-each-ref", "--format=" + COUNT_FORMAT, "refs/heads"]);
  const out = {};
  const rows = String(raw || "").split("\n").filter(Boolean);
  for (let i = 0; i < rows.length; i++) {
    const parts = rows[i].split(FS);
    const name = parts[0] || "";
    const upstream = parts[1] || "";
    const track = parts[2] || "";
    if (name === "" || upstream === "") continue;
    const ahead = Number((/ahead (\d+)/.exec(track) || [])[1]) || 0;
    const behind = Number((/behind (\d+)/.exec(track) || [])[1]) || 0;
    out[name] = { ahead, behind };
  }
  return out;
}

const stateGen = new Map();
let globalStateGen = 0;

async function loadState(cwd, fresh) {
  let root;
  try {
    root = await gitRoot(cwd);
  } catch (error) {
    return notRepoResult(error);
  }
  if (fresh !== true) {
    const hit = stateCache.get(root);
    if (hit !== undefined) {
      if (Date.now() - hit.at < STATE_TTL_MS) return hit.value;
      stateCache.delete(root);
    }
    const pending = stateInflight.get(root);
    if (pending !== undefined) return pending;
  }
  const startGlobalGen = globalStateGen;
  const startRootGen = stateGen.get(root) || 0;
  const job = (async () => {
    // Porcelain v2 already reports the branch name in `# branch.head` (even on
    // an unborn branch), so no separate `symbolic-ref` spawn is needed. Use
    // `git()` (not `gitOk()`) for status so timeouts or maxBuffer failures
    // surface cleanly instead of looking like a clean unborn repository.
    let statusRaw;
    let refRaw;
    let operation;
    try {
      [statusRaw, refRaw, operation] = await Promise.all([
        git(root, ["status", "--porcelain=v2", "-z", "--branch", "-u"]),
        gitOk(root, ["for-each-ref", "--format=" + REF_FORMAT, "refs/heads", "refs/remotes"]),
        gitOperation(root)
      ]);
    } catch (error) {
      return { ok: false, repo: true, root, error: failText(error) };
    }
    const v2 = parseStatusV2(statusRaw);
    const refs = parseRefs(refRaw);
    const hash = v2.oid;
    const unborn = hash === "";
    const v2Head = v2.head === "(detached)" || v2.head === "(initial)" ? "" : v2.head;
    // Porcelain v2 normally names the branch even when HEAD is unborn; only a
    // runtime that omits it needs the extra symbolic-ref spawn.
    let head = v2Head;
    if (unborn && head === "") {
      head = (await gitOk(root, ["symbolic-ref", "--quiet", "--short", "HEAD"])).trim();
    }
    if (head === "") head = "HEAD";
    return {
      ok: true,
      repo: true,
      root,
      head: head || "HEAD",
      hash,
      short: hash === "" ? "" : hash.slice(0, 7),
      unborn,
      operation,
      conflicted: operation.conflicted,
      files: v2.files,
      dirty: v2.files.length > 0,
      local: withUnbornLocal(refs.local, head || "HEAD", unborn),
      remote: refs.remote
    };
  })();
  stateInflight.set(root, job);
  try {
    const value = await job;
    if (value && value.ok === true && globalStateGen === startGlobalGen && (stateGen.get(root) || 0) === startRootGen) {
      if (stateCache.size >= STATE_CACHE_MAX) stateCache.clear();
      stateCache.set(root, { value, at: Date.now() });
    }
    return value;
  } finally {
    if (stateInflight.get(root) === job) stateInflight.delete(root);
  }
}

/** Branch names + HEAD, without a working-tree status walk. */
async function loadHeads(cwd) {
  const found = await repoRoot(cwd);
  if (found.error) return found;
  const root = found.root;
  const [refRaw, symRaw, oidRaw] = await Promise.all([
    gitOk(root, ["for-each-ref", "--format=" + REF_FORMAT, "refs/heads"]),
    gitOk(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
    gitOk(root, ["rev-parse", "--verify", "--quiet", "HEAD"])
  ]);
  const head = symRaw.trim() || "HEAD";
  const unborn = String(oidRaw || "").trim() === "";
  return { root, head, local: withUnbornLocal(parseRefs(refRaw).local, head, unborn), unborn };
}

async function loadTags(cwd) {
  let root;
  try {
    root = await gitRoot(cwd);
  } catch (error) {
    return notRepoResult(error);
  }
  const raw = await gitOk(root, ["for-each-ref", "--format=" + REF_FORMAT, "refs/tags"]);
  return { ok: true, repo: true, tags: parseRefs(raw).tags };
}

const MAX_STATE_GEN_ENTRIES = 256;

function bustCache(root) {
  if (root === undefined) {
    globalStateGen += 1;
    logCache.clear();
    stateCache.clear();
    stateInflight.clear();
    logInflight.clear();
    rootCache.clear();
    stateGen.clear();
    return;
  }
  const key = String(root);
  const nextGen = (stateGen.get(key) || 0) + 1;
  stateGen.delete(key);
  stateGen.set(key, nextGen);
  while (stateGen.size > MAX_STATE_GEN_ENTRIES) {
    stateGen.delete(stateGen.keys().next().value);
  }
  stateCache.delete(key);
  stateInflight.delete(key);
  for (const [entryKey, hit] of logCache) {
    if (hit.root === key) logCache.delete(entryKey);
  }
}

function cacheGet(key, now) {
  const hit = logCache.get(key);
  if (hit === undefined) return null;
  if (now - hit.at > CACHE_TTL_MS) {
    logCache.delete(key);
    return null;
  }
  logCache.delete(key);
  logCache.set(key, hit);
  return hit;
}

function cacheSet(key, value, now, root) {
  logCache.delete(key);
  logCache.set(key, { ...value, root: root === undefined ? "" : String(root), at: now });
  while (logCache.size > CACHE_MAX_ENTRIES) {
    const oldest = logCache.keys().next().value;
    if (oldest === undefined) break;
    logCache.delete(oldest);
  }
}

function queryKey(cwd, body) {
  return [
    cwd,
    body && body.rev || "",
    body && typeof body.search === "string" ? body.search.trim() : "",
    body && body.author || "",
    body && body.since || ""
  ].join("\0");
}

/**
 * HEAD + ref tips only. Working-tree edits and in-progress ops do not change the walk.
 * `knownHead` avoids a second `rev-parse HEAD` when the caller already read it.
 */
async function logSignature(root, knownHead) {
  const [headRaw, refRaw] = await Promise.all([
    typeof knownHead === "string" ? Promise.resolve(knownHead) : gitOk(root, ["rev-parse", "HEAD"]),
    gitOk(root, ["for-each-ref", "--format=" + SIGNATURE_FORMAT, "refs/heads", "refs/remotes", "refs/tags"])
  ]);
  const tips = String(refRaw || "").split(/\r?\n/).filter(Boolean).map((row) => {
    const parts = row.split(FS);
    return (parts[0] || "") + ":" + (parts[1] || "");
  }).join(",");
  return [CACHE_EPOCH, String(headRaw || "").trim(), tips].join("\n");
}

function parseLog(raw) {
  const commits = [];
  const records = splitRecords(raw);
  for (let i = 0; i < records.length; i++) {
    const parts = records[i].split(FS);
    if (parts.length < 7) continue;
    const hash = parts[0];
    const short = parts[1];
    const parents = (parts[2] || "").trim() === "" ? [] : parts[2].trim().split(" ").filter(Boolean);
    commits.push({
      hash,
      short,
      parents,
      author: parts[3] || "",
      email: parts[4] || "",
      at: Number(parts[5]) || 0,
      subject: parts[6] || "",
      refs: parts[7] || ""
    });
  }
  return commits;
}

async function loadLogUncached(cwd, body) {
  const found = await repoRoot(cwd);
  if (found.error) return { ok: true, repo: false, notRepo: true, commits: [] };
  const root = found.root;
  // A fresh repo has an unborn HEAD: `git log HEAD` is a fatal there, but the
  // honest answer is simply "no commits yet", not an error.
  const head = (await gitOk(root, ["rev-parse", "--verify", "--quiet", "HEAD"])).trim();
  if (head === "") return { ok: true, repo: true, commits: [] };
  const key = (await logSignature(root, head)) + "\0" + queryKey(cwd, body);
  const hit = cacheGet(key, Date.now());
  if (hit !== null) return { ok: true, repo: true, commits: hit.commits };

  const format = "--pretty=format:%H" + FS + "%h" + FS + "%P" + FS + "%an" + FS + "%ae" + FS + "%at" + FS + "%s" + FS + "%D" + RS;
  const search = typeof body.search === "string" ? body.search.trim() : "";
  // A hex-shaped word is not necessarily a hash: "added", "decade", "beefed"
  // and "facade" all match the character class. Ask git whether the token
  // really names one commit, and search it as text when it does not.
  let hashQuery = false;
  if (search !== "" && /^[0-9a-fA-F]{4,40}$/.test(search)) {
    try {
      hashQuery = (await git(root, ["rev-parse", "--verify", "--quiet", search + "^{commit}"])).trim() !== "";
    } catch {
      hashQuery = false;
    }
  }

  const args = hashQuery
    ? ["log", "-1", format, search, "--"]
    : ["log", "--date-order", "--max-count=" + String(MAX_LOG), format];
  if (!hashQuery) {
    const author = safeToken(body.author, "");
    if (search !== "" || author !== "") args.push("--fixed-strings");
    if (search !== "") args.push("--regexp-ignore-case", "--grep=" + search);
    if (author !== "") args.push("--author=" + author);
    const since = safeSince(body.since);
    if (since !== "") args.push("--since", since);
    args.push(safeToken(body.rev, "HEAD") || "HEAD", "--");
  }

  let raw;
  try {
    raw = await git(root, args, { timeout: 20000 });
  } catch (error) {
    return { ok: true, repo: true, commits: [], error: failText(error) };
  }
  const commits = parseLog(raw);
  cacheSet(key, { commits }, Date.now(), root);
  return { ok: true, repo: true, commits };
}

async function loadLog(cwd, body) {
  const inflightKey = cwd + "\0" + queryKey(cwd, body);
  const pending = logInflight.get(inflightKey);
  if (pending) return pending;
  const work = loadLogUncached(cwd, body).finally(() => { logInflight.delete(inflightKey); });
  logInflight.set(inflightKey, work);
  return work;
}

function isSafeRevOrHash(value) {
  const s = safeToken(value, "");
  if (s === "" || s.includes(":") || s.includes("\0")) return "";
  if (/^[0-9a-fA-F]{4,64}$/.test(s)) return s;
  if (refIssue(s) === "") return s;
  return "";
}

function parseNameStatusZ(raw) {
  const tokens = String(raw || "").split("\0");
  const out = [];
  for (let i = 0; i < tokens.length; ) {
    const status = tokens[i++];
    if (!status) continue;
    if (status.startsWith("R") || status.startsWith("C")) {
      const orig = tokens[i++] ?? "";
      const path = tokens[i++] ?? "";
      if (path !== "" || orig !== "") out.push({ status, orig, path });
    } else {
      const path = tokens[i++] ?? "";
      if (path !== "") out.push({ status, orig: "", path });
    }
  }
  return out;
}

async function loadShow(cwd, hash) {
  let root;
  try {
    root = await gitRoot(cwd);
  } catch (error) {
    return notRepoResult(error);
  }
  const id = isSafeRevOrHash(hash);
  if (id === "") return { ok: false, repo: true, root, error: "hash-required" };
  let meta;
  let nameStatus = "";
  try {
    [meta, nameStatus] = await Promise.all([
      git(root, [
        "log", "-1", "--format=%H" + FS + "%h" + FS + "%P" + FS + "%an" + FS + "%ae" + FS + "%at" + FS + "%s" + FS + "%D" + FS + "%B",
        id
      ]),
      git(root, ["diff-tree", "--root", "--no-commit-id", "--name-status", "-r", "-M", "-z", "-m", "--first-parent", id])
    ]);
  } catch (error) {
    return { ok: false, repo: true, root, error: failText(error) };
  }
  const parts = meta.replace(/\n+$/, "").split(FS);
  const files = parseNameStatusZ(nameStatus);
  return {
    ok: true,
    repo: true,
    root,
    commit: {
      hash: parts[0] || id,
      short: parts[1] || id.slice(0, 7),
      parents: (parts[2] || "").trim() === "" ? [] : parts[2].trim().split(" ").filter(Boolean),
      author: parts[3] || "",
      email: parts[4] || "",
      at: Number(parts[5]) || 0,
      subject: parts[6] || "",
      refs: parts[7] || "",
      body: parts.slice(8).join(FS).replace(/\n+$/, "")
    },
    files
  };
}

function isBlockedDiffPath(rel) {
  const posix = String(rel || "").replace(/\\/g, "/");
  return forbidden(posix) || isForbiddenPath(posix) || isSecretFile(basename(posix));
}

function hasBlockedRename(nameStatus, target) {
  const entries = parseNameStatusZ(nameStatus);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.path !== target && entry.orig !== target) continue;
    if (isBlockedDiffPath(entry.orig) || isBlockedDiffPath(entry.path)) return true;
  }
  return false;
}

async function readAsAddedDiff(root, file) {
  if (isBlockedDiffPath(file)) return "";
  let realRoot;
  try {
    realRoot = await realpath(resolvePath(root));
  } catch {
    return "";
  }
  const abs = resolvePath(root, file);
  if (!withinDir(root, abs)) return "";
  try {
    await lstat(abs);
  } catch {
    return "";
  }
  let readable = abs;
  try {
    readable = await realpath(abs);
  } catch {
    return "";
  }
  if (!withinDir(realRoot, readable)) return "";
  const relPosix = relative(realRoot, readable).split(sep).join("/");
  if (isBlockedDiffPath(relPosix) || isSecretFile(basename(readable))) return "";
  let size = 0;
  try {
    const st = await stat(readable);
    if (!st.isFile()) return "";
    size = st.size;
  } catch {
    return "";
  }
  // Hard cap aligned with files.js MAX_BYTES: reading a huge file into a diff
  // would only be truncated further down anyway, so report it as cut off.
  if (size > MAX_DIFF_BYTES) {
    return "diff --git a/" + file + " b/" + file + "\nnew file mode 100644\n--- /dev/null\n+++ b/" + file + "\n@@ -0,0 +1,1 @@\n+… (file too large, diff truncated)\n";
  }
  let raw;
  try {
    raw = await readFile(readable);
  } catch {
    return "";
  }
  if (raw.includes(0)) return "diff --git a/" + file + " b/" + file + "\nnew file mode 100644\nBinary files /dev/null and b/" + file + " differ\n";
  let content = raw.toString("utf8");
  if (content.length > 200000) content = content.slice(0, 200000) + "\n…\n";
  const lines = content.split("\n");
  const body = lines.map((line) => "+" + line).join("\n");
  return [
    "diff --git a/" + file + " b/" + file,
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/" + file,
    "@@ -0,0 +1," + lines.length + " @@",
    body
  ].join("\n");
}

/**
 * Working tree: `git diff HEAD` (staged and unstaged). Empty means the file is
 * untracked or HEAD does not exist yet, so the worktree text is shown as an add.
 * A commit id uses `git show` for that revision only.
 */
async function loadDiff(cwd, hash, path) {
  let root;
  try {
    root = await gitRoot(cwd);
  } catch (error) {
    return notRepoResult(error);
  }
  const file = safeToken(path, "");
  if (file === "") return { ok: false, repo: true, root, error: "path-required" };
  // Reject Git pathspec magic (`:(literal)...`, `:(top)...`, etc.) so a caller
  // cannot smuggle a forbidden path past segment checks.
  if (file.startsWith(":")) return { ok: false, repo: true, root, error: "invalid-path" };
  // A path the tree hides (`.git`, `.ssh`, `.dsh`, credential files) must not
  // come back as a diff body either: an untracked file is rendered from disk,
  // so the diff would be a full read of it.
  if (isBlockedDiffPath(file)) return { ok: false, repo: true, root, error: "secret-path" };
  const absoluteFile = resolvePath(root, file);
  if (!withinDir(root, absoluteFile)) {
    return { ok: false, repo: true, root, error: "invalid-path" };
  }
  const normalizedRel = relative(resolvePath(root), absoluteFile).split(sep).join("/");
  if (isBlockedDiffPath(normalizedRel)) {
    return { ok: false, repo: true, root, error: "secret-path" };
  }
  const pathspec = ":(literal)" + normalizedRel;
  const opts = { timeout: 20000, maxBuffer: 2 * 1024 * 1024 };
  const working = hash === "WORKING" || hash === undefined || hash === null || hash === "";
  let text = "";
  try {
    if (working) {
      const [headNameStatus, cachedNameStatus] = await Promise.all([
        gitOk(root, ["diff", "--name-status", "-M", "-C", "-z", "HEAD"]),
        gitOk(root, ["diff", "--cached", "--name-status", "-M", "-C", "-z"])
      ]);
      if (hasBlockedRename(headNameStatus, normalizedRel) || hasBlockedRename(cachedNameStatus, normalizedRel)) {
        return { ok: false, repo: true, root, error: "secret-path" };
      }
      try {
        text = await gitOut(root, ["diff", "--no-color", "--no-ext-diff", "--no-textconv", "HEAD", "--", pathspec], opts);
      } catch {
        text = "";
      }
      if (String(text).trim() === "") {
        const [untrackedOut, headOut] = await Promise.all([
          gitOk(root, ["ls-files", "--others", "--exclude-standard", "--", pathspec]),
          gitOk(root, ["rev-parse", "--verify", "--quiet", "HEAD"])
        ]);
        if (untrackedOut.trim() !== "") {
          text = await readAsAddedDiff(root, normalizedRel);
        } else if (headOut.trim() === "") {
          const cachedOut = await gitOk(root, ["ls-files", "--cached", "--", pathspec]);
          if (cachedOut.trim() !== "") {
            text = await readAsAddedDiff(root, normalizedRel);
          }
        }
      }
    } else {
      const id = isSafeRevOrHash(hash);
      if (id === "") return { ok: false, repo: true, root, error: "hash-required" };
      const nameStatus = await git(root, ["diff-tree", "--root", "--no-commit-id", "--name-status", "-r", "-M", "-C", "-z", "-m", "--first-parent", id]);
      if (hasBlockedRename(nameStatus, normalizedRel)) {
        return { ok: false, repo: true, root, error: "secret-path" };
      }
      text = await gitOut(root, ["show", "--format=", "--no-color", "--no-ext-diff", "--no-textconv", "-u", id, "--", pathspec], opts);
    }
  } catch (error) {
    return { ok: false, repo: true, root, error: failText(error) };
  }
  const diff = String(text || "");
  return {
    ok: true,
    path: file,
    hash: hash || "WORKING",
    diff: diff.length > 400000 ? diff.slice(0, 400000) + "\n…\n" : diff
  };
}

function withinDir(parent, child) {
  const root = resolvePath(parent);
  const target = resolvePath(child);
  if (target === root) return true;
  const prefix = root.endsWith(sep) ? root : root + sep;
  return target.startsWith(prefix);
}

async function hasGitDir(dir) {
  try {
    const info = await stat(join(dir, ".git"));
    return info.isDirectory() || info.isFile();
  } catch {
    return false;
  }
}

/**
 * Repositories the panel can switch between.
 *
 * The workspace root counts only when it is itself a repository. Immediate
 * children with their own `.git` count too, so two projects sitting side by
 * side are managed separately instead of `git init` on the parent. The walk
 * stays one level deep and skips dependency/build directories.
 */
async function discoverRepos(cwd) {
  const workspace = resolvePath(String(cwd || ""));
  const repos = [];
  const push = (dir, name) => {
    if (repos.length >= MAX_REPOS) return;
    if (repos.some((row) => row.path === dir)) return;
    repos.push({ name: name || basename(dir) || dir, path: dir });
  };
  if (await hasGitDir(workspace)) push(workspace, basename(workspace));
  let entries = [];
  try {
    entries = await readdir(workspace, { withFileTypes: true });
  } catch (error) {
    return { ok: false, repos, error: failText(error) };
  }
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const dir = join(workspace, entry.name);
    if (!withinDir(workspace, dir)) continue;
    candidates.push({ dir, name: entry.name });
  }
  // Stat candidate `.git` entries with bounded concurrency instead of one
  // sequential await per directory. Results keep directory order; the repo cap
  // applies when pushing, exactly as before.
  const flags = new Array(candidates.length).fill(false);
  let cursor = 0;
  const worker = async () => {
    while (cursor < candidates.length) {
      const index = cursor++;
      flags[index] = await hasGitDir(candidates[index].dir);
    }
  };
  const workers = [];
  for (let i = 0; i < Math.min(8, candidates.length); i += 1) workers.push(worker());
  await Promise.all(workers);
  for (let i = 0; i < candidates.length; i += 1) {
    if (repos.length >= MAX_REPOS) break;
    if (flags[i]) push(candidates[i].dir, candidates[i].name);
  }
  // Do not walk up to an enclosing repository. A workspace that is a
  // subdirectory of a parent repo must not be offered that parent as a
  // writable target — `gitRoot` still resolves upward, and the HTTP routes
  // refuse the operation when that root sits outside the opened workspace.
  return { ok: true, repos };
}

export {
  failText,
  looksLikeOption,
  safeToken,
  refIssue,
  parseStatusV2,
  git,
  gitOk,
  gitRoot,
  bustRootCache,
  bustCache,
  gitOperation,
  notRepoFail,
  repoRoot,
  loadState,
  loadHeads,
  loadBranchCounts,
  loadTags,
  loadLog,
  loadShow,
  loadDiff,
  discoverRepos
};
