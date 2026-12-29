import { realpath } from "node:fs/promises";
import { delimiter, resolve, sep } from "node:path";

/**
 * Workspace boundary for the request-supplied `cwd`.
 *
 * Every file, nav, git, run and database route takes a `cwd` from the request
 * body and treats it as the tree it may read, overwrite or recursively delete.
 * Nothing else in the plugin checks that the directory belongs to this host:
 * `rootOf` only demands an existing absolute directory, so a caller that passes
 * the connection fence could name `/Users/<user>` and delete `Documents`.
 *
 * The host already knows which directories it owns — the Workspace registry,
 * the live Sessions' working directories, and the sandbox policy's roots. A
 * request is accepted only when its `cwd` is one of those roots or sits under
 * one. Nested roots are allowed on purpose: a repository can live inside the
 * workspace directory the user opened.
 */

/** Roots are re-read at most this often; a new session must not wait a minute. */
const CACHE_MS = 1000;

/** Absolute POSIX or Windows path, mirroring `lib/http.js:isAbs`. */
function isAbsPath(value) {
  return typeof value === "string" && (value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value));
}

function pushRoot(list, value) {
  if (isAbsPath(value)) list.push(resolve(value));
}

function pushWorkspaceRoots(list, workspace, environments) {
  if (!workspace || typeof workspace !== "object") return;
  pushRoot(list, workspace.path ?? workspace.directory ?? workspace.cwd);
  const envId = workspace.defaultEnvironmentId;
  if (environments && typeof envId === "string" && envId !== "") {
    if (typeof environments.get === "function") {
      try {
        const env = environments.get(envId);
        if (env && Array.isArray(env.resources)) {
          for (const res of env.resources) {
            if (res && res.kind === "dir") pushRoot(list, res.path);
          }
        }
      } catch {}
    }
    if (typeof environments.mainDirectory === "function") {
      try { pushRoot(list, environments.mainDirectory(envId)); } catch {}
    }
  }
}

/** The directories the host has opened as Workspaces. */
function registryRoots(ctx, list) {
  try {
    const registry = ctx.get("workspaceRegistry");
    if (registry !== undefined && typeof registry.list === "function") {
      for (const workspace of registry.list()) {
        pushWorkspaceRoots(list, workspace, registry.environments);
      }
      return true;
    }
  } catch {}
  try {
    const controller = ctx.get("workspaceController");
    if (controller !== undefined && typeof controller.list === "function") {
      for (const workspace of controller.list()) {
        pushWorkspaceRoots(list, workspace, controller.environments);
      }
      return true;
    }
  } catch {}
  return false;
}

/** The working directory of every live Session. */
function sessionRoots(ctx, list) {
  let found = false;
  try {
    const sessions = ctx.get("sessions");
    if (sessions === undefined || typeof sessions.list !== "function") return false;
    found = true;
    let workingDirectory;
    try { workingDirectory = ctx.get("workingDirectory"); } catch { workingDirectory = undefined; }
    for (const session of sessions.list()) {
      if (session === undefined || session === null) continue;
      let cwd;
      if (workingDirectory !== undefined && typeof workingDirectory.get === "function") {
        try { cwd = workingDirectory.get(session); } catch {}
      }
      if (!isAbsPath(cwd)) cwd = session.cwd;
      if (!isAbsPath(cwd) && session.header !== undefined && session.header !== null) cwd = session.header.cwd;
      pushRoot(list, cwd);
    }
  } catch {}
  return found;
}

/** The deployment's own sandbox roots: the fallback and any extra writable one. */
function policyRoots(ctx, list) {
  try {
    const policy = ctx.get("sandboxPolicy");
    if (policy === undefined) return false;
    pushRoot(list, policy.workspaceRoot);
    if (Array.isArray(policy.additionalWritableRoots)) {
      for (const root of policy.additionalWritableRoots) pushRoot(list, root);
    }
    return true;
  } catch {
    return false;
  }
}

/** Operator escape hatch for a deployment whose roots come from somewhere else. */
function envRoots(list) {
  let found = false;
  for (const key of ["DSH_GIT_EXTRA_ROOTS", "DSH_IDEA_EXTRA_ROOTS"]) {
    const raw = process.env[key];
    if (typeof raw !== "string" || raw.trim() === "") continue;
    for (const part of raw.split(delimiter)) pushRoot(list, part);
    found = true;
  }
  return found;
}

function normalizeForCompare(value) {
  return process.platform === "win32" ? value.replace(/^[A-Z]:/, (d) => d.toLowerCase()) : value;
}

function within(root, target) {
  const r = normalizeForCompare(root);
  const t = normalizeForCompare(target);
  if (t === r) return true;
  const prefix = r.endsWith(sep) ? r : r + sep;
  return t.startsWith(prefix);
}

/**
 * Build the gate for one plugin instance.
 *
 * @param {object} ctx - plugin context; the host services are read lazily so a
 *   composition that mounts this plugin before them still works.
 * @param {(message: string) => void} [warn] - one-shot diagnostics sink.
 * @returns {{ check: (cwd: unknown) => Promise<{ ok: boolean, error?: string }>, invalidate: () => void }}
 */
export function createWorkspaceGate(ctx, warn) {
  let cached = { at: 0, roots: [], hasProvider: false };
  let warnedOpen = false;
  const REALPATH_TTL_MS = 10_000;
  const realCache = new Map();
  // A single request checks both `cwd` and its resolved git root, and the
  // panel polls; a short verdict memo avoids repeating the same realpath and
  // root loop for the same path within one burst.
  const VERDICT_TTL_MS = 1000;
  const verdictCache = new Map();

  const cachedRealpath = async (p) => {
    const now = Date.now();
    const hit = realCache.get(p);
    if (hit !== undefined && now - hit.at < REALPATH_TTL_MS) return hit.real;
    let real = null;
    try { real = await realpath(p); } catch { real = null; }
    if (realCache.size >= 256) realCache.clear();
    realCache.set(p, { at: now, real });
    return real;
  };

  const collect = () => {
    const list = [];
    const hasEnv = envRoots(list);
    const hasRegistry = registryRoots(ctx, list);
    const hasSessions = sessionRoots(ctx, list);
    const hasPolicy = policyRoots(ctx, list);
    return {
      roots: [...new Set(list)],
      hasProvider: hasEnv || hasRegistry || hasSessions || hasPolicy
    };
  };

  const state = () => {
    const now = Date.now();
    if (now - cached.at < CACHE_MS) return cached;
    const next = collect();
    cached = { at: now, roots: next.roots, hasProvider: next.hasProvider };
    return cached;
  };

  const rememberVerdict = (key, verdict, rootsAt) => {
    if (verdictCache.size >= 256) verdictCache.clear();
    verdictCache.set(key, { at: Date.now(), rootsAt, verdict });
    return verdict;
  };

  return {
    invalidate() {
      cached = { at: 0, roots: [], hasProvider: false };
      realCache.clear();
      verdictCache.clear();
    },
    async check(cwd) {
      if (!isAbsPath(cwd)) return { ok: false, error: "cwd-required" };
      const current = state();
      const verdictKey = resolve(cwd);
      const hit = verdictCache.get(verdictKey);
      if (hit !== undefined && hit.rootsAt === current.at && Date.now() - hit.at < VERDICT_TTL_MS) return hit.verdict;
      const { roots: candidates, hasProvider } = current;
      if (candidates.length === 0) {
        if (hasProvider) {
          // A workspace provider is mounted, so zero roots means no workspace is
          // currently open — fail closed instead of opening the whole filesystem.
          return { ok: false, error: "cwd-not-workspace" };
        }
        // No registry, no live session and no sandbox policy: always fail closed.
        if (!warnedOpen) {
          warnedOpen = true;
          if (typeof warn === "function") {
            warn("no workspace roots are visible to this host; cwd is rejected until a workspace is opened or DSH_IDEA_EXTRA_ROOTS is set");
          }
        }
        return { ok: false, error: "cwd-not-workspace" };
      }
      let target;
      try { target = await realpath(resolve(cwd)); } catch { return { ok: false, error: "cwd-required" }; }
      for (const root of candidates) {
        const real = await cachedRealpath(root);
        if (real === null) continue;
        // `/` (or a Windows drive root) would make every path a workspace.
        if (real === sep || /^[A-Za-z]:[\\/]?$/.test(real)) continue;
        if (within(real, target)) return rememberVerdict(verdictKey, { ok: true }, current.at);
      }
      return rememberVerdict(verdictKey, { ok: false, error: "cwd-not-workspace" }, current.at);
    }
  };
}
