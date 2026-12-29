// dsh-git-manager — browser half (module-loader bundle)

window.__ModuleLoader__.load({
  id: "@lidaiyue/dsh-git",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    let React = require("react");
    if (React === null || typeof React !== "object") throw new Error("dsh-git-manager: react is unavailable");
    if (React.useState === undefined && React.default !== undefined && typeof React.default === "object") React = React.default;

    let createRoot;
    let createPortal;
    try {
      const rdc = require("react-dom/client");
      if (rdc !== null && typeof rdc === "object") createRoot = rdc.createRoot;
    } catch {}
    try {
      const rd = require("react-dom");
      if (rd !== null && typeof rd === "object") {
        if (typeof rd.createPortal === "function") createPortal = rd.createPortal;
        if (typeof createRoot !== "function") {
          createRoot = (el) => ({
            render: (node) => rd.render(node, el),
            unmount: () => { try { rd.unmountComponentAtNode(el); } catch {} }
          });
        }
      }
    } catch {}

    const PLUGIN = "dsh-git-manager";
    const STATE_PATH = "/plugins/dsh-git/git/state";
    const REPOS_PATH = "/plugins/dsh-git/git/repos";
    const REPO_STORE = "dsh.git-manager.repo.";
    const PIN_STORE = "dsh.git-manager.repoPin.";
    const PULL_MODE_STORE = "dsh.git-manager.pullMode";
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
    const COUNT_PATH = "/plugins/dsh-git/git/branch-counts";
    const RENAME_PATH = "/plugins/dsh-git/git/branch-rename";
    const OPERATION_PATH = "/plugins/dsh-git/git/operation";
    const INIT_PATH = "/plugins/dsh-git/git/init";
    const GIT_ID = "@lidaiyue/dsh-git";
    const GIT_KIND = "git";
    const COMMIT_PATH = "/plugins/dsh-git/git/commit";
    const ROLLBACK_PATH = "/plugins/dsh-git/git/rollback";
    const STAGE_PATH = "/plugins/dsh-git/git/stage";
    const PUSH_PATH = "/plugins/dsh-git/git/push";
    const MESSAGE_PATH = "/plugins/dsh-git/git/generate-message";
    const BRANCH_W_KEY = "dsh.git-manager.branchw";
    const FILE_PREFIX = "dsh-resource://file/";
    const ROW_H = 26;
    const DEFAULT_BRANCH_W = 220;
    // The commit list draws flat by default; grouping by directory is opt-in.
    const COMMIT_GROUP_KEY = "dsh.git-manager.commitGroup";
    // Same opt-in directory grouping for the log detail pane's changed files.
    const DETAIL_GROUP_KEY = "dsh.git-manager.detailGroup";
    // The commit detail pane sits to the RIGHT of the log now, so it is sized in
    // pixels of width rather than a fraction of the height. New key: the old
    // `detailh.v2` value was a fraction and must not be read as a width.
    // New key: the old px default (320) must not pin the detail pane narrow
    // now that it defaults to a share of the panel width until dragged.
    const DETAIL_W_KEY = "dsh.git-manager.detailw.v2";
    const DETAIL_MIN_W = 140;
    const DETAIL_MAX_W = 1600;
    // Height of the bottom diff pane, in pixels of the right column. 0/absent
    // means the default half share set in CSS.
    const DIFF_H_KEY = "dsh.git-manager.diffh";
    const DIFF_MIN_H = 120;
    // The panel's open state rides on a document attribute the editor reads
    // in CSS when the Git panel is mounted as its bottom dock.
    const DOCK_KEY = "dsh.git-manager.dock";

/* @diffjump-start */
const DIFF_HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Where every row of a unified diff sits in the file, so a diff view can answer
 * "which line is the reader looking at".
 *
 * `rows[i]` describes the i-th line of the diff, file headers included: `kind`
 * is the diff marker the row is painted with, `newLine` the 1-based line of the
 * new file the row stands for (0 outside a hunk). A removed row carries the
 * position the following line takes once the change lands, so a jump never
 * overshoots by the length of the deletion.
 *
 * `hunks[j]` names the two edges of one `@@` block: `headerRow` is the `@@`
 * row, `firstRow` / `lastRow` the block it introduces, so a viewport can pick
 * the block it is showing. `changeRow` is the first added row of the block (or
 * the first removed one when the block only deletes) and `changeLine` its
 * new-side line.
 */
function diffGeometry(text) {
  const raw = String(text === undefined || text === null ? "" : text);
  if (raw.trim() === "") return { rows: [], hunks: [] };
  const lines = raw.replace(/\n$/, "").split("\n");
  const rows = [];
  const hunks = [];
  let oldLine = 0;
  let newLine = 0;
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const head = DIFF_HUNK_HEADER.exec(line);
    if (head !== null) {
      oldLine = Number(head[1]);
      newLine = Number(head[3]);
      at = hunks.length;
      hunks.push({
        headerRow: i,
        firstRow: i + 1,
        lastRow: i,
        newStart: newLine,
        addRow: -1,
        addLine: 0,
        delRow: -1,
        delLine: 0,
        changeRow: i,
        changeLine: newLine
      });
      rows.push({ kind: "@", oldLine: 0, newLine: 0 });
      continue;
    }
    if (at < 0) {
      rows.push({ kind: "h", oldLine: 0, newLine: 0 });
      continue;
    }
    const hunk = hunks[at];
    const mark = line.charAt(0);
    if (mark === "\\") {
      // "\ No newline at end of file" belongs to the line before it.
      rows.push({ kind: "\\", oldLine: 0, newLine: 0 });
      continue;
    }
    if (mark === "+") {
      rows.push({ kind: "+", oldLine: 0, newLine });
      if (hunk.addRow < 0) {
        hunk.addRow = i;
        hunk.addLine = newLine;
      }
      newLine += 1;
    } else if (mark === "-") {
      rows.push({ kind: "-", oldLine, newLine });
      if (hunk.delRow < 0) {
        hunk.delRow = i;
        hunk.delLine = newLine;
      }
      oldLine += 1;
    } else {
      rows.push({ kind: " ", oldLine, newLine });
      oldLine += 1;
      newLine += 1;
    }
    hunk.lastRow = i;
  }
  for (let j = 0; j < hunks.length; j++) {
    const hunk = hunks[j];
    if (hunk.addRow >= 0) {
      hunk.changeRow = hunk.addRow;
      hunk.changeLine = hunk.addLine;
    } else if (hunk.delRow >= 0) {
      hunk.changeRow = hunk.delRow;
      hunk.changeLine = hunk.delLine;
    }
    if (hunk.changeLine < 1) hunk.changeLine = 1;
  }
  return { rows, hunks };
}

/**
 * New-side line of the hunk nearest `row` — a 0-based row of the diff, usually
 * the row at the viewport centre. 0 when the diff carries no hunk at all.
 */
function diffLineAt(hunks, row) {
  const list = Array.isArray(hunks) ? hunks : [];
  if (list.length === 0) return 0;
  const want = Number.isFinite(Number(row)) ? Number(row) : 0;
  let best = list[0];
  let bestGap = Infinity;
  for (let i = 0; i < list.length; i++) {
    const hunk = list[i];
    let gap = 0;
    if (want < hunk.headerRow) gap = hunk.headerRow - want;
    else if (want > hunk.lastRow) gap = want - hunk.lastRow;
    if (gap < bestGap) {
      bestGap = gap;
      best = hunk;
      if (gap === 0) break;
    }
  }
  return best.changeLine;
}
/* @diffjump-end */

/* @branch-tree-start */
/**
 * Expand/collapse key for a top-level group, or a repository under one, in
 * `leftOpen`.
 * @param {string} path
 * @param {string} group
 */
function groupOpenKey(path, group) {
  return path ? ("repo:" + path + ":" + group) : String(group || "");
}

/**
 * Whether a top-level group (local / remote / tags) or a repository under it
 * is expanded.
 *
 * A missing path addresses the group itself and falls back to the legacy
 * global `leftOpen.local` / `.remote` / `.tags` flags. Tags and remote stay
 * closed by default; local stays open. A path addresses that repository
 * under the group, and defaults to open so a newly discovered repository
 * is visible without a stored preference.
 * @param {Record<string, boolean>|null|undefined} leftOpen
 * @param {string} path
 * @param {string} group
 * @param {boolean} [fallback]
 */
function isGroupOpen(leftOpen, path, group, fallback) {
  const key = groupOpenKey(path, group);
  if (leftOpen && Object.prototype.hasOwnProperty.call(leftOpen, key)) {
    return group === "tags" && !path ? leftOpen[key] === true : leftOpen[key] !== false;
  }
  if (!path && leftOpen && Object.prototype.hasOwnProperty.call(leftOpen, group)) {
    return group === "tags" ? leftOpen[group] === true : leftOpen[group] !== false;
  }
  if (fallback !== undefined) return fallback !== false;
  if (!path) return group === "local";
  return true;
}

/**
 * Case-insensitive substring match used by the branch/tag search box.
 * @param {string} name
 * @param {string} query
 */
function matchBranchQuery(name, query) {
  const q = String(query || "").trim().toLowerCase();
  return q === "" || String(name || "").toLowerCase().indexOf(q) >= 0;
}

/**
 * Group remote-tracking branches by the remote name (`origin/main` → `origin`).
 * @param {Array<{name: string}>|null|undefined} remotes
 */
function groupRemoteBranches(remotes) {
  const groups = Object.create(null);
  const list = Array.isArray(remotes) ? remotes : [];
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    const name = row && row.name ? String(row.name) : "";
    if (name === "") continue;
    const slash = name.indexOf("/");
    const remote = slash < 0 ? name : name.slice(0, slash);
    if (!groups[remote]) groups[remote] = [];
    groups[remote].push(row);
  }
  return Object.keys(groups).sort().map((name) => ({ name, branches: groups[name] }));
}

/**
 * Load options for clicking a ref (branch, tag, or HEAD) under a repository.
 *
 * A click on the current repository only changes `selectedRef`. A click under
 * another repository also switches the panel context to that path, which is
 * what used to be the top-bar repository dropdown.
 * @param {string} currentPath
 * @param {string} repoPath
 * @param {string} [selectedRef]
 */
function refLoadOptions(currentPath, repoPath, selectedRef) {
  const path = repoPath || currentPath || "";
  return {
    repoPath: path,
    selectedRef: selectedRef || "",
    switchRepo: path !== "" && path !== (currentPath || "")
  };
}

function shortRemoteName(name, remote) {
  const prefix = remote + "/";
  return name.indexOf(prefix) === 0 ? name.slice(prefix.length) : name;
}

function filterRepoRefs(tree, query) {
  const local = (tree && Array.isArray(tree.local) ? tree.local : []).filter((b) => matchBranchQuery(b && b.name, query));
  const remote = (tree && Array.isArray(tree.remote) ? tree.remote : []).filter((b) => matchBranchQuery(b && b.name, query));
  const tags = (tree && Array.isArray(tree.tags) ? tree.tags : []).filter((b) => matchBranchQuery(b && b.name, query));
  const headName = (tree && tree.head) || "HEAD";
  const headMatch = matchBranchQuery("HEAD", query) || matchBranchQuery(headName, query);
  return { local, remote, tags, headMatch };
}

function branchNode(b, opts) {
  return {
    kind: "branch",
    name: opts.short || b.name,
    ref: b.name,
    current: opts.current === true,
    selected: opts.selected === true,
    remote: opts.remote === true
  };
}

/**
 * Stamp each commit with the repository it was read from, so a merged log
 * can show a repository column and open the right detail.
 * @param {Array|null|undefined} commits
 * @param {{path?: string, name?: string}|null|undefined} repo
 */
function decorateCommits(commits, repo) {
  const path = repo && repo.path ? repo.path : "";
  const name = (repo && repo.name) || path;
  const list = Array.isArray(commits) ? commits : [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c) continue;
    out.push({ ...c, repoPath: path, repoName: name });
  }
  return out;
}

/**
 * Merge per-repository logs into one date-ordered list.
 * @param {Array<{repo?: {path?: string, name?: string}, commits?: Array}>|null|undefined} groups
 */
function mergeRepoCommits(groups) {
  const out = [];
  const list = Array.isArray(groups) ? groups : [];
  for (let i = 0; i < list.length; i++) {
    const group = list[i];
    const commits = decorateCommits(group && group.commits, group && group.repo);
    for (let j = 0; j < commits.length; j++) out.push(commits[j]);
  }
  out.sort((a, b) => {
    const dt = (Number(b.at) || 0) - (Number(a.at) || 0);
    if (dt !== 0) return dt;
    const an = String(a.repoName || "");
    const bn = String(b.repoName || "");
    if (an < bn) return -1;
    if (an > bn) return 1;
    return String(a.hash || "").localeCompare(String(b.hash || ""));
  });
  return out;
}

/**
 * Stable key for a commit row when the same hash can appear in more than one
 * repository.
 * @param {{hash?: string, repoPath?: string}|null|undefined} c
 */
function commitRowKey(c) {
  return (c && c.repoPath ? c.repoPath + "\0" : "") + (c && c.hash ? c.hash : "");
}

function repoEntryRefs(entry, group, nameMatched) {
  const filtered = nameMatched ? filterRepoRefs(entry.tree, "") : entry.filtered;
  if (group === "local") return filtered.local;
  if (group === "remote") return filtered.remote;
  if (group === "tags") return filtered.tags;
  return [];
}

/**
 * Whether a repository's refs are on screen.
 *
 * A doubly collapsed state — the top-level group closed while the repository
 * under it is open — used to drop the subtree silently. A click on a branch
 * was still possible there (the group header sits right above it), and the
 * reload that follows kept it out of the tree, so the panel looked frozen or
 * flickering for a moment. An open repository therefore keeps its group open.
 * @param {Record<string, boolean>|null|undefined} leftOpen
 * @param {string} path
 * @param {string} group
 */
function repoRefsShown(leftOpen, path, group) {
  if (!isGroupOpen(leftOpen, "", group)) return false;
  return isGroupOpen(leftOpen, path, group, true);
}

/**
 * Build the left-hand branch tree.
 *
 * Groups are the roots — HEAD, then Local / Remote / Tags — including the
 * single-repository case. Each group carries a repository node, and the
 * branches, remotes, or tags hang under it. The branch search query keeps
 * this shape and hides groups or repositories that have no matching ref
 * (unless the repository name itself matches).
 *
 * @param {Array<{path: string, name?: string}>|null|undefined} repos
 * @param {Record<string, {head?: string, local?: Array, remote?: Array, tags?: Array}>|null|undefined} treesByPath
 * @param {{currentPath?: string, logRepoPath?: string, selectedRef?: string, query?: string, leftOpen?: Record<string, boolean>, cache?: Map<string, Array>}} [opts]
 *   `cache` carries branch lists across calls: one whose content did not
 *   change is returned as the same array, and it is pruned to the repositories
 *   present in this build so a removed repository does not leak.
 */
function buildRepoBranchTree(repos, treesByPath, opts) {
  const list = Array.isArray(repos) ? repos : [];
  const trees = treesByPath && typeof treesByPath === "object" ? treesByPath : {};
  const options = opts || {};
  const currentPath = options.currentPath || "";
  const logRepoPath = options.logRepoPath !== undefined ? options.logRepoPath : "";
  const selectedRef = options.selectedRef || "";
  const query = options.query || "";
  const leftOpen = options.leftOpen || {};
  const searching = String(query).trim() !== "";
  const activeRepo = logRepoPath === "" ? currentPath : logRepoPath;
  const activeHead = ((trees[activeRepo] || {}).head) || "";
  // Which branch row is highlighted: the active repository's current branch
  // when the log follows HEAD, otherwise the exact ref the log is filtered on.
  const selectedHere = (path, ref) => {
    if (path !== activeRepo) return false;
    if (!ref) return selectedRef === "" || selectedRef === "HEAD";
    if (selectedRef === "" || selectedRef === "HEAD") return ref === activeHead;
    return selectedRef === ref;
  };

  /**
   * A branch list with its current/selected flags folded in, compared by
   * content. Reusing the previous array when nothing moved keeps the render
   * quiet: the panel is rebuilt on every state poll, and a fresh list per repo
   * per tick is what made the left column repaint under the pointer.
   */
  const reusable = (key, next) => {
    current.add(key);
    const prev = cache.get(key);
    if (prev !== undefined && prev.length === next.length) {
      let same = true;
      for (let i = 0; i < next.length; i++) {
        const a = prev[i];
        const b = next[i];
        if (a.name !== b.name || a.current !== b.current || a.selected !== b.selected || a.remote !== b.remote) { same = false; break; }
      }
      if (same) return prev;
    }
    cache.set(key, next);
    return next;
  };
  const cache = options.cache instanceof Map ? options.cache : new Map();
  const current = new Set();

  const entries = [];
  for (let i = 0; i < list.length; i++) {
    const repo = list[i];
    if (!repo || !repo.path) continue;
    const path = repo.path;
    const tree = trees[path] || {};
    const name = repo.name || path;
    const nameMatched = searching && (matchBranchQuery(name, query) || matchBranchQuery(path, query));
    const filtered = filterRepoRefs(tree, nameMatched ? "" : query);
    if (searching && !nameMatched && filtered.local.length === 0 && filtered.remote.length === 0 && filtered.tags.length === 0) {
      continue;
    }
    entries.push({
      path,
      name,
      tree,
      filtered,
      nameMatched,
      current: path === currentPath
    });
  }

  const repoNode = (entry, group, children) => ({
    kind: "repository",
    path: entry.path,
    name: entry.name,
    current: entry.current,
    // Only branch rows carry the selection highlight; a repository header and
    // its branch would otherwise both read as selected.
    selected: false,
    group,
    open: searching ? true : repoRefsShown(leftOpen, entry.path, group),
    head: entry.tree.head || "",
    children
  });

  const localRepos = [];
  const remoteRepos = [];
  const tagRepos = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const currentRemote = (b) => b.name === entry.tree.head || (entry.tree.local || []).some((l) => l && l.current && l.upstream === b.name);
    const local = reusable(entry.path + "\0local", repoEntryRefs(entry, "local", entry.nameMatched).map((b) => branchNode(b, { current: b.current === true, selected: selectedHere(entry.path, b.name) })));
    const remote = groupRemoteBranches(repoEntryRefs(entry, "remote", entry.nameMatched)).map((g) => ({
      kind: "remote",
      name: g.name,
      children: reusable(entry.path + "\0remote\0" + g.name, g.branches.map((b) => branchNode(b, { short: shortRemoteName(b.name, g.name), current: currentRemote(b), selected: selectedHere(entry.path, b.name), remote: true })))
    }));
    const tags = reusable(entry.path + "\0tags", repoEntryRefs(entry, "tags", entry.nameMatched).map((b) => branchNode(b, { selected: selectedHere(entry.path, b.name) })));
    if (local.length > 0) localRepos.push(repoNode(entry, "local", local));
    if (remote.length > 0) remoteRepos.push(repoNode(entry, "remote", remote));
    if (tags.length > 0) tagRepos.push(repoNode(entry, "tags", tags));
  }

  const groupNode = (id, children, fallbackOpen) => ({
    kind: "group",
    id,
    open: searching ? true : isGroupOpen(leftOpen, "", id, fallbackOpen),
    children
  });

  const out = [];
  if (!searching || localRepos.length > 0) out.push(groupNode("local", localRepos, true));
  if (!searching || remoteRepos.length > 0) out.push(groupNode("remote", remoteRepos, false));
  if (!searching || tagRepos.length > 0) out.push(groupNode("tags", tagRepos, false));
  for (const key of Array.from(cache.keys())) {
    if (!current.has(key)) cache.delete(key);
  }
  return out;
}

/**
 * Whether the live HEAD / local / remote / tags fields may be merged onto
 * the repository at `currentPath`.
 *
 * Those fields come from the last completed state fetch and belong to `cwd`.
 * A click on another repository writes `repoPath` (and, once `load` starts,
 * `cwd`) before the new lists arrive, while `loading` is true; merging in
 * that window would briefly paint the previous repository's branches under
 * the one just selected.
 * @param {{currentPath?: string, cwd?: string, loading?: boolean}|null|undefined} state
 */
function liveRepoTreeApplies(state) {
  const currentPath = state && state.currentPath ? state.currentPath : "";
  if (!currentPath) return false;
  if (state && state.loading === true) return false;
  return (state && state.cwd ? state.cwd : "") === currentPath;
}

/**
 * Stored tree for `currentPath`, overlaid with live lists only when they
 * belong to that repository. Otherwise the stored entry is returned as-is
 * so a cross-repo selection cannot rewrite its children.
 * @param {object|null|undefined} stored
 * @param {{head?: string, local?: Array, remote?: Array, tags?: Array}|null|undefined} live
 * @param {{currentPath?: string, cwd?: string, loading?: boolean}|null|undefined} state
 */
function mergeLiveRepoTree(stored, live, state) {
  if (!liveRepoTreeApplies(state)) return stored;
  const prior = stored && typeof stored === "object" ? stored : {};
  const src = live && typeof live === "object" ? live : {};
  return {
    ...prior,
    head: src.head || prior.head || "",
    local: src.local || [],
    remote: src.remote || [],
    tags: src.tags !== undefined ? src.tags : (prior.tags || [])
  };
}

/**
 * Fields whose reference change is a structural left-tree change.
 * Selection — `selectedRef`, `logRepoPath`, `repoPath`, `treeShown` — is
 * not listed: those only flip flags the portal patches in place.
 */
const TREE_STRUCTURE_KEYS = ["repos", "tags"];

/**
 * Next `treeVersion` after a data write. Returns the incoming version when
 * the caller already bumped it, otherwise bumps only when structural
 * fields moved (repository list, tag list, or a `repoTrees` entry).
 * @param {{treeVersion?: number, repos?: *, tags?: *, repoTrees?: object}|null|undefined} prev
 * @param {{treeVersion?: number, repos?: *, tags?: *, repoTrees?: object}|null|undefined} next
 */
function nextTreeVersion(prev, next) {
  const incoming = next || {};
  const prior = prev || {};
  if (incoming.treeVersion !== prior.treeVersion) return incoming.treeVersion || 0;
  let dirty = false;
  for (let i = 0; i < TREE_STRUCTURE_KEYS.length; i++) {
    if (incoming[TREE_STRUCTURE_KEYS[i]] !== prior[TREE_STRUCTURE_KEYS[i]]) { dirty = true; break; }
  }
  if (!dirty && incoming.repoTrees !== prior.repoTrees) {
    const a = incoming.repoTrees || {};
    const b = prior.repoTrees || {};
    const paths = Object.keys(a);
    if (paths.length !== Object.keys(b).length) dirty = true;
    for (let i = 0; !dirty && i < paths.length; i++) {
      if (a[paths[i]] !== b[paths[i]]) dirty = true;
    }
  }
  return dirty ? (prior.treeVersion || 0) + 1 : (prior.treeVersion || 0);
}

/**
 * Fingerprint of one repository's tree as drawn. The stored entry's identity
 * covers a reused map; head and list lengths cover a live overlay so a
 * freshly allocated object with the same content does not look new.
 * @param {string} path
 * @param {object|null|undefined} stored
 * @param {object|null|undefined} used
 * @param {function(*): string} refId
 */
function repoTreeDepKey(path, stored, used, refId) {
  const drawn = used !== undefined ? used : stored;
  const id = typeof refId === "function" ? refId(stored) : (stored ? "s" : "none");
  if (!drawn) return [path, id].join("\0");
  return [path, id, drawn.head || "", (drawn.local || []).length, (drawn.remote || []).length].join("\0");
}

/**
 * Whether the left-tree portal may skip `render`.
 *
 * The commit dialog unmounts `.dgit-btree`. A root still bound to that
 * previous host (or already torn down) must not skip: the new host is
 * empty, and painting into the detached root leaves the column blank.
 * @param {Element|null|undefined} mount
 * @param {Element|null|undefined} rootMount the node `createRoot` was called on
 * @param {Array|null|undefined} painted
 * @param {Array|null|undefined} next
 */
function btreePaintIsCurrent(mount, rootMount, painted, next) {
  if (!mount || mount !== rootMount) return false;
  if (!painted || !next || next.length !== painted.length) return false;
  for (let i = 0; i < next.length; i++) {
    if (next[i] !== painted[i]) return false;
  }
  return true;
}
/* @branch-tree-end */

    const I18N = {
      zh: {
        title: "Git",
        moreActions: "更多操作",
        search: "文本或哈希",
        branch: "分支",
        user: "用户",
        date: "日期",
        today: "今天",
        week: "最近 7 天",
        month: "最近 30 天",
        local: "Local",
        remote: "Remote",
        tags: "Tags",
        head: "HEAD (Current Branch)",
        empty: "没有提交",
        noRepo: "当前工作区不是 Git 仓库",
        noWorkspace: "当前会话没有工作区",
        remoteHostHint: "当前会话使用远程 SSH 主机，Git 面板仅支持本地目录",
        noSession: "没有打开的会话",
        loading: "正在读取 Git…",
        checkout: "正在切换分支…",
        checkoutFail: "切换失败",
        checkoutStashed: "已暂存本地更改并切换",
        checkoutDirty: "本地更改会被覆盖，请先提交或暂存后再切换",
        pullDirty: "本地更改会被拉取覆盖，请先提交或暂存",
        pullNoTracking: "当前分支没有上游分支，且无法确定远端默认分支，请用命令行 git pull <remote> <branch>",
        stashConflict: "操作已完成，但恢复本地更改时发生冲突，改动仍保存在 stash",
        dirty: "未提交更改",
        refreshStatus: "刷新 Git 状态与提交记录",
        closePanel: "收起 Git 面板",
        clear: "清空",
        commitHint: "提交更改",
        commitSubmitHint: "{key} 提交",
        commitPushHint: "{key} 提交并推送",
        files: "变更文件",
        doubleCheckout: "双击检出",
        copied: "已复制哈希",
        pull: "拉取",
        pulling: "正在 git pull…",
        pullOk: "已拉取",
        pullFail: "拉取失败",
        pullMerge: "合并拉取",
        pullRebase: "变基拉取",
        pullAll: "拉取全部仓库",
        pullRepo: "拉取 {name}",
        pullRebaseRepo: "变基拉取 {name}",
        pullingRepo: "正在拉取 {name}…",
        pullingAll: "正在拉取全部仓库…",
        pullOkRepo: "已拉取 {name}",
        pullFailRepo: "{name} 拉取失败：{error}",
        pullAllOk: "已拉取 {n} 个仓库（{names}）",
        pullAllFail: "全部仓库拉取失败（{names}）",
        pullAllPartial: "拉取部分失败：成功 {ok}（{okNames}），失败 {fail}（{failNames}）",
        pullMore: "更多拉取选项",
        merge: "合并到当前分支",
        mergeOk: "已合并",
        mergeFail: "合并失败",
        checkoutMenu: "检出",
        deleteBranch: "删除分支",
        deleteRemote: "删除远程分支",
        deleteConfirm: "确定删除分支 {name}？未合并的提交可能丢失。",
        deleteOk: "已删除",
        deletePruned: "远端已不存在，已清理本地引用",
        deleteFail: "删除失败",
        deleteCurrent: "不能删除当前分支",
        noDiff: "没有内容变更",
        diffTitle: "变更",
        jumpSource: "在 diff 区域查看源文件 ({key})",
        jumpFail: "无法打开该文件",
        jumpMissing: "该文件已不在工作区（已删除或重命名）",
        backToDiff: "返回 Diff",
        sourceLoading: "正在打开源文件…",
        sourceBinary: "该文件不是文本文件，无法在这里预览",
        commitTitle: "提交",
        staged: "待提交",
        changes: "更改",
        unversioned: "未跟踪",
        stageToCommit: "添加到待提交",
        stageOk: "已添加到待提交",
        stageFail: "添加到待提交失败",
        groupByDir: "按目录分组",
        flatList: "显示为单列表",
        fileUnit: "",
        commitMsg: "提交说明",
        commitBtn: "提交",
        commitPush: "提交并推送",
        committing: "正在提交…",
        genMessage: "生成提交信息",
        genWorking: "正在生成…",
        genOk: "已生成提交信息",
        genFail: "生成失败",
        genNoChanges: "没有可提交的变更",
        push: "推送",
        pushing: "正在推送…",
        commitOk: "已提交",
        pushOk: "已推送",
        commitFail: "提交失败",
        pushFail: "推送失败",
        pushAll: "推送全部仓库",
        pushRepo: "推送 {name}",
        pushingRepo: "正在推送 {name}…",
        pushingAll: "正在推送全部仓库…",
        pushOkRepo: "已推送 {name}",
        pushFailRepo: "{name} 推送失败：{error}",
        pushAllOk: "已推送 {n} 个仓库（{names}）",
        pushAllFail: "全部仓库推送失败（{names}）",
        pushAllPartial: "推送部分失败：成功 {ok}（{okNames}），失败 {fail}（{failNames}）",
        pushMore: "更多推送选项",
        noRemote: "当前仓库没有配置远程，无法推送",
        pushDetached: "当前处于分离 HEAD，无法设置上游并推送",
        noFiles: "请选择要提交的文件",
        noMessage: "请填写提交说明",
        rollbackTitle: "回滚更改",
        rollbackFiles: "{n} 个文件",
        rollbackUntracked: "删除未跟踪文件",
        rollbackConfirm: "确定回滚 {name}？更改将无法恢复。",
        rollbackConfirmMany: "确定回滚选中的 {n} 个文件？更改将无法恢复。",
        rollbackUntrackedConfirm: "确定删除未跟踪文件 {name}？",
        rollingBack: "正在回滚…",
        rollbackOk: "已回滚 {n} 个文件",
        rollbackOkOne: "已回滚 {name}",
        rollbackFail: "回滚失败",
        rollbackDirBlocked: "回滚 {name} 会删除同名目录中的未跟踪文件，已取消",
        back: "返回历史",
        prevFile: "上一个文件",
        nextFile: "下一个文件",
        cherry: "Cherry-pick 到当前分支",
        cherrying: "正在 cherry-pick…",
        cherryOk: "已 cherry-pick",
        cherryFail: "Cherry-pick 失败",
        cherryNeed: "请先选择一条历史提交",
        cherryWorking: "不能 cherry-pick 未提交更改",
        cherrySame: "这条就是当前 HEAD",
        tabMessage: "提交说明",
        newBranch: "新建分支",
        newBranchTitle: "新建分支",
        newBranchFrom: "基于",
        newBranchName: "分支名",
        newBranchPlaceholder: "例如 feature/login",
        newBranchHint: "从 {from} 创建并检出",
        createBranchBtn: "创建",
        creating: "正在创建分支…",
        createOk: "已创建分支",
        createFail: "创建分支失败",
        branchRequired: "请填写分支名",
        branchInvalid: "分支名不合法",
        branchTooLong: "分支名过长",
        branchExists: "分支已存在",
        initRepo: "初始化 Git 仓库",
        initRepoDesc: "当前工作区还不是 Git 仓库，可以在这里执行 git init。",
        initRepoHint: "将在当前工作区创建 .git 目录",
        initBtn: "git init",
        initing: "正在初始化…",
        initOk: "已初始化 Git 仓库",
        initFail: "初始化失败",
        cancel: "取消",
        renameBranch: "重命名分支",
        renameTitle: "重命名分支",
        renameBtn: "重命名",
        renaming: "正在重命名…",
        renameOk: "已重命名分支",
        renameFail: "重命名失败",
        branchSame: "名称没有变化",
        branchMissing: "分支不存在",
        conflictMerge: "合并冲突",
        conflictCherry: "Cherry-pick 冲突",
        conflictRevert: "Revert 冲突",
        conflictRebase: "变基冲突",
        conflictHint: "请解决冲突文件后继续，或中止本次操作。",
        opContinue: "继续",
        opAbort: "中止",
        opWorking: "正在处理…",
        opOk: "已完成",
        opAbortOk: "已中止",
        opFail: "操作失败",
        noOperation: "当前没有进行中的操作"
      },
      en: {
        title: "Git",
        moreActions: "More actions",
        search: "Text or hash",
        branch: "Branch",
        user: "User",
        date: "Date",
        today: "Today",
        week: "Last 7 days",
        month: "Last 30 days",
        local: "Local",
        remote: "Remote",
        tags: "Tags",
        head: "HEAD (Current Branch)",
        empty: "No commits",
        noRepo: "This workspace is not a Git repository",
        noWorkspace: "This session has no workspace",
        remoteHostHint: "This session runs on a remote SSH host; the Git panel only supports local directories",
        noSession: "No session is open",
        loading: "Reading Git…",
        checkout: "Checking out…",
        checkoutFail: "Checkout failed",
        checkoutStashed: "Stashed local changes and switched",
        checkoutDirty: "Local changes would be overwritten. Commit or stash them before switching.",
        pullDirty: "Local changes would be overwritten by pull. Commit or stash them first.",
        pullNoTracking: "This branch has no upstream and the remote default branch is unknown; run git pull <remote> <branch> manually",
        stashConflict: "Finished, but restoring local changes conflicted. They are still in the stash.",
        dirty: "Uncommitted changes",
        refreshStatus: "Refresh Git status and log",
        closePanel: "Collapse Git panel",
        clear: "Clear",
        commitHint: "Commit changes",
        commitSubmitHint: "{key} to commit",
        commitPushHint: "{key} to commit and push",
        files: "Changed files",
        doubleCheckout: "Double-click to check out",
        copied: "Copied hash",
        pull: "Pull",
        pulling: "git pull…",
        pullOk: "Pulled",
        pullFail: "Pull failed",
        pullMerge: "Pull (merge)",
        pullRebase: "Pull (rebase)",
        pullAll: "Pull all repositories",
        pullRepo: "Pull {name}",
        pullRebaseRepo: "Pull {name} (rebase)",
        pullingRepo: "Pulling {name}…",
        pullingAll: "Pulling all repositories…",
        pullOkRepo: "Pulled {name}",
        pullFailRepo: "Pull failed for {name}: {error}",
        pullAllOk: "Pulled {n} repositories ({names})",
        pullAllFail: "Pull failed for every repository ({names})",
        pullAllPartial: "Pull finished with failures: {ok} succeeded ({okNames}), {fail} failed ({failNames})",
        pullMore: "More pull options",
        merge: "Merge into current branch",
        mergeOk: "Merged",
        mergeFail: "Merge failed",
        checkoutMenu: "Check out",
        deleteBranch: "Delete branch",
        deleteRemote: "Delete remote branch",
        deleteConfirm: "Delete branch {name}? Unmerged commits may be lost.",
        deleteOk: "Deleted",
        deletePruned: "Already gone on the remote; stale local ref removed",
        deleteFail: "Delete failed",
        deleteCurrent: "Cannot delete the current branch",
        noDiff: "No content changes",
        diffTitle: "Diff",
        jumpSource: "View source in the diff pane ({key})",
        jumpFail: "Could not open that file",
        jumpMissing: "That file is no longer in the working tree (deleted or renamed)",
        backToDiff: "Back to diff",
        sourceLoading: "Opening source…",
        sourceBinary: "This file is not text and cannot be previewed here",
        commitTitle: "Commit",
        staged: "Staged",
        changes: "Changes",
        unversioned: "Unversioned Files",
        stageToCommit: "Add to commit",
        stageOk: "Added to commit",
        stageFail: "Could not add to commit",
        groupByDir: "Group by directory",
        flatList: "Show as a flat list",
        fileUnit: "files",
        commitMsg: "Commit Message",
        commitBtn: "Commit",
        commitPush: "Commit and Push",
        committing: "Committing…",
        genMessage: "Generate commit message",
        genWorking: "Generating…",
        genOk: "Commit message generated",
        genFail: "Generation failed",
        genNoChanges: "No changes to commit",
        push: "Push",
        pushing: "Pushing…",
        commitOk: "Committed",
        pushOk: "Pushed",
        commitFail: "Commit failed",
        pushFail: "Push failed",
        pushAll: "Push all repositories",
        pushRepo: "Push {name}",
        pushingRepo: "Pushing {name}…",
        pushingAll: "Pushing all repositories…",
        pushOkRepo: "Pushed {name}",
        pushFailRepo: "Push failed for {name}: {error}",
        pushAllOk: "Pushed {n} repositories ({names})",
        pushAllFail: "Push failed for every repository ({names})",
        pushAllPartial: "Push finished with failures: {ok} succeeded ({okNames}), {fail} failed ({failNames})",
        pushMore: "More push options",
        noRemote: "This repository has no remote configured, so it cannot be pushed.",
        pushDetached: "HEAD is detached, so an upstream cannot be set and the push was not started.",
        noFiles: "Select files to commit",
        noMessage: "Enter a commit message",
        rollbackTitle: "Rollback changes",
        rollbackFiles: "{n} files",
        rollbackUntracked: "Delete untracked file",
        rollbackConfirm: "Roll back {name}? These changes cannot be recovered.",
        rollbackConfirmMany: "Roll back the {n} selected files? These changes cannot be recovered.",
        rollbackUntrackedConfirm: "Delete the untracked file {name}?",
        rollingBack: "Rolling back…",
        rollbackOk: "Rolled back {n} files",
        rollbackOkOne: "Rolled back {name}",
        rollbackFail: "Rollback failed",
        rollbackDirBlocked: "Rolling back {name} would delete untracked files in a same-named directory; cancelled",
        back: "Back to log",
        prevFile: "Previous file",
        nextFile: "Next file",
        cherry: "Cherry-pick onto current branch",
        cherrying: "Cherry-picking…",
        cherryOk: "Cherry-picked",
        cherryFail: "Cherry-pick failed",
        cherryNeed: "Select a commit first",
        cherryWorking: "Cannot cherry-pick uncommitted changes",
        cherrySame: "That commit is already HEAD",
        tabMessage: "Commit message",
        newBranch: "New branch",
        newBranchTitle: "New Branch",
        newBranchFrom: "From",
        newBranchName: "Branch name",
        newBranchPlaceholder: "e.g. feature/login",
        newBranchHint: "Create and check out from {from}",
        createBranchBtn: "Create",
        creating: "Creating branch…",
        createOk: "Branch created",
        createFail: "Create branch failed",
        branchRequired: "Enter a branch name",
        branchInvalid: "Invalid branch name",
        branchTooLong: "Branch name is too long",
        branchExists: "Branch already exists",
        initRepo: "Initialize Git repository",
        initRepoDesc: "This workspace is not a Git repository yet. You can run git init here.",
        initRepoHint: "Creates a .git directory in the current workspace",
        initBtn: "git init",
        initing: "Initializing…",
        initOk: "Git repository initialized",
        initFail: "Init failed",
        cancel: "Cancel",
        renameBranch: "Rename branch",
        renameTitle: "Rename Branch",
        renameBtn: "Rename",
        renaming: "Renaming…",
        renameOk: "Branch renamed",
        renameFail: "Rename failed",
        branchSame: "The name is unchanged",
        branchMissing: "Branch does not exist",
        conflictMerge: "Merge conflict",
        conflictCherry: "Cherry-pick conflict",
        conflictRevert: "Revert conflict",
        conflictRebase: "Rebase conflict",
        conflictHint: "Resolve the conflicted files and continue, or abort this operation.",
        opContinue: "Continue",
        opAbort: "Abort",
        opWorking: "Working…",
        opOk: "Done",
        opAbortOk: "Aborted",
        opFail: "Operation failed",
        noOperation: "No operation in progress"
      }
    };

    const STYLE = [
      // The Git panel is a dock inside the editor page now: it has no host on the
      // panel, no strip of its own, and no standalone workspace. The editor body
      // reserves the pane it fills, so the only rule it needs is its own box.
      ".dgit-tabpage{width:100%;height:100%;min-height:0;min-width:0;display:flex;flex-direction:column;position:relative}",
      ".dgit-tabpage>.dgit-host{flex:1 1 auto;width:100%;height:100%}",
      ".dgit-host{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary)}",
      ".dgit-host *{box-sizing:border-box}",
      ".dgit-host button:focus-visible,.dgit-host input:focus-visible,.dgit-host select:focus-visible,.dgit-host textarea:focus-visible,.dgit-host [tabindex]:focus-visible{outline:2px solid var(--dsw-alias-link,#3d6fd9);outline-offset:-2px}",
      ".dgit-shell{flex:auto;min-height:0;height:100%;display:flex;flex-direction:column;min-width:0;position:relative;container-type:inline-size}",
      ".dgit-spacer{flex:auto}",
      ".dgit-iconbtn{appearance:none;background:transparent;border:0;width:26px;height:26px;border-radius:7px;color:var(--dsw-alias-label-secondary);cursor:pointer;display:inline-flex;align-items:center;justify-content:center}",
      ".dgit-iconbtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
      ".dgit-iconbtn:disabled{opacity:.45;cursor:default}",
      ".dgit-iconbtn[data-on=true]{color:var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-textbtn{appearance:none;border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.14));background:transparent;color:var(--dsw-alias-label-primary);height:26px;padding:0 9px;border-radius:7px;font:inherit;font-size:12px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:none;white-space:nowrap}",
      ".dgit-textbtn:hover:not([disabled]){background:var(--dsw-alias-interactive-bg-hover)}",
      ".dgit-textbtn:disabled{opacity:.45;cursor:default}",
      ".dgit-menurule{height:1px;margin:4px 6px;background:var(--dsw-alias-border-l4,rgba(0,0,0,.08));border:0}",
      ".dgit-menu button[data-on=true]{font-weight:600}",
      // Icon-only toolbar actions. Native `title` waits ~1s and is easy to miss,
      // so the label floats under the button on hover. The tools row sits above
      // the commit list; without that z-index the tip is painted underneath it.
      // Anchored to the button's right edge so a long label stays inside the column.
      ".dgit-tools{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(255,255,255,.06));min-height:34px;position:relative;z-index:4}",
      ".dgit-tip{position:relative}",
      ".dgit-tip[data-tip]::after{content:attr(data-tip);position:absolute;top:calc(100% + 6px);right:0;z-index:5;padding:4px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-1,#2c2f33);color:var(--dsw-alias-label-primary,#fff);border:1px solid var(--dsw-alias-border-l4,rgba(255,255,255,.14));box-shadow:0 8px 24px rgba(0,0,0,.28);font-size:12px;font-weight:400;line-height:1.35;letter-spacing:0;white-space:nowrap;pointer-events:none;opacity:0;transform:translateY(-2px);transition:opacity .12s ease,transform .12s ease}",
      ".dgit-tip[data-tip]:hover::after,.dgit-tip[data-tip]:focus-visible::after{opacity:1;transform:translateY(0);transition-delay:.12s}",
      ".dgit-search{flex:1 1 140px;min-width:96px;height:26px;display:flex;align-items:center;gap:6px;padding:0 6px 0 8px;border-radius:6px;background:var(--dsw-alias-bg-module-platform,rgba(255,255,255,.04));border:1px solid var(--dsw-alias-border-l4,transparent)}",
      ".dgit-search input{flex:1;min-width:0;height:24px;border:0;outline:none;background:transparent;color:inherit;font:inherit;font-size:12px}",
      ".dgit-search input::placeholder{color:var(--dsw-alias-label-tertiary)}",
      ".dgit-clearbtn{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);width:18px;height:18px;padding:0;border-radius:4px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:none;font-size:12px;line-height:1}",
      ".dgit-clearbtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
      ".dgit-commitbtn{appearance:none;border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.14));background:transparent;color:var(--dsw-alias-label-primary);height:26px;padding:0 9px;border-radius:7px;font:inherit;font-size:12px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:5px;flex:none;white-space:nowrap}",
      ".dgit-commitbtn:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dgit-commitbtn[data-dirty=\"1\"]{border-color:rgba(61,111,217,.45);color:var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-commitcount{font-size:10.5px;line-height:1;padding:2px 5px;border-radius:999px;background:rgba(61,111,217,.16);font-variant-numeric:tabular-nums}",
      ".dgit-sel{flex:0 1 auto;min-width:56px;max-width:160px;height:26px;border-radius:6px;background:var(--dsw-alias-bg-module-platform,rgba(255,255,255,.04));border:1px solid var(--dsw-alias-border-l4,transparent);color:inherit;font:inherit;font-size:12px;padding:0 6px}",
      ".dgit-body{flex:auto;min-height:0;display:flex}",
      ".dgit-left{flex:0 0 auto;width:clamp(96px,var(--dgit-bw,220px),30cqw);min-width:0;border-right:.5px solid var(--dsw-alias-border-l4,rgba(255,255,255,.06));display:flex;flex-direction:column;min-height:0}",
      // `position:relative` is what makes `z-index` count here: without it the
      // next sibling paints over two of the five pixels and the grab area all
      // but disappears.
      ".dgit-bsplit{position:relative;flex:none;width:5px;cursor:ew-resize;margin-right:-2px;z-index:2}",
      ".dgit-bsplit:hover{background:var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-btree{flex:auto;min-height:0;overflow:auto;padding:0 0 8px;overscroll-behavior:contain}",
      // Group headers share the commit row height so the tree starts flush
      // with the top of the log column on the right.
      ".dgit-sec{padding:0 10px;height:26px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary);display:flex;align-items:center;gap:6px;cursor:pointer;user-select:none}",
      ".dgit-brow{flex:1 1 auto;min-width:0;width:100%;display:flex;align-items:center;gap:6px;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;text-align:left;padding:3px 26px 3px 18px;cursor:pointer;border-radius:0}",
      ".dgit-brow:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06))}",
      ".dgit-brow[data-on=true],.dgit-brow[data-on=true]:hover{background:rgba(61,111,217,.22);box-shadow:inset 2px 0 0 var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-brow[data-current=true]{color:#e0b040}",
      ".dgit-bitem{position:relative;display:flex;align-items:center;min-width:0;width:100%}",
      ".dgit-bmore{position:absolute;right:3px;top:50%;transform:translateY(-50%);appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);width:20px;height:20px;border-radius:5px;padding:0;font-size:12px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;opacity:0;pointer-events:none}",
      ".dgit-bitem:hover .dgit-bmore,.dgit-bitem:focus-within .dgit-bmore{opacity:1;pointer-events:auto}",
      ".dgit-bmore:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
      ".dgit-dot{width:8px;height:8px;border-radius:99px;flex:none;background:#59b35a}",
      ".dgit-bname{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      // Branch row layout: name takes the room, counts sit flush right.
      ".dgit-brow .dgit-bname{flex:auto}",
      ".dgit-bcounts{flex:none;display:flex;gap:5px;margin-left:auto;padding-right:2px;font-size:10.5px;line-height:1;font-variant-numeric:tabular-nums}",
      ".dgit-bc[data-k=a]{color:#59b35a}",
      ".dgit-bc[data-k=b]{color:#e0b040}",
      ".dgit-brows{display:flex;flex-direction:column}",
      ".dgit-rrow{width:100%;display:flex;align-items:center;gap:4px;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:600;text-align:left;padding:4px 8px;cursor:pointer}",
      ".dgit-rrow:hover,.dgit-rrow[data-on=true]{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06))}",
      ".dgit-chev{flex:none;width:14px;color:var(--dsw-alias-label-tertiary);display:inline-flex;align-items:center;justify-content:center}",
      ".dgit-sec[data-depth=\"1\"]{padding-left:16px}",
      ".dgit-sec[data-depth=\"2\"]{padding-left:28px;font-weight:500}",
      ".dgit-brow[data-depth=\"1\"]{padding-left:28px}",
      ".dgit-brow[data-depth=\"2\"]{padding-left:40px}",
      ".dgit-brow[data-depth=\"3\"]{padding-left:52px}",
      ".dgit-rrow[data-depth=\"1\"]{padding-left:16px}",
      // The right column stacks the top row (log + detail) above the diff
      // pane, which spans that whole width.
      ".dgit-right{flex:auto;min-width:0;min-height:0;display:flex;flex-direction:column}",
      ".dgit-top{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:row}",
      // No visible scrollbar here: opening the bottom diff pane shrinks the
      // log, and a classic scrollbar appearing would shift the author/date
      // columns left. Wheel and arrow-key scrolling still work.
      ".dgit-table{flex:auto;min-width:0;min-height:80px;overflow:auto;overscroll-behavior:contain;scrollbar-width:none;-ms-overflow-style:none}",
      ".dgit-table::-webkit-scrollbar{display:none}",
      ".dgit-row{display:grid;grid-template-columns:minmax(0,1fr) 96px 128px;align-items:stretch;height:" + ROW_H + "px;cursor:pointer}",
      ".dgit-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.04))}",
      ".dgit-row[data-on=true]{background:rgba(61,111,217,.22)}",
      ".dgit-msg{min-width:0;display:flex;align-items:center;gap:8px;padding:0 10px;font-size:12.5px}",
      ".dgit-subj{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dgit-author,.dgit-date{display:flex;align-items:center;padding:0 10px;font-size:12px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".dgit-pill{flex:none;display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 7px;border-radius:3px;font-size:11px;background:rgba(89,179,90,.18);color:#8fd48f}",
      ".dgit-pill[data-k=remote]{background:rgba(181,126,220,.18);color:#d2b3ee}",
      ".dgit-pill[data-k=tag]{background:rgba(224,176,64,.18);color:#e8c56a}",
      ".dgit-pill[data-k=head]{background:rgba(91,155,213,.2);color:#9cc4ea}",
      ".dgit-status,.dgit-empty{flex:auto;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary);font-size:13px;padding:16px}",
      ".dgit-detail{flex:0 0 auto;align-self:stretch;width:clamp(120px,var(--dgit-detail-w,44cqw),60cqw);min-width:0;min-height:0;border-left:.5px solid var(--dsw-alias-border-l3);display:flex;flex-direction:column;position:relative;overflow:hidden;background:var(--dsw-alias-bg-base,#fff)}",
      ".dgit-detail-handle{position:absolute;top:0;bottom:0;left:-4px;width:8px;cursor:col-resize;z-index:4;background:transparent}",
      ".dgit-dbody{flex:auto;min-height:0;overflow:hidden;display:flex;flex-direction:column}",
      ".dgit-dmeta{flex:none;max-height:24%;min-height:0;padding:7px 10px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.06));overflow:auto;overscroll-behavior:contain;font-size:12px;line-height:1.5}",
      ".dgit-dmsubj{font-size:12.5px;font-weight:600;line-height:1.45;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}",
      ".dgit-dmbody{margin-top:4px;font-size:12px;white-space:pre-wrap;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
      ".dgit-dmmeta{margin-top:4px;font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".dgit-dfileshead{flex:none;display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.06));font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}",
      ".dgit-dfileshead .dgit-iconbtn{width:22px;height:22px;border-radius:5px;flex:none}",
      ".dgit-dfiles{flex:1 1 auto;min-height:72px;overflow:auto;padding:4px 0;outline:none;overscroll-behavior:contain}",
      ".dgit-frow{width:100%;display:flex;align-items:center;gap:8px;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;text-align:left;padding:3px 12px;cursor:pointer;outline:none}",
      ".dgit-frow:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dgit-frow[data-on=true],.dgit-frow[data-on=true]:hover{background:rgba(61,111,217,.22)}",
      ".dgit-ddirrow{width:100%;display:flex;align-items:center;gap:5px;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;text-align:left;padding:3px 12px 3px 8px;cursor:pointer;outline:none;min-width:0}",
      ".dgit-ddirrow:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dgit-ddirrow .dgit-carrow{width:9px}",
      ".dgit-frow[data-tree=true]{gap:5px}",
      ".dgit-frow[data-tree=true] .dgit-fst{width:15px;text-align:center}",
      ".dgit-fst{width:16px;flex:none;font-weight:600;font-size:11px}",
      ".dgit-fst[data-s=A],.dgit-fst[data-s=C]{color:#59b35a}",
      ".dgit-fst[data-s=D]{color:#e07a5f}",
      ".dgit-fst[data-s=M],.dgit-fst[data-s=R]{color:#5b9bd5}",
      ".dgit-diff{flex:auto;min-height:0;overflow:auto;border-top:.5px solid var(--dsw-alias-border-l3);font-family:ui-monospace,Menlo,monospace;font-size:11px;line-height:1.45;padding:6px 0;margin:0;overscroll-behavior:contain}",
      // Bottom diff pane: spans the log + detail columns and defaults to half
      // the right column's height; dragging its top edge resizes it.
      ".dgit-diffpane{position:relative;flex:0 0 var(--dgit-diffh,50%);min-height:120px;max-height:85%;min-width:0;display:flex;flex-direction:column;overflow:hidden;border-top:.5px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-base,#fff)}",
      // The working editor's footer must remain reachable even when the diff
      // pane takes half the right column and the top row gets short.
      ".dgit-detail-work .dgit-dbody{overflow:auto}",
      ".dgit-detail-work .dgit-dfiles{min-height:64px}",
      ".dgit-diffpane .dgit-diff{flex:1 1 auto;min-height:0;border-top:0}",
      ".dgit-diffsplit{position:absolute;top:-4px;left:0;right:0;height:8px;cursor:ns-resize;z-index:5;background:transparent}",
      ".dgit-diffsplit:hover,.dgit-diffpane[data-drag=\"1\"] .dgit-diffsplit{background:var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-diffplain{padding:6px 12px;white-space:pre}",
      // Inline source view opened by F4 inside the bottom pane, with line
      // numbers and the change line highlighted.
      ".dgit-source{padding:6px 0;white-space:normal}",
      ".dgit-source.dgit-diffplain{padding:6px 12px;white-space:pre}",
      ".dgit-srow{display:flex;min-width:max-content;white-space:pre}",
      ".dgit-srow[data-hit=\"true\"]{background:rgba(61,111,217,.18)}",
      ".dgit-snum{flex:none;min-width:48px;padding:0 10px 0 6px;text-align:right;color:var(--dsw-alias-label-tertiary);user-select:none}",
      ".dgit-stxt{white-space:pre;padding-right:16px;color:var(--dsw-alias-label-primary)}",
      ".dgit-dl{display:block;white-space:pre;padding:0 12px}",
      ".dgit-dl[data-k=\"+\"]{background:rgba(89,179,90,.12);color:#8fd48f}",
      ".dgit-dl[data-k=\"-\"]{background:rgba(224,122,95,.14);color:#e07a5f}",
      ".dgit-dl[data-k=\"@\"]{color:#5b9bd5}",
      ".dgit-dl[data-k=\"h\"]{color:var(--dsw-alias-label-tertiary)}",
      ".dgit-menu{position:fixed;z-index:280;min-width:168px;padding:6px;border-radius:10px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1a1a1a);border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.12));box-shadow:0 10px 32px rgba(0,0,0,.16)}",
      ".dgit-menu button{width:100%;text-align:left;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;border-radius:8px;padding:7px 10px;cursor:pointer}",
      ".dgit-menu button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}",
      ".dgit-menuhead{padding:4px 10px 6px;font-size:11px;color:var(--dsw-alias-label-tertiary);border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.08));margin-bottom:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:240px}",
      ".dgit-commit{flex:auto;min-height:0;display:flex;flex-direction:column}",
      ".dgit-chead{flex:none;display:flex;align-items:center;gap:8px;height:32px;padding:0 8px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.06));font-size:12px;font-weight:600}",
      ".dgit-cmain{flex:auto;min-height:0;display:flex;flex-direction:column}",
      ".dgit-ctree{flex:none;width:100%;min-height:96px;max-height:32%;overflow:auto;overflow-x:hidden;padding:4px 0 6px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.06))}",
      ".dgit-cright{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column}",
      ".dgit-cdiff{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column}",
      ".dgit-cdiff .dgit-diff{border-top:0;flex:auto}",
      ".dgit-csec{display:flex;align-items:center;gap:6px;padding:6px 8px 4px;font-size:12px;font-weight:600}",
      ".dgit-csec>input{flex:none;margin:0}",
      ".dgit-ccount{color:var(--dsw-alias-label-tertiary);font-weight:400;flex:none;white-space:nowrap}",
      ".dgit-cgroup+.dgit-cgroup{margin-top:2px}",
      ".dgit-crow{position:relative;display:flex;align-items:center;gap:6px;padding:3px 12px;font-size:12px;border-radius:0;cursor:default}",
      // Untracked rows expose deletion directly: the button overlays the row's
      // trailing edge on hover only, so the directory trail keeps its width
      // while the pointer is elsewhere.
      ".dgit-cops{display:none;position:absolute;right:2px;top:50%;transform:translateY(-50%);align-items:center}",
      ".dgit-crow:hover .dgit-cops{display:inline-flex}",
      ".dgit-cdel,.dgit-cstage{display:inline-flex;appearance:none;border:0;background:transparent;width:20px;height:20px;border-radius:5px;padding:0;color:var(--dsw-alias-label-tertiary);cursor:pointer;align-items:center;justify-content:center}",
      ".dgit-cstage:hover:not([disabled]){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.2))}",
      ".dgit-cdel:hover:not([disabled]){color:#c45;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.2))}",
      ".dgit-cdel[disabled],.dgit-cstage[disabled]{opacity:.55;cursor:default}",
      ".dgit-crow:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.1))}",
      ".dgit-crow>input{flex:none;margin:0}",
      ".dgit-crow[data-on=true],.dgit-crow[data-on=true]:hover{background:rgba(61,111,217,.22)}",
      ".dgit-cbody{flex:1 1 auto;display:flex;align-items:center;gap:8px;min-width:0;cursor:pointer}",
      ".dgit-crow .dgit-bname{flex:1 1 auto;min-width:0}",
      ".dgit-fst[data-s=\"?\"]{color:#e0b040}",
      ".dgit-ficon{flex:none;color:var(--dsw-alias-label-tertiary)}",
      // Directory rows of the commit tree: same metrics as a file row so the
      // checkboxes line up down the tree, but no trailing per-row actions.
      ".dgit-cdirrow{position:relative;display:flex;align-items:center;gap:5px;padding:3px 8px;font-size:12px;border-radius:0;cursor:default;min-width:0}",
      ".dgit-cdirrow:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.1))}",
      ".dgit-cdirrow>input{flex:none;margin:0}",
      // The chevron sits in a narrow slot right against the checkbox: a wide
      // arrow column pushed every name to the right and left files looking
      // detached from their box.
      ".dgit-carrow{flex:none;width:8px;font-size:9px;line-height:1;text-align:center;color:var(--dsw-alias-label-tertiary);cursor:pointer;overflow:hidden}",
      ".dgit-cdname{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);cursor:pointer}",
      ".dgit-cfoot{flex:none;padding:8px 10px 10px;border-top:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.06));display:flex;flex-direction:column;gap:8px}",
      ".dgit-cmsg{width:100%;height:56px;min-height:38px;max-height:260px;resize:vertical;border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.12));border-radius:8px;background:var(--dsw-alias-bg-module-platform,#f4f6f8);color:inherit;font:inherit;font-size:12.5px;line-height:1.5;padding:7px 9px;outline:none}",
      ".dgit-cmsghdr{display:flex;align-items:center;gap:8px;min-height:22px}",
      ".dgit-cmsglabel{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary)}",
      ".dgit-cgenbtn{appearance:none;border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.12));background:transparent;color:var(--dsw-alias-label-secondary);height:22px;padding:0 8px;border-radius:6px;font:inherit;font-size:11.5px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap}",
      ".dgit-cgenbtn:hover:not([disabled]){border-color:var(--dsw-alias-link,#3d6fd9);color:var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-cgenbtn[disabled]{opacity:.55;cursor:default}",
      ".dgit-confirmmsg{padding:0 14px 6px;font-size:12.5px;line-height:1.55;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-word}",
      ".dgit-cstatus{font-size:12px;color:var(--dsw-alias-label-tertiary);min-height:16px}",
      ".dgit-cstatus[data-bad=true]{color:#c45}",
      // Idle commits have no status; collapsing the empty row keeps the box and
      // the actions from being pushed apart by a blank line.
      ".dgit-cfoot>.dgit-cstatus:empty{display:none}",
      ".dgit-cfoot>.dgit-cstatus{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dgit-cactions{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap;row-gap:8px}",
      // The commit footer's three actions share one neutral look — same height,
      // radius, padding and background — so none of them reads as the primary
      // one. The modal keeps its own data-k primary/ghost styling.
      ".dgit-cbtn{appearance:none;border:1px solid transparent;height:30px;padding:0 14px;border-radius:8px;font:inherit;font-size:12.5px;cursor:pointer;flex:none;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:5px;background:var(--dsw-alias-bg-module-platform,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary)}",
      ".dgit-cbtn:not([data-k]):hover:not([disabled]){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.2))}",
      ".dgit-cbtn[data-k=primary]{background:var(--dsw-alias-link,#3d6fd9);color:#fff}",
      ".dgit-cbtn[data-k=primary]:hover:not([disabled]){filter:brightness(1.07)}",
      ".dgit-cbtn[data-k=danger]{background:#c44555;color:#fff}",
      ".dgit-cbtn[data-k=danger]:hover:not([disabled]){filter:brightness(1.07)}",
      ".dgit-cbtn[data-k=ghost]{background:transparent;color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l4,rgba(0,0,0,.12))}",
      ".dgit-cbtn[data-k=ghost]:hover:not([disabled]){border-color:var(--dsw-alias-link,#3d6fd9);color:var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-cbtn[disabled]{opacity:.55;cursor:default}",
      ".dgit-diffhead{flex:none;display:flex;align-items:center;gap:8px;height:32px;padding:0 12px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.06));font-size:12px;color:var(--dsw-alias-label-secondary)}",
      ".dgit-diffhead strong{color:var(--dsw-alias-label-primary);font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dgit-jumpbtn{flex:none;appearance:none;height:20px;padding:0 7px;border-radius:5px;border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.14));background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:10.5px;font-weight:600;line-height:1;cursor:pointer}",
      ".dgit-jumpbtn:hover{border-color:var(--dsw-alias-link,#3d6fd9);color:var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-toast{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);max-width:min(520px,calc(100% - 24px));padding:6px 10px;border-radius:8px;background:var(--dsw-alias-toast-bg,rgba(20,24,30,.92));color:#fff;font-size:12px;line-height:1.45;text-align:left;white-space:normal;overflow-wrap:anywhere;pointer-events:none;z-index:6}",
      ".dgit-toast.dgit-warn{background:#8a5a12}",
      ".dgit-modal{position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.34)}",
      ".dgit-card{width:min(420px,92vw);border-radius:12px;overflow:hidden;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1a1a1a);border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.12));box-shadow:0 18px 48px rgba(0,0,0,.28)}",
      ".dgit-cform{display:flex;flex-direction:column;gap:6px;padding:12px 14px 4px}",
      ".dgit-clabel{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary)}",
      ".dgit-cfrom{font-family:ui-monospace,Menlo,monospace;font-size:12px;padding:5px 8px;border-radius:6px;background:var(--dsw-alias-bg-module-platform,rgba(0,0,0,.04));color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dgit-cinput{width:100%;height:30px;border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.14));border-radius:7px;background:var(--dsw-alias-bg-module-platform,#f4f6f8);color:inherit;font:inherit;font-size:13px;padding:0 9px;outline:none}",
      ".dgit-cinput:focus{border-color:var(--dsw-alias-link,#3d6fd9)}",
      ".dgit-cactions-pad{padding:8px 14px 14px}",
      ".dgit-init{flex:auto;min-height:0;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}",
      ".dgit-initcard{box-sizing:border-box;width:min(420px,100%);display:flex;flex-direction:column;gap:8px;padding:18px;border-radius:12px;border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.12));background:var(--dsw-alias-bg-module-platform,rgba(255,255,255,.03))}",
      ".dgit-inittitle{font-size:13px;font-weight:600}",
      ".dgit-initdesc{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary)}",
      ".dgit-inithint{font-size:11px;color:var(--dsw-alias-label-tertiary)}",
      ".dgit-initcard .dgit-cbtn{align-self:flex-start;margin-top:4px}",
      ".dgit-opbar{flex:none;display:flex;align-items:center;gap:8px;padding:5px 10px;font-size:12px;background:rgba(224,176,64,.14);border-bottom:.5px solid rgba(224,176,64,.3);color:var(--dsw-alias-label-primary)}",
      ".dgit-opbar[data-conflict=\"false\"]{background:rgba(91,155,213,.14);border-bottom-color:rgba(91,155,213,.3)}",
      ".dgit-opdot{flex:none;width:8px;height:8px;border-radius:99px;background:#e0b040}",
      ".dgit-opbar[data-conflict=\"false\"] .dgit-opdot{background:#5b9bd5}",
      ".dgit-optext{display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden}",
      ".dgit-ophint{color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dgit-opbtn{appearance:none;border:1px solid var(--dsw-alias-border-l4,rgba(0,0,0,.14));background:transparent;color:inherit;font:inherit;font-size:12px;height:22px;padding:0 9px;border-radius:6px;cursor:pointer}",
      ".dgit-opbtn:hover:not([disabled]){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}",
      ".dgit-opbtn[data-k=warn]{border-color:rgba(196,68,85,.5);color:#c44555}",
      ".dgit-opbtn[disabled]{opacity:.55;cursor:default}",
      "@container (max-width: 560px){",
      ".dgit-row{grid-template-columns:minmax(0,1fr) 76px}",
      ".dgit-author{display:none}",
      ".dgit-date{padding:0 6px;font-size:11px}",
      ".dgit-dpath{display:none}",
      ".dgit-dfileshead{padding:0 6px;gap:4px}",
      ".dgit-dmeta{padding:6px 8px;font-size:11px}",
      ".dgit-frow{padding:3px 6px;gap:5px;font-size:11.5px}",
      ".dgit-ddirrow{padding:3px 6px;font-size:11.5px}",
      ".dgit-crow,.dgit-cdirrow{padding-left:4px;padding-right:4px}",
      ".dgit-ctree{padding:4px 0 6px}",
      ".dgit-cfoot{padding:6px 8px 8px;gap:6px}",
      ".dgit-diffhead{padding:0 8px;gap:6px;font-size:11px}",
      ".dgit-sec{padding:0 6px}",
      ".dgit-sec[data-depth=\"1\"]{padding-left:12px}",
      ".dgit-sec[data-depth=\"2\"]{padding-left:8px}",
      ".dgit-brow{padding-left:14px}",
      ".dgit-brow[data-depth=\"1\"]{padding-left:18px}",
      ".dgit-brow[data-depth=\"2\"]{padding-left:24px}",
      ".dgit-brow[data-depth=\"3\"]{padding-left:30px}",
      ".dgit-rrow{padding:4px 6px}",
      ".dgit-rrow[data-depth=\"1\"]{padding-left:10px}",
      "}",
      "@container (max-width: 420px){",
      ".dgit-tools{padding:5px 6px}",
      ".dgit-search{flex-basis:100%}",
      ".dgit-sel{flex:1 1 72px;max-width:none}",
      ".dgit-commitbtn{padding:0 6px}",
      ".dgit-commitbtn .dgit-clabel{display:none}",
      ".dgit-row{grid-template-columns:minmax(0,1fr)}",
      ".dgit-date{display:none}",
      ".dgit-cactions{gap:6px}",
      ".dgit-cbtn{padding:0 10px}",
      ".dgit-brow{padding-left:12px}",
      ".dgit-brow[data-depth=\"1\"]{padding-left:14px}",
      ".dgit-brow[data-depth=\"2\"]{padding-left:18px}",
      ".dgit-brow[data-depth=\"3\"]{padding-left:22px}",
      "}"
    ].join("\n");

    const detectMac = () => {
      try {
        if (window.navigator.userAgentData !== undefined && window.navigator.userAgentData.platform === "macOS") return true;
      } catch {}
      try { return /Macintosh|Mac OS X/i.test(window.navigator.userAgent); } catch {}
      return false;
    };
    const IS_MAC = detectMac();

    // ---------------------------------------------------------------------
    // Fixed chord table for this standalone plugin.
    // ---------------------------------------------------------------------
    const GIT_CHORDS = {
      "git.toggle": { ctrl: !IS_MAC, alt: false, shift: false, meta: IS_MAC, code: "Digit9" },
      "git.pull": { ctrl: !IS_MAC, alt: false, shift: false, meta: IS_MAC, code: "KeyT" },
      "git.pullAll": { ctrl: !IS_MAC, alt: false, shift: true, meta: IS_MAC, code: "KeyT" },
      "git.push": { ctrl: !IS_MAC, alt: false, shift: false, meta: IS_MAC, code: "KeyK" },
      "git.pushAll": { ctrl: !IS_MAC, alt: false, shift: true, meta: IS_MAC, code: "KeyK" },
      "git.jumpToSource": { ctrl: false, alt: false, shift: false, meta: false, code: "F4" },
      // ⌘[ / Ctrl+[ backs out of the commit window, the same key IDEA uses to
      // step back inside a tool window. It is also what a browser exposes of
      // ⌘/Ctrl+Alt+[ ("move tab left"), so the commit window accepts that
      // longer spelling too (see closeCommitHeld).
      "git.closeCommit": { ctrl: !IS_MAC, alt: false, shift: false, meta: IS_MAC, code: "BracketLeft" }
    };

    const matchChordSpec = (spec, event) => {
      if (spec === null || spec === undefined) return false;
      if (!!spec.ctrl !== !!event.ctrlKey) return false;
      if (!!spec.alt !== !!event.altKey) return false;
      if (!!spec.shift !== !!event.shiftKey) return false;
      if (!!spec.meta !== !!event.metaKey) return false;
      return spec.code === event.code;
    };

    // This standalone package keeps its own fixed chords.
    const gitChordHeld = (id, event) => matchChordSpec(GIT_CHORDS[id], event);

    /**
     * Whether this key press asks for the commit window to close.
     *
     * While the binding is still the default ⌘[ / Ctrl+[, the longer
     * ⌘/Ctrl+Alt+[ spelling is accepted as well: on macOS the browser claims
     * ⌘[ (history back) and only forwards the Alt form, and an Alt-bearing
     * ⌘[ arrives as Meta+Alt+BracketLeft on some layouts.
     */
    const closeCommitHeld = (event) => {
      if (gitChordHeld("git.closeCommit", event)) return true;
      if (!IS_MAC || event.shiftKey || !event.altKey) return false;
      if (event.code !== "BracketLeft" || !event.metaKey || event.ctrlKey) return false;
      const current = GIT_CHORDS["git.closeCommit"];
      return current !== null && current !== undefined && current.code === "BracketLeft" && !!current.meta && !current.ctrl && !current.shift;
    };

    // A short keycap label for the jump chord, so the diff toolbar button and
    // the commit window show the fixed chords.
    const gitChordLabel = (id) => {
      const spec = GIT_CHORDS[id];
      if (spec === null || spec === undefined) return "";
      const parts = [];
      if (IS_MAC) {
        if (spec.ctrl) parts.push("⌃");
        if (spec.alt) parts.push("⌥");
        if (spec.shift) parts.push("⇧");
        if (spec.meta) parts.push("⌘");
      } else {
        if (spec.ctrl) parts.push("Ctrl");
        if (spec.alt) parts.push("Alt");
        if (spec.shift) parts.push("⇧");
        if (spec.meta) parts.push("Win");
      }
      if (spec.code) parts.push(chordKeyName(spec.code));
      return parts.join(IS_MAC ? "" : "+");
    };
    /**
     * How a key is spelled inside a chord, punctuation included: a chord label
     * of "⌘BracketLeft" reads as a bug, "⌘[" as IDEA.
     */
    const chordKeyName = (code) => {
      if (typeof code !== "string" || code === "") return "";
      if (code === "BracketLeft") return "[";
      if (code === "BracketRight") return "]";
      if (code === "Comma") return ",";
      if (code === "Period") return ".";
      if (code === "Slash") return "/";
      if (code === "Semicolon") return ";";
      if (code === "Quote") return "'";
      if (code === "Backslash") return "\\";
      if (code === "Minus") return "-";
      if (code === "Equal") return "=";
      if (code === "Backquote") return "`";
      if (code === "Escape") return "Esc";
      if (code.indexOf("Key") === 0 && code.length === 4) return code.slice(3);
      if (code.indexOf("Digit") === 0) return code.slice(5);
      return code;
    };
    const withChord = (label, id) => {
      const key = gitChordLabel(id);
      return key === "" ? label : label + " (" + key + ")";
    };

    const isNineEvent = (event) => event.code === "Digit9" || event.code === "Numpad9" || event.key === "9";

    // ⌘9 / Ctrl+9 is the browser's own "switch to last tab" shortcut, so the
    // page often never sees that exact chord. While the binding is still the
    // default Digit9 chord, also accept the other modifier (⌃9 on Mac) so the
    // panel can open.
    const toggleHeld = (event) => {
      if (gitChordHeld("git.toggle", event)) return true;
      if (event.altKey || event.shiftKey) return false;
      if (event.metaKey === event.ctrlKey) return false;
      if (!isNineEvent(event)) return false;
      const spec = GIT_CHORDS["git.toggle"];
      if (spec === null || spec === undefined) return false;
      if (spec.code !== "Digit9" && spec.code !== "Numpad9") return false;
      if (spec.alt || spec.shift) return false;
      return !!spec.ctrl !== !!spec.meta;
    };

    const makeBus = (initial) => {
      let value = initial;
      const listeners = new Set();
      return {
        getSnapshot: () => value,
        set: (next) => {
          value = next;
          for (const fn of listeners) {
            try { fn(); } catch {}
          }
        },
        subscribe: (fn) => {
          listeners.add(fn);
          return () => { listeners.delete(fn); };
        }
      };
    };

    const originOf = () => {
      try {
        const o = window.location.origin;
        return o !== undefined && o !== "null" ? o : "http://dsh.internal";
      } catch {
        return "http://dsh.internal";
      }
    };

    const postJson = async (path, body, signal) => {
      const response = await fetch(new URL(path, originOf()), {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
        ...(signal ? { signal } : {})
      });
      let data = null;
      try { data = await response.json(); } catch {}
      if (!response.ok) {
        const err = (data && data.error) ? String(data.error) : ("HTTP " + response.status);
        throw new Error(err);
      }
      return data;
    };

    const encodeSegment = (segment) => encodeURIComponent(segment).replace(/%3A/gi, ":");
    const encodePath = (path) => path.split("/").map(encodeSegment).join("/");
    const isAbsWorkspacePath = (p) => p.startsWith("/") || /^[A-Za-z]:[/\\]/.test(p) || p.startsWith("\\\\");
    const fileAddressFor = (sessionId, cwd, path, hostId) => {
      const normalized = String(path || "").replace(/\\/g, "/");
      const root = cwd === undefined || cwd === null || cwd === "" ? "" : String(cwd).replace(/\\/g, "/").replace(/\/+$/, "");
      let target = normalized;
      if (!isAbsWorkspacePath(normalized)) {
        const clean = normalized.replace(/^(?:\.\/)+/, "");
        target = root !== "" ? (clean !== "" ? root + "/" + clean : root) : clean;
      }
      target = target.replace(/^(?:\.\/)+/, "");
      const query = typeof hostId === "string" && hostId !== "" ? "?host=" + encodeURIComponent(hostId) : "";
      return FILE_PREFIX + "session/" + encodeSegment(sessionId) + "/" + encodePath(target) + query;
    };
    const readNum = (key, fallback) => {
      try {
        const raw = window.localStorage.getItem(key);
        const n = Number(raw);
        if (Number.isFinite(n) && n > 0) return n;
      } catch {}
      return fallback;
    };
    const readFlag = (key, fallback) => {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw === "1") return true;
        if (raw === "0") return false;
      } catch {}
      return fallback;
    };
    const writeLS = (key, value) => {
      try { window.localStorage.setItem(key, String(value)); } catch {}
    };

    const parseDecorations = (refs) => {
      if (!refs) return [];
      const out = [];
      const parts = String(refs).split(", ");
      for (let i = 0; i < parts.length; i++) {
        let name = parts[i].trim();
        if (name === "") continue;
        let pointed = false;
        if (name.indexOf("HEAD -> ") === 0) {
          pointed = true;
          name = name.slice(8);
        }
        if (name === "HEAD") out.push({ kind: "head", name: "HEAD", pointed: true });
        else if (name.indexOf("tag: ") === 0) out.push({ kind: "tag", name: name.slice(5), pointed });
        else if (name.indexOf("/") >= 0) out.push({ kind: "remote", name, pointed });
        else out.push({ kind: "local", name, pointed });
      }
      return out;
    };

    const compactPills = (decos) => {
      if (decos.length === 0) return [];
      const locals = {};
      const rest = [];
      for (let i = 0; i < decos.length; i++) {
        const d = decos[i];
        if (d.kind === "local") locals[d.name] = d;
        else rest.push(d);
      }
      const pills = [];
      const used = {};
      for (let i = 0; i < rest.length; i++) {
        const d = rest[i];
        if (d.kind === "remote") {
          const short = d.name.indexOf("/") >= 0 ? d.name.slice(d.name.lastIndexOf("/") + 1) : d.name;
          if (locals[short]) {
            pills.push({ kind: "local", name: "origin & " + short, pointed: d.pointed || locals[short].pointed });
            used[short] = 1;
            continue;
          }
        }
        pills.push(d);
      }
      for (const name of Object.keys(locals)) {
        if (!used[name]) pills.push(locals[name]);
      }
      return pills.slice(0, 3);
    };

    const formatWhen = (at, todayLabel) => {
      if (!at) return "";
      const d = new Date(at * 1000);
      if (Number.isNaN(d.getTime())) return "";
      const now = new Date();
      const pad = (n) => (n < 10 ? "0" + n : String(n));
      const hm = pad(d.getHours()) + ":" + pad(d.getMinutes());
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
        return todayLabel + " " + hm;
      }
      return d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate() + " " + hm;
    };

    /**
     * The visible rows of the left tree, as flat records, in draw order.
     *
     * A collapsed group or repository contributes its own row but not its
     * children, exactly like the render below. Kept beside the render so the
     * two always agree about which index is which row.
     */
    const flattenBranchRows = (repoTree, currentPath, singleRepo) => {
      const out = [];
      const localDepth = singleRepo === true ? 1 : 2;
      const remoteDepth = singleRepo === true ? 2 : 3;
      const walk = (node) => {
        if (node.kind !== "group") return;
        out.push({ id: "sec-" + node.id, props: { label: (node.open ? "▾ " : "▸ ") + node.id, open: node.open } });
        if (!node.open) return;
        const repos = node.children || [];
        for (let r = 0; r < repos.length; r++) {
          const repo = repos[r];
          if (singleRepo !== true) {
            out.push({ id: node.id + ":" + repo.path + ":repo", props: { name: repo.name, path: repo.path, current: repo.current, selected: repo.current, open: repo.open, pathTitle: repo.path } });
          }
          if (!repo.open) continue;
          if (node.id === "remote") {
            const remotes = repo.children || [];
            for (let g = 0; g < remotes.length; g++) {
              const remote = remotes[g];
              out.push({ id: node.id + ":" + repo.path + ":remote:" + remote.name, props: { label: remote.name } });
              const list = remote.children || [];
              for (let b = 0; b < list.length; b++) {
                const br = list[b];
                out.push({ id: node.id + ":" + repo.path + ":b:" + br.ref, props: { name: br.name, current: br.current, selected: br.selected, depth: remoteDepth, repoPath: repo.path, ref: br.ref, kind: "remote" } });
              }
            }
          } else {
            const list = repo.children || [];
            for (let b = 0; b < list.length; b++) {
              const br = list[b];
              out.push({ id: node.id + ":" + repo.path + ":b:" + br.ref, props: { name: br.name, current: br.current, selected: br.selected, depth: localDepth, repoPath: repo.path, ref: br.ref, kind: "local" } });
            }
          }
        }
      };
      const list = Array.isArray(repoTree) ? repoTree : [];
      for (let i = 0; i < list.length; i++) walk(list[i]);
      return out;
    };

    /** The part of a row's props its element actually draws. */
    const rowKey = (row) => {
      const p = row.props || {};
      return [
        p.name, p.current, p.selected, p.depth, p.title, p.path, p.label, p.open, p.pathTitle, p.kind, p.repoPath, p.ref
      ].join("\u0000");
    };

    /**
     * Rows for the left column in draw order — each group and its
     * repositories — built from the model `buildRepoBranchTree` returns.
     */
    const buildBranchRows = (RepositoryRow, BranchRow, handlers, repoList, repoTree, currentPath, shown, counts) => {
      const h = handlers || {};
      const t = h.t;
      const singleRepo = Array.isArray(repoList) && repoList.length === 1;
      const branchRows = [];
      // Upstream counts exist for one repository only (`shown`); every other
      // repository's rows draw none. `counts` is keyed by branch name.
      const branchCounts = (ref) => {
        if (shown === "" || !counts) return null;
        return Object.prototype.hasOwnProperty.call(counts, ref) ? counts[ref] : null;
      };
      const branchRow = (repoPath, ref, props) => React.createElement(BranchRow, {
        key: props.key,
        name: props.name,
        current: props.current === true,
        selected: props.selected === true,
        shown,
        counts: branchCounts(ref),
        depth: props.depth,
        title: props.title,
        onSelect: () => h.selectRepoRef(repoPath, ref),
        onCheckout: () => h.checkout(ref, repoPath),
        onMenu: (event) => h.openBranchMenu(event, ref, props.current === true, props.kind, repoPath)
      });
      for (let i = 0; i < repoTree.length; i++) {
        const node = repoTree[i];
        if (node.kind !== "group") continue;
        branchRows.push(React.createElement("div", {
          key: "sec-" + node.id,
          className: "dgit-sec",
          onClick: () => h.toggleGroup(node.id)
        }, (node.open ? "▾ " : "▸ ") + t(node.id)));
        if (!node.open) continue;
        const reposInGroup = node.children || [];
        for (let r = 0; r < reposInGroup.length; r++) {
          const repo = reposInGroup[r];
          const kids = [];
          if (node.id === "remote") {
            const remotes = repo.children || [];
            for (let g = 0; g < remotes.length; g++) {
              const remote = remotes[g];
              kids.push(React.createElement("div", { key: repo.path + ":" + remote.name, className: "dgit-sec", "data-depth": "2" }, remote.name));
              const list = remote.children || [];
              for (let b = 0; b < list.length; b++) {
                const br = list[b];
                kids.push(branchRow(repo.path, br.ref, { key: repo.path + ":" + br.ref, name: br.name, current: br.current, selected: br.selected, depth: singleRepo ? 2 : 3, kind: "remote" }));
              }
            }
          } else {
            const list = repo.children || [];
            for (let b = 0; b < list.length; b++) {
              const br = list[b];
              kids.push(branchRow(repo.path, br.ref, { key: repo.path + ":" + br.ref, name: br.name, current: br.current, selected: br.selected, depth: singleRepo ? 1 : 2, kind: "local" }));
            }
          }
          const showKids = repo.open === true;
          if (singleRepo) {
            // A single repository needs no wrapper row: the group header
            // already names the context, so its branches sit one level higher.
            if (showKids) for (let k = 0; k < kids.length; k++) branchRows.push(kids[k]);
            continue;
          }
          branchRows.push(React.createElement(RepositoryRow, {
            key: node.id + ":" + repo.path,
            name: repo.name,
            path: repo.path,
            open: repo.open,
            group: node.id,
            selected: false,
            onSelect: () => h.selectRepo(repo.path),
            onToggle: () => h.toggleRepo(repo.path, node.id),
            onHeadMenu: (event) => h.openBranchMenu(event, repo.head || "HEAD", true, "local", repo.path, true)
          }, showKids ? kids : null));
        }
      }
      return branchRows;
    };
    function apply(ctx) {
      const localeService = () => { try { return ctx.get("locale"); } catch { return undefined; } };
      const sessionsService = () => { try { return ctx.get("sessions"); } catch { return undefined; } };
      const uiSessionService = () => { try { return ctx.get("uiSession"); } catch { return undefined; } };
      const sidebarRightService = () => { try { return ctx.get("sidebarRight"); } catch { return undefined; } };

      const langOf = () => {
        const loc = localeService();
        try {
          const snap = loc === undefined ? undefined : loc.getSnapshot === undefined ? undefined : loc.getSnapshot();
          const id = snap === undefined ? undefined : snap.id ?? snap.locale ?? snap.language;
          if (id === "zh" || (typeof id === "string" && id.indexOf("zh") === 0)) return "zh";
          if (id === "en" || (typeof id === "string" && id.indexOf("en") === 0)) return "en";
        } catch {}
        try {
          const nav = window.navigator.language || "";
          if (nav.indexOf("zh") === 0) return "zh";
        } catch {}
        return "zh";
      };

      const langBus = makeBus(langOf());
      /**
       * Live widths while a splitter is being dragged, or `null` when idle.
       *
       * A drag paints the width straight to the DOM instead of going through
       * `uiBus`, because every `uiBus.set` re-renders the whole dock — the
       * commit table included. That leaves the inline style owned by the DOM
       * rather than by React, so an unrelated re-render landing mid-drag (a
       * status tick, a toast) would repaint the stale committed width and make
       * the splitter snap back. While one of these is set, the matching render
       * site prefers it, which turns a mid-drag repaint into a no-op.
       *
       * These have to sit at the apply scope rather than in a ref inside `Dock`,
       * because the two render sites live in different components
       * (`WorkingChanges` for the tree width, `Dock` for the branch width).
       */
      const dragW = { branch: null, detail: null, diff: null };
      const savedDetailW = readNum(DETAIL_W_KEY, 0);
      const savedDiffH = readNum(DIFF_H_KEY, 0);
      const uiBus = makeBus({
        visible: false,
        branchW: readNum(BRANCH_W_KEY, DEFAULT_BRANCH_W),
        detailW: savedDetailW > 0 ? Math.min(DETAIL_MAX_W, Math.max(DETAIL_MIN_W, savedDetailW)) : 0,
        diffH: savedDiffH > 0 ? Math.max(DIFF_MIN_H, savedDiffH) : 0,
        commitGrouped: readFlag(COMMIT_GROUP_KEY, false),
        detailGrouped: readFlag(DETAIL_GROUP_KEY, false),
        toast: "",
        warn: false
      });
      /**
       * Whether the Git panel is showing as the editor's bottom dock.
       *
       * It used to be a workspace mode that took the whole column. The column
       * is the editor's now, and the panel shares it, so its state lives here
       * and reaches the editor's CSS through `data-dsh-git-dock`.
       */
      const dockBus = makeBus({ open: false });
      const commitBus = makeBus({
        open: false,
        // Which session and workspace this dialog was opened for. `load` uses
        // them to tell "the dock just resolved a repo" from "the user left
        // this workspace", and only the second one dismisses the dialog.
        sessionId: "",
        workspace: "",
        files: [],
        selected: {},
        openDirs: {},
        message: "",
        busy: false,
        generating: false,
        status: "",
        bad: false,
        menu: null
      });
      const commitOpenBus = makeBus(false);
      // The narrow `commitOpenBus` keeps the Dock from re-rendering on every
      // message keystroke / streaming delta: only the commit pane's own
      // subscribers see those.
      commitBus.subscribe(() => {
        const openNow = commitBus.getSnapshot().open === true;
        if (commitOpenBus.getSnapshot() !== openNow) commitOpenBus.set(openNow);
      });
      const dataBus = makeBus({
        sessionId: "",
        cwd: "",
        workspace: "",
        repos: [],
        reposKnown: false,
        repoTrees: {},
        // Upstream counts per repository, keyed by path then branch name. A
        // poll paints only the repository whose counts it just read, so the
        // left tree repaints just that repository's rows.
        repoCounts: {},
        // Data version for the left branch tree, and the repository whose
        // rows carry counts (see `withTreeChannels`).
        treeVersion: 0,
        treeShown: "",
        repoPath: "",
        repoPinned: false,
        root: "",
        loading: false,
        error: "",
        repo: false,
        head: "",
        hash: "",
        short: "",
        dirty: false,
        files: [],
        local: [],
        remote: [],
        tags: [],
        commits: [],
        unborn: false,
        operation: { kind: "", conflicted: false },
        conflicted: false,
        selectedRef: "",
        logRepoPath: "",
        selectedHash: "",
        selectedCommitRepo: "",
        query: "",
        author: "",
        since: "",
        branchQuery: "",
        detail: null,
        detailOpenDirs: {},
        historyFile: "",
        diffPath: "",
        diffText: "",
        diffLoading: false,
        sourceView: null,
        checkingOut: false,
        pulling: false,
        pushing: false,
        menu: null,
        newBranch: null,
        rename: null,
        opBusy: false,
        initializing: false,
        leftOpen: { local: true, remote: false, tags: false }
      });

      const t = (key, vars) => {
        const pack = I18N[langBus.getSnapshot()] || I18N.zh;
        let s = pack[key] ?? I18N.en[key] ?? key;
        if (vars !== undefined) {
          for (const k of Object.keys(vars)) s = s.split("{" + k + "}").join(String(vars[k]));
        }
        return s;
      };

      const loc = localeService();
      if (loc !== undefined && typeof loc.subscribe === "function") {
        ctx.effect(() => loc.subscribe(() => { langBus.set(langOf()); }));
      }

      const styleTag = document.createElement("style");
      styleTag.dataset.plugin = PLUGIN;
      styleTag.textContent = STYLE;
      document.head.appendChild(styleTag);
      ctx.effect(() => () => { if (styleTag.isConnected) styleTag.remove(); });

      /**
       * The selected Session id straight from the host's public contract.
       *
       * `uiSession.adapter.current` is a typed `HostObservable<StandardSourceBinding>`
       * whose `key` is the session on the main stage — the same source
       * ui-sidebar-right consumes. It is the declared API and the one source
       * present in every Session Controller generation this plugin runs against,
       * which is why it is read first: the list store's own selection field was
       * removed in 0.1.6-alpha.2 and answered `undefined` ever after, so the panel
       * reported "没有打开的会话" while a session sat wide open.
       *
       * @returns the selected id, or `undefined` when no host/api answers.
       */
      const uiSessionId = () => {
        try {
          const ui = uiSessionService();
          const source = ui === undefined || ui.adapter === undefined ? undefined : ui.adapter.current;
          if (source === undefined || typeof source.getSnapshot !== "function") return undefined;
          const key = source.getSnapshot()?.key;
          return key === undefined || key === null || key === "" ? undefined : key;
        } catch {
          return undefined;
        }
      };

      /**
       * Fallback over a raw list snapshot, used only when the `uiSession` service
       * cannot answer (it is read through an optional lookup, so a composition
       * that omits that UI package leaves it undefined). The selection then
       * survives solely as the `mainView` reference on the row.
       */
      const mainSessionId = (snap) => {
        const rows = Object.values(snap.byId || {});
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          if (row !== undefined && row !== null && (row.retainedBy && row.retainedBy.mainView ? row.retainedBy.mainView : 0) > 0) return row.id;
        }
        return undefined;
      };

      const sessionHostOf = (sessions, sessionId) => {
        if (!sessions || typeof sessions.get !== "function" || typeof sessionId !== "string" || sessionId === "") return undefined;
        try {
          const live = sessions.get(sessionId);
          const face = live && live.projections && typeof live.projections.faceOf === "function"
            ? live.projections.faceOf("workingDirectoryHost")
            : undefined;
          const host = face && typeof face.getSnapshot === "function" ? face.getSnapshot() : undefined;
          if (host && typeof host === "object" && typeof host.id === "string" && host.id !== "") {
            return { id: host.id, cwd: typeof host.cwd === "string" ? host.cwd : undefined };
          }
        } catch {}
        return undefined;
      };
      const workspaceDirsFor = (session, fallbackWorkspace) => {
        const dirs = [];
        const seen = new Set();
        const add = (p) => {
          if (typeof p !== "string" || p === "") return;
          const key = p.replace(/\\/g, "/").replace(/\/+$/, "");
          if (key === "" || seen.has(key)) return;
          seen.add(key);
          dirs.push(p);
        };
        add(fallbackWorkspace || (session && session.cwd));
        try {
          const workspaces = ctx.get("workspaces");
          const wsSnap = workspaces && workspaces.list && typeof workspaces.list.getSnapshot === "function"
            ? workspaces.list.getSnapshot()
            : undefined;
          const envSource = workspaces && workspaces.environments;
          const envs = envSource && typeof envSource.getSnapshot === "function" ? envSource.getSnapshot() : undefined;
          const items = wsSnap && Array.isArray(wsSnap.items) ? wsSnap.items : [];
          if (session && Array.isArray(envs) && items.length > 0) {
            const owner = items.find((item) => item && Array.isArray(item.sessionIds) && item.sessionIds.indexOf(session.id) !== -1);
            if (owner && typeof owner.defaultEnvironmentId === "string" && owner.defaultEnvironmentId !== "") {
              const env = envs.find((e) => e && e.environmentId === owner.defaultEnvironmentId);
              if (env && Array.isArray(env.resources)) {
                for (const res of env.resources) {
                  if (res && res.kind === "dir" && typeof res.path === "string") add(res.path);
                }
              }
            }
          }
        } catch {}
        return dirs;
      };
      const currentSession = () => {
        const sessions = sessionsService();
        const snap = sessions === undefined || sessions.list === undefined ? undefined : sessions.list.getSnapshot();
        const id = uiSessionId() ?? (snap === undefined || snap === null ? undefined : mainSessionId(snap));
        if (id === undefined || id === null) return null;
        // The row is still the authority for the working directory; a session the
        // list has not catalogued yet simply has no workspace to show.
        const entry = snap === undefined || snap === null || snap.byId === undefined ? undefined : snap.byId[id];
        const cwd = entry !== undefined && typeof entry.cwd === "string" ? entry.cwd : "";
        const host = sessionHostOf(sessions, id);
        return { id, cwd, hostId: host ? host.id : undefined };
      };

      let toastTimer = 0;
      const showToast = (text, warn, ms) => {
        const ui = uiBus.getSnapshot();
        uiBus.set({ ...ui, toast: text, warn: warn === true });
        if (toastTimer) window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => {
          uiBus.set({ ...uiBus.getSnapshot(), toast: "" });
        }, typeof ms === "number" ? ms : (warn === true ? 8000 : 1600));
      };

      /**
       * Close the commit window, if it is open.
       *
       * `commitBus.open` is the single source of truth for the dialog, and the
       * dialog only exists while the dock is mounted in the files workspace.
       * Every path that takes the dock down must therefore clear the flag too:
       * leaving it set leaves the state claiming a dialog that is not on screen,
       * which then reappears when the dock is rebuilt (and makes the jump chord
       * skip its own handling, because that path treats an open dialog as "the
       * dialog's inputs own this key").
       */
      let genSeq = 0;
      let genController = null;
      let commitOpenSeq = 0;
      const confirmBus = makeBus(null);
      // One in-app confirm modal replaces window.confirm: same card as the
      // name dialog, keyboard dismissible, and styled with the theme tokens.
      const askConfirm = (options) => new Promise((resolve) => {
        const opts = options || {};
        confirmBus.set({
          title: opts.title || "",
          message: opts.message || "",
          confirmLabel: opts.confirmLabel || "",
          danger: opts.danger === true,
          resolve
        });
      });
      const settleConfirm = (ok) => {
        const req = confirmBus.getSnapshot();
        if (!req) return;
        confirmBus.set(null);
        try { req.resolve(ok === true); } catch {}
      };
      const closeCommit = () => {
        commitOpenSeq += 1;
        genSeq += 1;
        if (genController !== null) {
          try { genController.abort(); } catch {}
          genController = null;
        }
        if (commitBus.getSnapshot().open !== true) return;
        commitBus.set({ ...commitBus.getSnapshot(), open: false, generating: false });
      };

      let loadSeq = 0;
      /** Shallow equality for the small objects copied into every write. */
      const sameFields = (a, b) => {
        if (a === b) return true;
        if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
        const ka = Object.keys(a);
        const kb = Object.keys(b);
        if (ka.length !== kb.length) return false;
        for (let i = 0; i < ka.length; i++) {
          const k = ka[i];
          if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
          if (a[k] !== b[k]) return false;
        }
        return true;
      };
      /**
       * Left-pane data version: bump on every write that can change what the
       * branch tree draws (repository/ref/tag identity or order), so that
       * re-render is the only one that rebuilds the tree.
       *
       * Selection-only changes — which branch or repository the log filters
       * on, which repository's counts are shown, which group is expanded —
       * are handled without it: they repaint only the rows that actually
       * changed (see the portal effect in Dock).
       */
      const withTreeChannels = (next) => {
        const prev = dataBus.getSnapshot();
        // An explicit bump from the caller (a repo tree that changed) is kept.
        if (next.treeVersion !== prev.treeVersion) return next;
        const version = nextTreeVersion(prev, next);
        return version !== (prev.treeVersion || 0) ? { ...next, treeVersion: version } : next;
      };

      /**
       * Write to `dataBus`, keeping the previous value of every object field
       * whose content did not change.
       *
       * `load` and `refreshStatus` build fresh objects on each read, and the
       * dock re-renders on every write. An unchanged object keeps its old
       * reference so the render reads exactly the data it already shows.
       */
      const setData = (patch) => {
        const prev = dataBus.getSnapshot();
        const next = { ...prev, ...patch };
        for (const key of Object.keys(patch)) {
          const a = patch[key];
          const b = prev[key];
          if (a !== null && a !== undefined && typeof a === "object" && !Array.isArray(a) && sameFields(a, b)) next[key] = b;
        }
        dataBus.set(withTreeChannels(next));
      };

      /**
       * Compare the file list `git status --porcelain=v2` produces.
       *
       * The order is stable for a given index, so a positional compare is enough
       * and avoids building a key or sorting on every tick.
       */
      const sameFileList = (a, b) => {
        const left = Array.isArray(a) ? a : [];
        if (left.length !== b.length) return false;
        for (let i = 0; i < left.length; i += 1) {
          const x = left[i];
          const y = b[i];
          if (x === undefined || y === undefined) return false;
          if (x.path !== y.path || x.xy !== y.xy || x.orig !== y.orig) return false;
        }
        return true;
      };

      /** Compare a branch/tag list by the fields the panel renders. */
      const sameRefList = (a, b) => {
        const left = Array.isArray(a) ? a : [];
        if (left.length !== b.length) return false;
        for (let i = 0; i < left.length; i += 1) {
          const x = left[i];
          const y = b[i];
          if (x === undefined || y === undefined) return false;
          if (x.name !== y.name || x.hash !== y.hash || x.current !== y.current || x.upstream !== y.upstream) return false;
        }
        return true;
      };

      const emptyRepoPatch = () => ({
        repo: false,
        head: "",
        root: "",
        hash: "",
        short: "",
        dirty: false,
        files: [],
        local: [],
        remote: [],
        tags: [],
        commits: [],
        unborn: false,
        operation: { kind: "", conflicted: false },
        conflicted: false,
        selectedHash: "",
        selectedCommitRepo: "",
        detail: null,
        detailOpenDirs: {},
        historyFile: "",
        diffPath: "",
        diffText: "",
        diffLoading: false,
        sourceView: null,
        menu: null,
        newBranch: null,
        rename: null
      });

      const load = async (opts) => {
        if (!uiBus.getSnapshot().visible) return;
        const options = opts === undefined ? {} : opts;
        const session = currentSession();
        if (session === null) {
          setData({ sessionId: "", cwd: "", loading: false, error: "noSession", ...emptyRepoPatch() });
          return;
        }
        if (session.cwd === "") {
          setData({ sessionId: session.id, cwd: "", loading: false, error: "noWorkspace", ...emptyRepoPatch() });
          return;
        }
        const seq = ++loadSeq;
        const initialSnap = dataBus.getSnapshot();
        const initialWorkspaceChanged = initialSnap.sessionId !== session.id || initialSnap.workspace !== session.cwd;
        let repos = !initialWorkspaceChanged && initialSnap.reposKnown === true && options.rescan !== true ? initialSnap.repos : null;
        if (repos === null || initialWorkspaceChanged) {
          repos = await discoverRepos(session.cwd);
          if (seq !== loadSeq) return;
        }
        const snap = dataBus.getSnapshot();
        const workspaceChanged = snap.sessionId !== session.id || snap.workspace !== session.cwd;
        const chosen = chooseRepo(session.cwd, repos, options.repoPath);
        const gitPath = chosen.legacy ? session.cwd : chosen.path;
        // Which repository's tracking counts the left tree marks. Without this
        // the tree would either rebuild or not rebuild for a reason its rows
        // cannot see: a row only carries `data-shown` for its own path.
        const treeShown = chosen.legacy !== true && !chosen.missing && chosen.path ? chosen.path : "";
        // Seed the ahead/behind counts the branch rows show. A cached set stays
        // until HEAD moves, which `refreshStatus` then notices.
        const seedCounts = (hash_value, root) => {
          if (!treeShown || !hash_value) return;
          const counts = (dataBus.getSnapshot().repoCounts || {})[treeShown];
          if (!counts || counts.hash !== hash_value) loadRepoCounts(treeShown, hash_value, root);
        };
        const switched = workspaceChanged || snap.repoPath !== chosen.path;
        const query = switched && options.query === undefined ? "" : (options.query !== undefined ? options.query : snap.query);
        const author = switched && options.author === undefined ? "" : (options.author !== undefined ? options.author : snap.author);
        const since = switched && options.since === undefined ? "" : (options.since !== undefined ? options.since : snap.since);
        const selectedRef = switched && options.selectedRef === undefined ? "" : (options.selectedRef !== undefined ? options.selectedRef : snap.selectedRef);
        const logRepoPath = workspaceChanged && options.logRepoPath === undefined
          ? ""
          : (options.logRepoPath !== undefined ? options.logRepoPath : (typeof snap.logRepoPath === "string" ? snap.logRepoPath : ""));
        const quiet = options.quiet === true && !switched && Array.isArray(snap.commits) && snap.commits.length > 0;
        // A switched session or workspace invalidates the commit window: its
        // file list, its diffs and its `cwd` belong to the workspace that just
        // went away. An explicit repo pick does too — the branch tree asked
        // for a different root.
        //
        // Opening the dock does not dismiss the working editor: it is inline
        // in the detail column now, and the reload that paints the repo must
        // keep it selected for the same session and workspace.
        const commitSnap = commitBus.getSnapshot();
        if (commitSnap.open === true && switched) {
          const keepWorking = commitSnap.sessionId === String(session.id ?? "")
            && commitSnap.workspace === session.cwd
            && normPath(commitSnap.cwd) === normPath(gitPath);
          if (!keepWorking) closeCommit();
        }
        setData({
          sessionId: session.id,
          workspace: session.cwd,
          treeShown,
          // Counts are cached per repository: a poll paints one, never the one
          // the reader is looking at, as long as both are hash-safe.
          repoCounts: workspaceChanged ? {} : (snap.repoCounts || {}),
          cwd: gitPath || session.cwd,
          repoPath: chosen.path,
          repoPinned: chosen.pinned === true,
          repos: chosen.repos,
          reposKnown: chosen.legacy !== true,
          loading: quiet ? false : true,
          error: "",
          query,
          author,
          since,
          selectedRef,
          logRepoPath,
          ...(switched ? { selectedHash: "", selectedCommitRepo: "", detail: null, detailOpenDirs: {}, historyFile: "", diffPath: "", diffText: "", diffLoading: false, sourceView: null, menu: null, commits: [] } : {}),
          ...(workspaceChanged ? { repoTrees: {}, leftOpen: {} } : {})
        });
        if (chosen.missing) {
          setData({ loading: false, error: "noRepo", repo: false, ...emptyRepoPatch() });
          return;
        }
        // Query/filter and same-repo branch selection only change the log
        // request: reusing the current worktree state avoids a redundant
        // `git status` walk on every keystroke.
        const skipState = options.logOnly === true
          && !switched
          && options.rescan !== true
          && snap.repo === true
          && snap.loading !== true;
        try {
          const q = String(query || "").trim();
          // A single repository at a time: the log never aggregates every
          // repository in the workspace. Switching repositories comes from
          // picking one in the branch tree, which loads its own log.
          const logRepo = { path: gitPath, name: ((chosen.repos || []).find((row) => row && row.path === gitPath) || {}).name || gitPath };
          const logBody = { cwd: gitPath, author, since };
          logBody.rev = (selectedRef && selectedRef !== "HEAD") ? selectedRef : "HEAD";
          if (q !== "") logBody.search = q;
          let state = null;
          let logData;
          if (skipState) {
            logData = await postJson(LOG_PATH, logBody);
          } else {
            [state, logData] = await Promise.all([
              postJson(STATE_PATH, { cwd: gitPath }),
              postJson(LOG_PATH, logBody)
            ]);
          }
          if (seq !== loadSeq) return;
          if (skipState) {
            setData({
              loading: false,
              error: logData && logData.error ? String(logData.error) : "",
              commits: mergeRepoCommits([{
                repo: logRepo,
                commits: logData && logData.repo === true && Array.isArray(logData.commits) ? logData.commits : []
              }]),
              logRepoPath
            });
            return;
          }
          if (!state || state.repo !== true) {
            setData({ loading: false, error: state && state.notRepo ? "noRepo" : (state && state.error ? String(state.error) : "noRepo"), ...emptyRepoPatch() });
            return;
          }
          const treeSnap = dataBus.getSnapshot();
          const priorTree = ((treeSnap.repoTrees || {})[gitPath]) || {};
          const nextTags = switched
            ? (Array.isArray(priorTree.tags) ? priorTree.tags : [])
            : (treeSnap.tags || []);
          const local = Array.isArray(state.local) ? state.local : [];
          const remote = Array.isArray(state.remote) ? state.remote : [];
          const stateFiles = Array.isArray(state.files) ? state.files : [];
          setData({
            loading: false,
            error: logData && logData.error ? String(logData.error) : "",
            repo: true,
            head: state.head || "",
            root: state.root || "",
            hash: state.hash || "",
            short: state.short || "",
            unborn: state.unborn === true,
            operation: state.operation && typeof state.operation === "object" ? state.operation : { kind: "", conflicted: false },
            conflicted: state.conflicted === true,
            dirty: state.dirty === true,
            files: stateFiles,
            local,
            remote,
            tags: nextTags,
            commits: mergeRepoCommits([{
              repo: logRepo,
              commits: logData && logData.repo === true && Array.isArray(logData.commits) ? logData.commits : []
            }]),
            logRepoPath,
            ...withRepoTree(gitPath, { head: state.head || "", local, remote }, treeSnap)
          });
          const workingAfter = commitBus.getSnapshot();
          if (workingAfter.open === true && normPath(workingAfter.cwd) === normPath(gitPath)
            && workingAfter.sessionId === String(session.id ?? "") && workingAfter.workspace === session.cwd) {
            syncWorkingFromData(stateFiles, gitPath);
            ensureWorkingSelection(stateFiles, gitPath);
          }
          seedCounts(state.hash || "", state.root || "");
          const have = (dataBus.getSnapshot().repoTrees || {});
          const missing = (chosen.repos || []).some((row) => row && row.path && row.path !== gitPath && !have[row.path]);
          if (workspaceChanged || options.rescan === true || missing) {
            void loadRepoTrees(chosen.repos, session.id, session.cwd, gitPath);
          }
        } catch (err) {
          if (seq !== loadSeq) return;
          console.error("dsh-git-manager load:", err);
          if (skipState) {
            setData({ loading: false, error: err && err.message ? String(err.message) : "noRepo" });
            return;
          }
          setData({ loading: false, error: err && err.message ? String(err.message) : "noRepo", ...emptyRepoPatch() });
        }
      };

      /**
       * Re-read only the repository state (branch, status, operation) without
       * touching the commit list.
       *
       * `syncSession` runs on a 15s timer, so this deliberately avoids the log
       * request: the list only needs re-fetching when HEAD or a ref actually
       * moves, which this reports back to the caller.
       *
       * @returns the fresh state, or null when there is nothing to read.
       */
      let refreshStatusInflight = false;
      const refreshStatus = async () => {
        if (refreshStatusInflight) return null;
        const session = currentSession();
        if (session === null || session.cwd === "") return null;
        const snap = dataBus.getSnapshot();
        if (snap.workspace && snap.workspace !== session.cwd) return null;
        const gitPath = sessionCwd();
        if (!gitPath) return null;
        refreshStatusInflight = true;
        try {
          const data = await postJson(STATE_PATH, { cwd: gitPath });
          // The await above can span a session switch: a new `load` then
          // already owns dataBus, and writing session A's state over it would
          // flash the wrong repository until the next tick.
          const now = currentSession();
          const cur = dataBus.getSnapshot();
          if (now === null || now.id !== session.id || cur.sessionId !== snap.sessionId || cur.cwd !== snap.cwd) return data;
          if (!data || data.repo !== true) {
            // A non-repo workspace is the steady state for most sessions, so only
            // write when the panel is not already showing exactly that.
            if (snap.repo !== false || snap.error !== "noRepo") {
              setData({ repo: false, error: "noRepo", ...emptyRepoPatch() });
            }
            return null;
          }
          /**
           * The periodic tick re-reads the whole state, but most ticks find
           * nothing changed. `dataBus.set` notifies every subscriber and
           * re-renders the whole dock, so compare the fields that drive the tree,
           * the status line and the branch picker first, and skip the write when
           * they are identical. `refreshStatus` still returns `data`, so the
           * graph-moved check in `syncSession` keeps working.
           */
          const files = Array.isArray(data.files) ? data.files : [];
          const localRefs = Array.isArray(data.local) ? data.local : [];
          const remote = Array.isArray(data.remote) ? data.remote : [];
          const operation = data.operation && typeof data.operation === "object" ? data.operation : { kind: "", conflicted: false };
          // Inline working editor, when open for this repo, follows the poll
          // so staging / external edits update its list without a refetch.
          const workingSnap = commitBus.getSnapshot();
          // Ahead/behind counts for the branch rows ride the same tick. A repo
          // whose HEAD has not moved keeps the counts it already has, so this
          // does not cost a request per poll.
          const countsRepo = snap.repoPath || gitPath;
          if (countsRepo && data.hash && snap.treeShown === countsRepo
            && ((snap.repoCounts || {})[countsRepo] || {}).hash !== data.hash) {
            loadRepoCounts(countsRepo, data.hash, data.root);
          }
          const unchanged = snap.repo === true
            && snap.error === ""
            && (snap.head || "") === (data.head || "")
            && (snap.hash || "") === (data.hash || "")
            && snap.unborn === (data.unborn === true)
            && (snap.operation && snap.operation.kind) === operation.kind
            && snap.conflicted === (data.conflicted === true)
            && snap.dirty === (data.dirty === true)
            && sameFileList(snap.files, files)
            && sameRefList(snap.local, localRefs)
            && sameRefList(snap.remote, remote);
          if (unchanged) return data;
          setData({
            repo: true,
            error: "",
            head: data.head || "",
            root: data.root || "",
            hash: data.hash || "",
            short: data.short || "",
            unborn: data.unborn === true,
            operation: data.operation && typeof data.operation === "object" ? data.operation : { kind: "", conflicted: false },
            conflicted: data.conflicted === true,
            dirty: data.dirty === true,
            files,
            local: localRefs,
            remote,
            ...withRepoTree(gitPath, { head: data.head || "", local: localRefs, remote })
          });
          if (workingSnap.open === true && workingSnap.cwd && normPath(workingSnap.cwd) === normPath(gitPath)) {
            syncWorkingFromData(files, gitPath);
            ensureWorkingSelection(files, gitPath);
          }
          return data;
        } catch (err) {
          console.error("dsh-git-manager status:", err);
          return null;
        } finally {
          refreshStatusInflight = false;
        }
      };

      let searchTimer = 0;
      const scheduleLoad = (patch, loadOpts) => {
        if (patch) setData(patch);
        if (searchTimer) window.clearTimeout(searchTimer);
        const options = { ...(patch || {}), ...(loadOpts || {}) };
        searchTimer = window.setTimeout(() => load(options), 150);
      };

      // Right enters the selected commit's changed files; Left returns to the
      // log. The enter stays armed while that commit's detail is still in flight.
      let lastHistoryFile = "";
      let armEnterFiles = false;

      const loadDetail = async (hash, repoPath) => {
        armEnterFiles = false;
        const snap = dataBus.getSnapshot();
        const cwd = repoPath || snap.selectedCommitRepo || snap.cwd || "";
        if (!cwd || !hash) {
          closeCommit();
          setData({ selectedHash: hash || "", selectedCommitRepo: cwd, detail: null, detailOpenDirs: {}, historyFile: "", diffPath: "", diffText: "", sourceView: null });
          return;
        }
        if (hash === "WORKING") {
          setWorkingDetail(snap.files || [], cwd);
          activateWorking(cwd);
          return;
        }
        closeCommit();
        setData({ selectedHash: hash, selectedCommitRepo: cwd, detailOpenDirs: {}, historyFile: "", diffPath: "", diffText: "", sourceView: null });
        try {
          const data = await postJson(SHOW_PATH, { cwd, hash });
          const cur = dataBus.getSnapshot();
          if (cur.selectedHash !== hash || (cur.selectedCommitRepo && cur.selectedCommitRepo !== cwd)) return;
          setData({ detail: { commit: data.commit || null, files: Array.isArray(data.files) ? data.files : [] } });
          if (armEnterFiles) enterCommitFiles();
        } catch (err) {
          const cur = dataBus.getSnapshot();
          if (cur.selectedHash === hash && (!cur.selectedCommitRepo || cur.selectedCommitRepo === cwd)) armEnterFiles = false;
          console.error("dsh-git-manager show:", err);
        }
      };

      const workspaceCwd = () => {
        const session = currentSession();
        return session && typeof session.cwd === "string" ? session.cwd : "";
      };
      const sessionCwd = () => {
        const snap = dataBus.getSnapshot();
        if (snap.repoPath) return snap.repoPath;
        return workspaceCwd() || snap.cwd || "";
      };
      // The dialog stays open when the dock re-resolves another repo. Its file
      // list was loaded for `commitBus.cwd`, so stage, commit, rollback and
      // message generation must keep using that path.
      const commitCwd = () => {
        const snap = commitBus.getSnapshot();
        if (snap.open === true && snap.cwd) return snap.cwd;
        return sessionCwd();
      };
      const normPath = (value) => String(value || "").replace(/\\/g, "/").replace(/\/+$/, "");
      const parseOpenFile = (address) => {
        const prefix = FILE_PREFIX + "session/";
        if (typeof address !== "string" || address.indexOf(prefix) !== 0) return "";
        const end = address.search(/[?#]/);
        const stripped = end < 0 ? address : address.slice(0, end);
        const rest = stripped.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash < 0) return "";
        return rest.slice(slash + 1).split("/").map((part) => {
          try { return decodeURIComponent(part); } catch { return part; }
        }).join("/");
      };
      const activeFileAbs = () => {
        const sidebar = sidebarRightService();
        let tab;
        try { tab = sidebar && typeof sidebar.active === "function" ? sidebar.active() : undefined; } catch {}
        const parsed = parseOpenFile(tab && tab.contentId);
        if (!parsed) return "";
        const normalized = parsed.replace(/\\/g, "/");
        if (isAbsWorkspacePath(normalized)) return normalized;
        const workspace = workspaceCwd();
        if (!workspace) return "";
        return normPath(workspace) + "/" + normalized.replace(/^(?:\.\/)+/, "");
      };
      const repoForFile = (repos, file) => {
        const norm = normPath(file);
        if (!norm || !Array.isArray(repos)) return "";
        let best = "";
        let bestLen = -1;
        for (let i = 0; i < repos.length; i++) {
          const root = normPath(repos[i] && repos[i].path);
          if (root === "") continue;
          if (norm !== root && norm.indexOf(root + "/") !== 0) continue;
          if (root.length > bestLen) {
            best = repos[i].path;
            bestLen = root.length;
          }
        }
        return best;
      };
      const storedRepo = (workspace) => {
        try { return window.localStorage.getItem(REPO_STORE + workspace) || ""; } catch { return ""; }
      };
      const discoverRepos = async (workspace) => {
        const dirs = workspaceDirsFor(currentSession(), workspace);
        if (dirs.length === 0) return [];
        const settled = await Promise.allSettled(dirs.map(async (dir) => {
          const data = await postJson(REPOS_PATH, { cwd: dir });
          return data && Array.isArray(data.repos) ? data.repos : [];
        }));
        const repos = [];
        const seen = new Set();
        let okCount = 0;
        for (const entry of settled) {
          if (entry.status !== "fulfilled") {
            console.warn("dsh-git-manager repos:", entry.reason);
            continue;
          }
          okCount += 1;
          for (const repo of entry.value) {
            if (!repo || typeof repo.path !== "string") continue;
            const key = normPath(repo.path);
            if (seen.has(key)) continue;
            seen.add(key);
            repos.push(repo);
          }
        }
        return okCount === 0 ? null : repos;
      };
      const chooseRepo = (workspace, repos, forced) => {
        if (repos === null) return { path: "", pinned: false, repos: [], legacy: true };
        if (!Array.isArray(repos) || repos.length === 0) return { path: "", pinned: false, repos: [], missing: true };
        const pinned = readFlag(PIN_STORE + workspace, false);
        const saved = storedRepo(workspace);
        const has = (path) => repos.some((row) => row && row.path === path);
        if (forced && has(forced)) return { path: forced, pinned, repos };
        if (pinned && has(saved)) return { path: saved, pinned: true, repos };
        const followed = repoForFile(repos, activeFileAbs());
        if (!pinned && followed) return { path: followed, pinned: false, repos };
        if (has(saved)) return { path: saved, pinned: false, repos };
        return { path: repos[0].path, pinned: false, repos };
      };
      const pinRepo = (path) => {
        const workspace = workspaceCwd();
        if (!workspace || !path) return;
        try {
          window.localStorage.setItem(REPO_STORE + workspace, path);
          window.localStorage.setItem(PIN_STORE + workspace, "1");
        } catch {}
      };
      const withRepoTree = (path, patch, snap) => {
        if (!path) return {};
        const state = snap || dataBus.getSnapshot();
        const trees = state.repoTrees || {};
        const prev = trees[path] || {};
        const next = { ...prev, ...patch };
        if (patch.tags === undefined) next.tags = Array.isArray(prev.tags) ? prev.tags : [];
        // `load` and `refreshStatus` always allocate new local/remote/tags
        // arrays. Reuse the previous list when the refs themselves did not
        // move, so `sameFields` can see an unchanged entry and skip the
        // `treeVersion` bump that would rebuild the left tree.
        if (sameRefList(next.local || [], prev.local || [])) {
          next.local = Array.isArray(prev.local) ? prev.local : next.local;
        }
        if (sameRefList(next.remote || [], prev.remote || [])) {
          next.remote = Array.isArray(prev.remote) ? prev.remote : next.remote;
        }
        if (sameRefList(next.tags || [], prev.tags || [])) {
          next.tags = Array.isArray(prev.tags) ? prev.tags : next.tags;
        }
        // Reuse the whole map when this entry did not move — a periodic
        // `refreshStatus` that finds nothing new must not repaint the tree.
        if (sameFields(next, prev)) return { repoTrees: trees };
        // The entry changed, so the data version moves here rather than in
        // every caller; this is the one thing the tree cannot infer from its
        // own rows (a ref list can change without the rows changing shape).
        return { repoTrees: { ...trees, [path]: next }, treeVersion: (state.treeVersion || 0) + 1 };
      };
      let treeSeq = 0;
      const loadRepoTrees = async (repos, sessionId, workspace, skipPath) => {
        if (!Array.isArray(repos) || repos.length === 0) return;
        const seq = ++treeSeq;
        const targets = [];
        for (let i = 0; i < repos.length; i++) {
          const repo = repos[i];
          if (!repo || !repo.path || repo.path === skipPath) continue;
          targets.push(repo);
        }
        if (targets.length === 0) return;
        // Each repository state spawns several git processes; load a few at a
        // time instead of firing every repository at once on workspace open.
        let cursor = 0;
        const worker = async () => {
          while (cursor < targets.length) {
            const repo = targets[cursor++];
            try {
              const state = await postJson(STATE_PATH, { cwd: repo.path });
              if (seq !== treeSeq) return;
              const cur = dataBus.getSnapshot();
              if (cur.sessionId !== sessionId || cur.workspace !== workspace) return;
              if (!state || state.repo !== true) {
                setData(withRepoTree(repo.path, { head: "", local: [], remote: [], missing: true }));
                continue;
              }
              setData(withRepoTree(repo.path, {
                head: state.head || "",
                local: Array.isArray(state.local) ? state.local : [],
                remote: Array.isArray(state.remote) ? state.remote : [],
                missing: false
              }));
            } catch (err) {
              console.warn("dsh-git-manager repo tree:", err);
            }
          }
        };
        const workers = [];
        const count = Math.min(3, targets.length);
        for (let w = 0; w < count; w++) workers.push(worker());
        await Promise.all(workers);
      };
      const selectRepo = (path) => {
        const workspace = workspaceCwd();
        if (!workspace || !path) return;
        pinRepo(path);
        scheduleLoad({ repoPath: path, logRepoPath: path, selectedRef: "" }, { logOnly: true });
      };
      const selectRepoRef = (repoPath, selectedRef) => {
        const opts = refLoadOptions(dataBus.getSnapshot().repoPath, repoPath, selectedRef);
        if (!opts.repoPath) return;
        if (opts.switchRepo) {
          const workspace = workspaceCwd();
          if (!workspace) return;
          pinRepo(opts.repoPath);
        }
        scheduleLoad({ repoPath: opts.repoPath, logRepoPath: opts.repoPath, selectedRef: opts.selectedRef }, { logOnly: true });
      };

      const ERROR_KEYS = {
        "not-a-repo": "noRepo",
        "cwd-required": "noWorkspace",
        "cwd-not-workspace": "noWorkspace",
        "branch-required": "branchRequired",
        "branch-invalid": "branchInvalid",
        "branch-too-long": "branchTooLong",
        "branch-exists": "branchExists",
        "branch-same": "branchSame",
        "branch-missing": "branchMissing",
        // A checkout/merge target that is not a branch, remote branch, or tag.
        // Reusing the branch wording keeps the vocabulary small: the panel only
        // ever offers names from those lists, so this means the row went stale.
        "ref-missing": "branchMissing",
        "no-operation": "noOperation",
        "current-branch": "deleteCurrent",
        "stash-conflict": "stashConflict",
        "no-remote": "noRemote",
        "detached-head": "pushDetached"
      };
      const errorText = (error, fallbackKey) => {
        const code = error === undefined || error === null ? "" : String(error);
        if ((code === "cwd-required" || code === "cwd-not-workspace") && currentSession()?.hostId) {
          return t("remoteHostHint");
        }
        if (code !== "" && ERROR_KEYS[code]) return t(ERROR_KEYS[code]);
        if (/branch already exists/i.test(code)) return t("branchExists");
        if (/not a valid|invalid ref|check-ref-format/i.test(code)) return t("branchInvalid");
        if (/would be overwritten by checkout|before you switch branches/i.test(code)) return t("checkoutDirty");
        if (/would be overwritten by merge|before you merge/i.test(code)) return t("pullDirty");
        if (/no tracking information/i.test(code)) return t("pullNoTracking");
        if (/Applying autostash resulted in conflicts|stash entry is kept/i.test(code)) return t("stashConflict");
        return code !== "" ? code : t(fallbackKey);
      };

      /**
       * Shared host-mutation path. The host no longer returns a fresh repo
       * state; this always reloads after success, and optionally after failure
       * (merge/cherry-pick/pull can leave the repo conflicted).
       */
      const runAction = async (opts) => {
        const busy = opts.busy || "checkingOut";
        const startSession = dataBus.getSnapshot().sessionId;
        const sameSession = () => dataBus.getSnapshot().sessionId === startSession;
        setData({ [busy]: true, menu: null });
        if (opts.working) showToast(t(opts.working));
        try {
          const data = await postJson(opts.path, opts.body);
          if (!sameSession()) {
            setData({ [busy]: false });
            return data;
          }
          if (data && data.ok === false) {
            setData({ [busy]: false });
            showToast(errorText(data.error, opts.fail), true);
            // `switched` means the branch already moved and only the stash
            // restore failed. Reload so the panel does not keep the old HEAD.
            if (opts.reloadOnFail || data.switched === true) await load(opts.loadOpts || {});
            return data;
          }
          setData({ [busy]: false, ...(opts.successPatch || {}) });
          if (data && data.stashed === true && opts.stashed) showToast(t(opts.stashed));
          else if (data && data.pruned === true && opts.pruned) showToast(t(opts.pruned));
          else if (opts.ok) showToast(t(opts.ok));
          await load(opts.loadOpts || {});
          return data;
        } catch (err) {
          setData({ [busy]: false });
          if (!sameSession()) return null;
          showToast(errorText(err && err.message, opts.fail), true);
          if (opts.reloadOnFail) await load(opts.loadOpts || {});
          return null;
        }
      };

      const checkout = async (ref, repoPath) => {
        const cwd = repoPath || sessionCwd();
        if (!cwd || !ref) return;
        if (cwd !== dataBus.getSnapshot().repoPath) pinRepo(cwd);
        await runAction({
          path: CHECKOUT_PATH,
          body: { cwd, ref },
          fail: "checkoutFail",
          stashed: "checkoutStashed",
          loadOpts: { repoPath: cwd, selectedRef: "", logRepoPath: cwd },
          successPatch: { selectedRef: "", logRepoPath: cwd }
        });
      };

      const expandDetailAncestors = (openDirs, relPath) => {
        if (!openDirs || typeof relPath !== "string" || relPath.indexOf("/") < 0) return openDirs;
        const parts = relPath.split("/");
        parts.pop();
        let next = null;
        let prefix = "";
        for (let i = 0; i < parts.length; i++) {
          prefix = prefix === "" ? parts[i] : prefix + "/" + parts[i];
          if (openDirs[prefix] === false) {
            if (next === null) next = { ...openDirs };
            next[prefix] = true;
          }
        }
        return next === null ? openDirs : next;
      };

      // Diffs of committed files never change for a given hash, so revisiting
      // one paints instantly and skips the loading placeholder. Only capped to
      // keep memory bounded; the working tree is never cached because it moves.
      const diffCache = new Map();
      const DIFF_CACHE_MAX = 80;

      /**
       * Scroll just the row's own list so the row is fully visible. Native
       * scrollIntoView walks every ancestor (including overflow:hidden panes
       * and the host page), which made the commit-info block above the file
       * list jump while switching files.
       */
      const revealWithin = (el) => {
        if (!el || typeof el.closest !== "function") return;
        const list = el.closest(".dgit-dfiles, .dgit-table, .dgit-btree");
        if (!list) return;
        const pad = 2;
        const er = el.getBoundingClientRect();
        const lr = list.getBoundingClientRect();
        if (er.top < lr.top + pad) list.scrollTop -= (lr.top + pad) - er.top;
        else if (er.bottom > lr.bottom - pad) list.scrollTop += er.bottom - (lr.bottom - pad);
      };

      const openHistoryFile = (relPath) => {
        const snap = dataBus.getSnapshot();
        const cwd = snap.selectedCommitRepo || snap.cwd;
        if (!cwd || !relPath) return;
        const hash = snap.selectedHash || "WORKING";
        // A token guards the reply: a later click or repo switch must not paint an older diff.
        const token = cwd + "\0" + hash + "\0" + relPath;
        lastHistoryFile = relPath;
        const nextOpenDirs = uiBus.getSnapshot().detailGrouped === true
          ? expandDetailAncestors(snap.detailOpenDirs, relPath)
          : snap.detailOpenDirs;
        const cacheKey = hash === "WORKING" ? "" : cwd + "\0" + hash + "\0" + relPath;
        const cached = cacheKey !== "" && diffCache.has(cacheKey) ? diffCache.get(cacheKey) : undefined;
        setData({
          historyFile: relPath,
          sourceView: null,
          ...(nextOpenDirs !== snap.detailOpenDirs ? { detailOpenDirs: nextOpenDirs } : {}),
          diffPath: token,
          // Keep the previous diff on screen (dimmed) while the next one
          // loads instead of blanking to a loading line on every step.
          ...(cached !== undefined ? { diffText: cached, diffLoading: false } : { diffLoading: true })
        });
        window.requestAnimationFrame(() => {
          const host = document.querySelector(".dgit-host");
          const el = host === null ? null : host.querySelector(".dgit-dfiles .dgit-frow[data-on=true], .dgit-dfiles .dgit-crow[data-on=true]");
          if (!el) return;
          revealWithin(el);
          // Keep real focus on the previewed row so the keyboard focus ring
          // moves with the selection instead of framing the previous file.
          const target = el.classList.contains("dgit-crow") ? el.querySelector(".dgit-cbody") : el;
          if (target && typeof target.focus === "function") {
            try { target.focus({ preventScroll: true }); } catch {}
          }
        });
        if (cached !== undefined) return;
        postJson(DIFF_PATH, { cwd, hash, path: relPath }).then((data) => {
          if (dataBus.getSnapshot().diffPath !== token) return;
          const text = typeof data.diff === "string" ? data.diff : "";
          if (cacheKey !== "") {
            diffCache.set(cacheKey, text);
            if (diffCache.size > DIFF_CACHE_MAX) diffCache.delete(diffCache.keys().next().value);
          }
          setData({ diffLoading: false, diffText: text });
        }).catch((err) => {
          const cur = dataBus.getSnapshot();
          if (cur.diffPath !== token) return;
          setData({ diffLoading: false, diffText: "" });
          console.error("dsh-git-manager diff:", err);
        });
      };

      const detailOrderedPaths = (snap) => {
        // The working-changes list belongs to the commit bus (it updates as
        // files are staged); the detail snapshot is only the commit view.
        if (snap && snap.selectedHash === "WORKING") {
          const working = commitBus.getSnapshot();
          if (working.open === true && Array.isArray(working.files) && working.files.length > 0) {
            return commitOrderedPaths(working);
          }
        }
        const files = snap && snap.detail && Array.isArray(snap.detail.files) ? snap.detail.files : [];
        if (files.length === 0) return [];
        if (uiBus.getSnapshot().detailGrouped === true) return commitTreePaths(buildCommitTree(files));
        const out = [];
        for (let i = 0; i < files.length; i++) {
          if (files[i] && typeof files[i].path === "string" && files[i].path !== "") out.push(files[i].path);
        }
        return out;
      };

      let fileStepLock = false;
      const stepHistoryFile = (dir) => {
        if (fileStepLock) return;
        const snap = dataBus.getSnapshot();
        const paths = detailOrderedPaths(snap);
        if (paths.length === 0) return;
        let i = paths.indexOf(snap.historyFile);
        if (i < 0) i = dir > 0 ? -1 : paths.length;
        const next = paths[Math.max(0, Math.min(paths.length - 1, i + dir))];
        if (!next || next === snap.historyFile) return;
        fileStepLock = true;
        openHistoryFile(next);
        window.setTimeout(() => { fileStepLock = false; }, 0);
      };

      /** The detail on screen belongs to the commit the log has selected. */
      const detailReady = (snap) => {
        if (!snap.detail || snap.selectedHash === "") return false;
        if (snap.selectedHash === "WORKING") return true;
        const commit = snap.detail.commit;
        return commit !== null && commit !== undefined && commit.hash === snap.selectedHash;
      };

      /** Leave the file-change preview and hand ↑/↓ back to the commit log. */
      const leaveCommitFiles = () => {
        armEnterFiles = false;
        const snap = dataBus.getSnapshot();
        if (snap.historyFile === "") return;
        setData({ historyFile: "", diffPath: "", diffText: "", diffLoading: false, sourceView: null });
      };

      /**
       * Enter the selected commit's changed files: open the last file visited
       * in this commit when it is still in the list, otherwise the first.
       * If the show result has not landed yet, remember the key until it does.
       */
      const enterCommitFiles = () => {
        const snap = dataBus.getSnapshot();
        if (!detailReady(snap)) {
          if (snap.selectedHash !== "") armEnterFiles = true;
          return;
        }
        armEnterFiles = false;
        const paths = detailOrderedPaths(snap);
        if (paths.length === 0) return;
        const path = paths.indexOf(snap.historyFile) >= 0
          ? snap.historyFile
          : (paths.indexOf(lastHistoryFile) >= 0 ? lastHistoryFile : paths[0]);
        if (path === snap.historyFile) return;
        openHistoryFile(path);
      };

      /**
       * The rows the commit table draws, in draw order: the virtual "uncommitted
       * changes" row first when it applies, then the loaded commits. Shared by
       * the renderer and the arrow-key stepper so both walk the same list.
       */
      const displayCommitsOf = (snap) => {
        const list = [];
        const logRepoPath = typeof snap.logRepoPath === "string" ? snap.logRepoPath : "";
        const repoPath = snap.repoPath || snap.cwd || "";
        const inLog = !logRepoPath || logRepoPath === repoPath;
        if (snap.dirty && inLog && (snap.selectedRef === "" || snap.selectedRef === "HEAD" || snap.selectedRef === snap.head) && snap.query === "") {
          const repo = (Array.isArray(snap.repos) ? snap.repos : []).find((row) => row && row.path === repoPath);
          list.push({
            hash: "WORKING",
            short: "",
            parents: snap.hash ? [snap.hash] : [],
            author: "",
            email: "",
            at: Math.floor(Date.now() / 1000),
            subject: t("dirty"),
            refs: "",
            virtual: true,
            repoPath,
            repoName: (repo && repo.name) || repoPath
          });
        }
        for (let i = 0; i < (snap.commits || []).length; i++) list.push(snap.commits[i]);
        return list;
      };

      /**
       * Move the commit selection one row up or down and load that commit's
       * detail, mirroring what a click on the row would do. Stops at either end.
       */
      let commitStepLock = false;
      const stepCommit = (dir) => {
        if (commitStepLock) return;
        const snap = dataBus.getSnapshot();
        const list = displayCommitsOf(snap);
        if (list.length === 0) return;
        const selectedKey = commitRowKey({ hash: snap.selectedHash, repoPath: snap.selectedCommitRepo });
        let i = list.findIndex((c) => commitRowKey(c) === selectedKey);
        if (i < 0) i = dir > 0 ? -1 : list.length;
        const next = Math.max(0, Math.min(list.length - 1, i + dir));
        const row = list[next];
        if (!row || commitRowKey(row) === selectedKey) return;
        commitStepLock = true;
        loadDetail(row.hash, row.repoPath);
        window.setTimeout(() => { commitStepLock = false; }, 0);
        window.requestAnimationFrame(() => {
          const rows = document.querySelectorAll(".dgit-table .dgit-row[data-hash]");
          for (let r = 0; r < rows.length; r++) {
            if (rows[r].getAttribute("data-hash") !== row.hash) continue;
            if (row.repoPath && rows[r].getAttribute("data-repo") && rows[r].getAttribute("data-repo") !== row.repoPath) continue;
            revealWithin(rows[r]);
            // Move real focus with the selection so only one row looks active.
            if (typeof rows[r].focus === "function") {
              try { rows[r].focus({ preventScroll: true }); } catch {}
            }
            break;
          }
        });
      };

      /**
       * Absolute path of a repo-relative path, so a file can be opened through
       * the workspace even when the Git root sits above the session workspace.
       */
      const sourcePathOf = (relPath) => {
        const snap = dataBus.getSnapshot();
        const rel = String(relPath || "").replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
        if (rel === "" || rel.charAt(0) === "/") return rel;
        const root = String(snap.selectedCommitRepo || snap.root || snap.cwd || "").replace(/\\/g, "/").replace(/\/+$/, "");
        return root === "" ? rel : root + "/" + rel;
      };

      let sourceViewSeq = 0;

      /**
       * Show the working-tree source of the file a diff preview names inside
       * the bottom diff pane instead of opening a host editor tab. Pressing F4
       * (or the header button) again returns to the diff.
       */
      let jumpAbort = null;
      const jumpToSourceFile = (relPath, line) => {
        const snap = dataBus.getSnapshot();
        if (!relPath) return false;
        const cur = snap.sourceView;
        if (cur && cur.path === relPath) {
          sourceViewSeq += 1;
          if (jumpAbort) { try { jumpAbort.abort(); } catch {} jumpAbort = null; }
          setData({ sourceView: null });
          return true;
        }
        const absPath = sourcePathOf(relPath);
        if (!absPath) return false;
        const at = Math.floor(Number(line));
        const targetLine = Number.isFinite(at) && at > 0 ? at : 0;
        const seq = ++sourceViewSeq;
        if (jumpAbort) { try { jumpAbort.abort(); } catch {} }
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        jumpAbort = controller;
        const MAX_SOURCE_BYTES = 1.5 * 1024 * 1024;
        setData({ sourceView: { path: relPath, line: targetLine, text: "", loading: true, error: "", binary: false } });
        fetch(new URL("api/file?path=" + encodeURIComponent(absPath), originOf()), {
          method: "GET",
          credentials: "include",
          signal: controller ? controller.signal : undefined
        }).then(async (response) => {
          if (seq !== sourceViewSeq) return;
          const now = dataBus.getSnapshot().sourceView;
          if (!now || now.path !== relPath) return;
          if (!response.ok) {
            const message = response.status === 404 ? t("jumpMissing") : t("jumpFail");
            setData({ sourceView: { ...now, loading: false, error: message } });
            showToast(message, true);
            return;
          }
          const type = String(response.headers.get("content-type") || "").toLowerCase();
          const textual = type === "" || type.indexOf("text/") === 0
            || type.indexOf("json") >= 0 || type.indexOf("javascript") >= 0
            || type.indexOf("xml") >= 0 || type.indexOf("yaml") >= 0 || type.indexOf("toml") >= 0;
          if (!textual) {
            setData({ sourceView: { ...now, loading: false, binary: true } });
            return;
          }
          const cl = Number(response.headers.get("content-length") || 0);
          let text = "";
          let truncated = false;
          if (Number.isFinite(cl) && cl > MAX_SOURCE_BYTES && response.body && typeof response.body.getReader === "function") {
            const reader = response.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let total = 0;
            try {
              while (total < MAX_SOURCE_BYTES) {
                const { done, value } = await reader.read();
                if (done) break;
                const remaining = MAX_SOURCE_BYTES - total;
                if (value.byteLength >= remaining) {
                  text += decoder.decode(value.subarray(0, remaining), { stream: false });
                  truncated = true;
                  try { await reader.cancel(); } catch {}
                  break;
                }
                total += value.byteLength;
                text += decoder.decode(value, { stream: true });
              }
            } finally {
              if (!truncated) text += decoder.decode();
            }
          } else if (response.body && typeof response.body.getReader === "function") {
            const reader = response.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let total = 0;
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                const remaining = MAX_SOURCE_BYTES - total;
                if (value.byteLength > remaining) {
                  text += decoder.decode(value.subarray(0, remaining), { stream: false });
                  truncated = true;
                  try { await reader.cancel(); } catch {}
                  break;
                }
                total += value.byteLength;
                text += decoder.decode(value, { stream: true });
              }
            } finally {
              if (!truncated) text += decoder.decode();
            }
          } else {
            text = await response.text();
            if (text.length > MAX_SOURCE_BYTES) {
              text = text.slice(0, MAX_SOURCE_BYTES);
              truncated = true;
            }
          }
          if (truncated) text += "\n… (file truncated at 1.5 MB)\n";
          if (seq !== sourceViewSeq) return;
          const after = dataBus.getSnapshot().sourceView;
          if (!after || after.path !== relPath) return;
          setData({ sourceView: { ...after, loading: false, text, error: "" } });
        }).catch((err) => {
          if (err && err.name === "AbortError") return;
          if (seq !== sourceViewSeq) return;
          const now = dataBus.getSnapshot().sourceView;
          if (!now || now.path !== relPath) return;
          console.error("dsh-git jumpToSourceFile:", err);
          setData({ sourceView: { ...now, loading: false, error: t("jumpFail") } });
        });
        return true;
      };

      const deleteBranch = async (ref, kind, repoPath) => {
        const snap = dataBus.getSnapshot();
        const cwd = repoPath || sessionCwd();
        if (!cwd || !ref) return;
        if (cwd !== snap.repoPath) pinRepo(cwd);
        const repoTree = (snap.repoTrees || {})[cwd];
        const targetHead = repoTree && repoTree.head ? repoTree.head : (cwd === snap.repoPath ? snap.head : "");
        if (kind !== "remote" && ref === targetHead) {
          showToast(t("deleteCurrent"), true);
          setData({ menu: null });
          return;
        }
        const msg = t("deleteConfirm").replace("{name}", ref);
        const ok = await askConfirm({ title: t("deleteBranch"), message: msg, confirmLabel: t("deleteBranch"), danger: true });
        if (!ok) { setData({ menu: null }); return; }
        await runAction({
          path: DELETE_PATH,
          // The list this menu came from already knows whether the row is a
          // local branch or a remote-tracking one; sending that beats letting
          // the host split the name on "/", which misfiles every `feature/x`.
          body: { cwd, ref, kind: kind === "remote" ? "remote" : "local" },
          ok: "deleteOk",
          pruned: "deletePruned",
          fail: "deleteFail",
          loadOpts: { repoPath: cwd, selectedRef: snap.repoPath === cwd && snap.selectedRef === ref ? "" : (snap.repoPath === cwd ? snap.selectedRef : "") }
        });
      };

      const cherryPick = async () => {
        const snap = dataBus.getSnapshot();
        const cwd = snap.selectedCommitRepo || sessionCwd();
        const hash = snap.selectedHash;
        if (!cwd) return;
        if (!hash) {
          showToast(t("cherryNeed"), true);
          return;
        }
        if (hash === "WORKING") {
          showToast(t("cherryWorking"), true);
          return;
        }
        if (hash === snap.hash) {
          showToast(t("cherrySame"), true);
          return;
        }
        await runAction({
          path: CHERRY_PATH,
          body: { cwd, hash },
          working: "cherrying",
          ok: "cherryOk",
          fail: "cherryFail",
          reloadOnFail: true
        });
      };

      const openNewBranch = (ref, repoPath) => {
        const snap = dataBus.getSnapshot();
        const cwd = repoPath || snap.repoPath || sessionCwd();
        const tree = (snap.repoTrees && snap.repoTrees[cwd]) || {};
        const from = ref || tree.head || snap.head || "";
        setData({
          menu: null,
          newBranch: {
            from,
            name: "",
            busy: false,
            status: "",
            bad: false,
            repoPath: cwd
          }
        });
      };

      const closeNewBranch = () => {
        if (dataBus.getSnapshot().newBranch === null) return;
        setData({ newBranch: null });
      };

      const createBranch = async () => {
        const snap = dataBus.getSnapshot();
        const draft = snap.newBranch;
        if (!draft || draft.busy) return;
        const cwd = draft.repoPath || sessionCwd();
        if (!cwd) return;
        if (cwd !== snap.repoPath) pinRepo(cwd);
        const name = String(draft.name || "").trim();
        if (name === "") {
          setData({ newBranch: { ...draft, status: t("branchRequired"), bad: true } });
          return;
        }
        const startSession = dataBus.getSnapshot().sessionId;
        setData({ newBranch: { ...draft, busy: true, status: t("creating"), bad: false } });
        try {
          const data = await postJson(CREATE_PATH, { cwd, ref: name, from: draft.from || "" });
          if (dataBus.getSnapshot().sessionId !== startSession) return;
          if (data && data.ok === false) {
            const cur = dataBus.getSnapshot().newBranch;
            setData({ newBranch: cur ? { ...cur, busy: false, status: errorText(data.error, "createFail"), bad: true } : null });
            return;
          }
          setData({ newBranch: null, checkingOut: false });
          showToast(t("createOk") + " " + name);
          await load({ repoPath: cwd, selectedRef: "" });
        } catch (err) {
          const cur = dataBus.getSnapshot().newBranch;
          setData({ newBranch: cur ? { ...cur, busy: false, status: errorText(err && err.message, "createFail"), bad: true } : null });
        }
      };

      const initRepo = async () => {
        if (dataBus.getSnapshot().initializing) return;
        const cwd = sessionCwd();
        if (!cwd) return;
        await runAction({
          path: INIT_PATH,
          body: { cwd },
          busy: "initializing",
          working: "initing",
          ok: "initOk",
          fail: "initFail",
          loadOpts: { query: "", author: "", since: "", selectedRef: "" }
        });
      };

      const runOperation = async (action) => {
        if (dataBus.getSnapshot().opBusy === true) return;
        const cwd = sessionCwd();
        if (!cwd) return;
        if (action === "abort") {
          const ok = await askConfirm({
            title: t("opAbort"),
            message: t("conflictHint"),
            confirmLabel: t("opAbort"),
            danger: true
          });
          if (!ok) return;
        }
        await runAction({
          path: OPERATION_PATH,
          body: { cwd, action },
          busy: "opBusy",
          working: "opWorking",
          ok: action === "abort" ? "opAbortOk" : "opOk",
          fail: "opFail",
          reloadOnFail: true
        });
      };

      const openRenameBranch = (ref, current, repoPath) => {
        if (!ref) return;
        setData({
          menu: null,
          newBranch: null,
          rename: { ref, name: ref, current: current === true, busy: false, status: "", bad: false, repoPath: repoPath || sessionCwd() }
        });
      };

      const closeRename = () => {
        if (dataBus.getSnapshot().rename === null) return;
        setData({ rename: null });
      };

      const renameBranch = async () => {
        const snap = dataBus.getSnapshot();
        const draft = snap.rename;
        if (!draft || draft.busy) return;
        const cwd = draft.repoPath || sessionCwd();
        if (!cwd) return;
        if (cwd !== snap.repoPath) pinRepo(cwd);
        const to = String(draft.name || "").trim();
        if (to === "") {
          setData({ rename: { ...draft, status: t("branchRequired"), bad: true } });
          return;
        }
        const startSession = dataBus.getSnapshot().sessionId;
        setData({ rename: { ...draft, busy: true, status: t("renaming"), bad: false } });
        try {
          const data = await postJson(RENAME_PATH, { cwd, ref: draft.ref, to });
          if (dataBus.getSnapshot().sessionId !== startSession) return;
          if (data && data.ok === false) {
            const cur = dataBus.getSnapshot().rename;
            setData({ rename: cur ? { ...cur, busy: false, status: errorText(data.error, "renameFail"), bad: true } : null });
            return;
          }
          setData({ rename: null });
          showToast(t("renameOk") + " " + to);
          await load({ repoPath: cwd });
        } catch (err) {
          const cur = dataBus.getSnapshot().rename;
          setData({ rename: cur ? { ...cur, busy: false, status: errorText(err && err.message, "renameFail"), bad: true } : null });
        }
      };

      const repoNameOf = (path, snap) => {
        const state = snap || dataBus.getSnapshot();
        const target = String(path || "");
        const repos = Array.isArray(state.repos) ? state.repos : [];
        for (let i = 0; i < repos.length; i++) {
          if (repos[i] && repos[i].path === target && repos[i].name) return String(repos[i].name);
        }
        if (!target) return "";
        const parts = target.replace(/\\/g, "/").split("/");
        return parts[parts.length - 1] || target;
      };
      const currentRepoName = () => repoNameOf(sessionCwd());
      const readPullRebase = () => {
        try { return window.localStorage.getItem(PULL_MODE_STORE) === "rebase"; } catch { return false; }
      };
      const writePullRebase = (rebase) => {
        try { window.localStorage.setItem(PULL_MODE_STORE, rebase === true ? "rebase" : "merge"); } catch {}
      };
      const formatRepoErrors = (rows, failKey) => {
        const parts = [];
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const name = row && row.name ? String(row.name) : "";
          const err = errorText(row && row.error, failKey);
          parts.push(name ? name + "：" + err : err);
        }
        return parts.join("；");
      };
      const formatAllToast = (kind, data) => {
        const results = data && Array.isArray(data.results) ? data.results : [];
        const okRows = results.filter((row) => row && row.ok === true);
        const failRows = results.filter((row) => !row || row.ok !== true);
        const okNames = okRows.map((row) => row.name).filter(Boolean).join("、");
        if (failRows.length === 0) return t(kind + "AllOk", { n: String(okRows.length), names: okNames });
        const failNames = formatRepoErrors(failRows, kind + "Fail");
        if (okRows.length === 0) return t(kind + "AllFail", { names: failNames });
        return t(kind + "AllPartial", {
          ok: String(okRows.length),
          fail: String(failRows.length),
          okNames,
          failNames
        });
      };

      /**
       * Pull or push one repository, or every discovered one, and name them in
       * the toast. Multi-repo results are never collapsed to a generic success
       * when any repository failed.
       */
      const runRemote = async (kind, body, all) => {
        const busy = kind === "push" ? "pushing" : "pulling";
        const startSession = dataBus.getSnapshot().sessionId;
        const sameSession = () => dataBus.getSnapshot().sessionId === startSession;
        if (dataBus.getSnapshot()[busy]) return;
        const name = currentRepoName();
        setData({ [busy]: true, menu: null });
        showToast(all === true ? t(kind + "ingAll") : t(kind + "ingRepo", { name: name || t(kind) }));
        try {
          const data = await postJson(kind === "push" ? PUSH_PATH : PULL_PATH, body);
          if (!sameSession()) {
            setData({ [busy]: false });
            return data;
          }
          const isAll = all === true || (data && data.all === true && Array.isArray(data.results));
          if (isAll) {
            const results = data && Array.isArray(data.results) ? data.results : [];
            const failed = results.length === 0 || results.some((row) => !row || row.ok !== true);
            setData({ [busy]: false });
            showToast(formatAllToast(kind, data), failed, failed ? 8000 : 5000);
            await load({});
            return data;
          }
          if (data && data.ok === false) {
            setData({ [busy]: false });
            const err = errorText(data.error, kind + "Fail");
            showToast(name ? t(kind + "FailRepo", { name, error: err }) : err, true);
            await load({});
            return data;
          }
          setData({ [busy]: false });
          showToast(name ? t(kind + "OkRepo", { name }) : t(kind + "Ok"));
          await load({});
          return data;
        } catch (err) {
          setData({ [busy]: false });
          if (!sameSession()) return null;
          const message = errorText(err && err.message, kind + "Fail");
          showToast(name ? t(kind + "FailRepo", { name, error: message }) : message, true);
          await load({});
          return null;
        }
      };

      const pull = async (opts) => {
        const options = opts === undefined || opts === null ? {} : opts;
        const rebase = options.rebase === undefined ? readPullRebase() : options.rebase === true;
        if (options.rebase !== undefined) writePullRebase(options.rebase === true);
        const all = options.all === true;
        const cwd = all ? workspaceCwd() : sessionCwd();
        if (!cwd) return;
        await runRemote("pull", all ? { cwd, all: true, rebase } : { cwd, rebase }, all);
      };

      /**
       * Push the current branch — the standalone twin of "Commit and Push".
       *
       * That commit-window button is the only other caller of /push, so without
       * this the commits made by a plain "Commit" had no way out of the local
       * repository at all: the window closes on success and the toolbar only
       * offered Pull. Kept separate from `runCommit` because there is usually no
       * commit to make by the time a user reaches for it.
       */
      const push = async (opts) => {
        const options = opts === undefined || opts === null ? {} : opts;
        const all = options.all === true;
        const cwd = all ? workspaceCwd() : sessionCwd();
        if (!cwd) return;
        await runRemote("push", all ? { cwd, all: true } : { cwd }, all);
      };

      const openRemoteMenu = (event, panel) => {
        if (!event) return;
        event.preventDefault();
        event.stopPropagation();
        const cur = dataBus.getSnapshot().menu;
        if (cur && cur.panel === panel) {
          setData({ menu: null });
          return;
        }
        const rect = event.currentTarget && event.currentTarget.getBoundingClientRect
          ? event.currentTarget.getBoundingClientRect()
          : { left: event.clientX || 0, bottom: event.clientY || 0 };
        setData({
          menu: {
            panel,
            x: rect.left,
            y: (rect.bottom || 0) + 4
          }
        });
      };

      const mergeRef = async (ref, repoPath) => {
        const cwd = repoPath || sessionCwd();
        if (!cwd || !ref) return;
        if (cwd !== dataBus.getSnapshot().repoPath) pinRepo(cwd);
        await runAction({
          path: MERGE_PATH,
          body: { cwd, ref },
          ok: "mergeOk",
          fail: "mergeFail",
          reloadOnFail: true,
          loadOpts: { repoPath: cwd }
        });
      };

      const openBranchMenu = (event, ref, current, kind, repoPath) => {
        if (!ref) return;
        event.preventDefault();
        event.stopPropagation();
        let x = Number(event.clientX) || 0;
        let y = Number(event.clientY) || 0;
        if (event.type !== "contextmenu") {
          const target = event.currentTarget;
          const rect = target && typeof target.getBoundingClientRect === "function" ? target.getBoundingClientRect() : null;
          if (rect !== null) { x = rect.left; y = rect.bottom + 2; }
        }
        setData({
          menu: {
            x,
            y,
            ref,
            kind: kind === "remote" ? "remote" : "local",
            current: current === true,
            repoPath: repoPath || sessionCwd()
          }
        });
      };

      let lastSessionKey = "";
      let selectionTimer = 0;
      const syncSession = () => {
        if (!uiBus.getSnapshot().visible) return;
        const session = currentSession();
        const key = session === null ? "" : (session.id + "\0" + (session.cwd || ""));
        // A different session/workspace needs the full load (its commit list is
        // unrelated to what is on screen).
        if (key !== lastSessionKey) {
          lastSessionKey = key;
          load({});
          return;
        }
        // Same workspace: only re-read the state. A commit made outside this
        // panel moves HEAD, and that is the one case worth re-fetching the
        // graph for — the periodic tick must not pull the whole log.
        const before = dataBus.getSnapshot();
        refreshStatus().then((data) => {
          if (data === null) return;
          const cur = dataBus.getSnapshot();
          const graphMoved = cur.hash !== before.hash ||
            (cur.local || []).length !== (before.local || []).length ||
            (cur.operation && cur.operation.kind) !== (before.operation && before.operation.kind);
          if (graphMoved) load({ quiet: true });
        });
      };

      const loadTags = async (repoPath) => {
        const session = currentSession();
        if (session === null || session.cwd === "") return;
        const gitPath = repoPath || sessionCwd();
        const before = dataBus.getSnapshot();
        try {
          const data = await postJson(TAGS_PATH, { cwd: gitPath });
          // Abort only when the workspace itself changed: tags for a
          // non-current repository should still land in `repoTrees`.
          const now = currentSession();
          const cur = dataBus.getSnapshot();
          if (now === null || now.id !== session.id || cur.sessionId !== before.sessionId || cur.workspace !== before.workspace) return;
          const tags = Array.isArray(data.tags) ? data.tags : [];
          const patch = withRepoTree(gitPath, { tags, tagsLoaded: true });
          if (cur.repoPath === gitPath || cur.cwd === gitPath) patch.tags = tags;
          setData(patch);
        } catch (err) {
          console.error("dsh-git-manager tags:", err);
        }
      };

      const selectedPaths = (snap) => Object.keys(snap.selected || {}).filter((p) => snap.selected[p]);
      const JUNK_NAMES = {
        ".DS_Store": 1, "Thumbs.db": 1, "ehthumbs.db": 1, "desktop.ini": 1,
        ".directory": 1, ".Spotlight-V100": 1, ".Trashes": 1,
        ".AppleDouble": 1, ".LSOverride": 1, "npm-debug.log": 1, "yarn-error.log": 1,
        "pnpm-debug.log": 1, ".eslintcache": 1
      };
      const JUNK_EXT = { pyc: 1, pyo: 1, pyd: 1, class: 1, swp: 1, swo: 1, tmp: 1 };
      const JUNK_DIR = { __pycache__: 1, ".pytest_cache": 1 };
      const isJunkPath = (path) => {
        const parts = String(path || "").split("/");
        for (let i = 0; i < parts.length; i++) {
          const name = parts[i];
          if (!name) continue;
          if (JUNK_NAMES[name] === 1 || JUNK_DIR[name] === 1) return true;
          if (name.charAt(0) === "." && name.slice(-4) === ".swp") return true;
          if (name.charAt(name.length - 1) === "~") return true;
          const dot = name.lastIndexOf(".");
          if (dot > 0 && JUNK_EXT[name.slice(dot + 1).toLowerCase()] === 1) return true;
        }
        return false;
      };

      /**
       * Normalize the host's file list into the commit window's shape.
       *
       * Tracked changes start checked. Untracked and unmerged files do not:
       * committing ticks `git add`, which would mark a conflict resolved.
       * The section headers start expanded.
       */
      const commitFilesFrom = (raw) => {
        const files = (Array.isArray(raw) ? raw : []).filter((f) => f && f.path && !isJunkPath(f.path));
        const selected = {};
        for (let i = 0; i < files.length; i++) {
          const xy = String(files[i].xy || "");
          // Untracked and unmerged paths stay unchecked. A commit `git add`s
          // every ticked path, which would mark a conflict resolved.
          if (xy === "??" || isUnmergedXY(xy)) continue;
          selected[files[i].path] = true;
        }
        return { files, selected, openDirs: { staged: true, changes: true, unversioned: true } };
      };

      const workingDetailFiles = (files) => (Array.isArray(files) ? files : []).map((f) => ({
        status: statusLetter(f.xy),
        path: f.path,
        orig: f.orig || ""
      }));

      /** Show the working tree in the detail column and clear stale preview. */
      const setWorkingDetail = (files, cwd) => {
        setData({
          selectedHash: "WORKING",
          selectedCommitRepo: cwd,
          detailOpenDirs: {},
          historyFile: "",
          diffPath: "",
          diffText: "",
          diffLoading: false,
          detail: {
            commit: { subject: t("dirty"), body: "", author: "", at: Math.floor(Date.now() / 1000), hash: "", short: "" },
            files: workingDetailFiles(files)
          }
        });
      };

      /**
       * After a reload that cleared the selection, put the working editor's
       * selection and detail back while its inline form is still active.
       */
      const ensureWorkingSelection = (files, cwd) => {
        const cur = dataBus.getSnapshot();
        if (cur.selectedHash === "WORKING" && cur.selectedCommitRepo === cwd && cur.detail) return;
        setData({
          selectedHash: "WORKING",
          selectedCommitRepo: cwd,
          detail: {
            commit: { subject: t("dirty"), body: "", author: "", at: Math.floor(Date.now() / 1000), hash: "", short: "" },
            files: workingDetailFiles(files)
          }
        });
      };

      const sameSelection = (a, b) => {
        const left = Object.keys(a || {}).filter((k) => a[k] === true);
        const right = Object.keys(b || {}).filter((k) => b[k] === true);
        if (left.length !== right.length) return false;
        for (let i = 0; i < left.length; i++) if (b[left[i]] !== true) return false;
        return true;
      };

      /**
       * Fold a fresh `git status` file list into the inline working editor's
       * list, keeping each file's checkbox and directory folds as the user
       * left them. Skips the write when nothing moved so the poll stays quiet.
       */
      const syncWorkingFromData = (files, cwd) => {
        const cur = commitBus.getSnapshot();
        if (cur.open !== true || cur.busy === true) return;
        if (cwd && cur.cwd && normPath(cur.cwd) !== normPath(cwd)) return;
        const parsed = commitFilesFrom(Array.isArray(files) ? files : []);
        const selected = {};
        for (let i = 0; i < parsed.files.length; i++) {
          const p = parsed.files[i].path;
          selected[p] = Object.prototype.hasOwnProperty.call(cur.selected || {}, p)
            ? cur.selected[p] === true
            : parsed.selected[p] === true;
        }
        if (sameFileList(cur.files, parsed.files) && sameSelection(cur.selected, selected)) return;
        commitBus.set({
          ...cur,
          files: parsed.files,
          selected,
          openDirs: { ...parsed.openDirs, ...(cur.openDirs || {}) }
        });
      };

      /**
       * Bind the inline working-changes editor to the panel's current repo.
       * With the repo state already loaded it fills the form instantly from
       * `data.files`; a cold panel fetches `/state` first.
       */
      const activateWorking = (cwd) => {
        const session = currentSession();
        if (session === null || session.cwd === "") return false;
        const data = dataBus.getSnapshot();
        const gitPath = cwd || data.repoPath || sessionCwd() || session.cwd;
        const cur = commitBus.getSnapshot();
        const sameContext = cur.sessionId === String(session.id ?? "")
          && cur.workspace === session.cwd
          && cur.cwd === gitPath
          && Array.isArray(cur.files);
        const base = { open: true, sessionId: String(session.id ?? ""), workspace: session.cwd, cwd: gitPath };
        // A commit or message generation already in flight keeps its busy /
        // generating state when the working row is clicked again.
        if (sameContext && cur.open === true && (cur.busy === true || cur.generating === true)) return true;
        const ready = data.repo === true && Array.isArray(data.files)
          && (!data.repoPath || normPath(data.repoPath) === normPath(gitPath));
        if (ready) {
          const parsed = commitFilesFrom(data.files);
          const selected = {};
          for (let i = 0; i < parsed.files.length; i++) {
            const p = parsed.files[i].path;
            selected[p] = sameContext && Object.prototype.hasOwnProperty.call(cur.selected || {}, p)
              ? cur.selected[p] === true
              : parsed.selected[p] === true;
          }
          commitBus.set({
            ...cur,
            ...base,
            files: parsed.files,
            selected,
            openDirs: sameContext ? { ...parsed.openDirs, ...(cur.openDirs || {}) } : parsed.openDirs,
            message: sameContext ? String(cur.message || "") : "",
            busy: false,
            generating: false,
            status: "",
            bad: false,
            menu: null
          });
          return true;
        }
        commitBus.set({
          ...cur,
          ...base,
          files: [],
          selected: {},
          openDirs: { staged: true, changes: true, unversioned: true },
          message: sameContext ? String(cur.message || "") : "",
          busy: true,
          generating: false,
          status: t("loading"),
          bad: false,
          menu: null
        });
        const seq = ++commitOpenSeq;
        postJson(STATE_PATH, { cwd: gitPath }).then((state) => {
          const now = commitBus.getSnapshot();
          if (seq !== commitOpenSeq || now.open !== true || now.cwd !== gitPath) return;
          const parsed = commitFilesFrom(state && Array.isArray(state.files) ? state.files : []);
          const selected = {};
          for (let i = 0; i < parsed.files.length; i++) {
            const p = parsed.files[i].path;
            selected[p] = Object.prototype.hasOwnProperty.call(now.selected || {}, p)
              ? now.selected[p] === true
              : parsed.selected[p] === true;
          }
          commitBus.set({
            ...now,
            files: parsed.files,
            selected,
            openDirs: { ...parsed.openDirs, ...(now.openDirs || {}) },
            busy: false,
            status: "",
            bad: false
          });
        }).catch((err) => {
          const now = commitBus.getSnapshot();
          if (seq !== commitOpenSeq || now.open !== true || now.cwd !== gitPath) return;
          commitBus.set({ ...now, busy: false, status: err && err.message ? String(err.message) : t("commitFail"), bad: true });
        });
        return true;
      };

      const focusCommitMessage = () => {
        const input = document.querySelector(".dgit-detail-work .dgit-cmsg") || document.querySelector(".dgit-cmsg");
        if (input && typeof input.focus === "function") { try { input.focus(); } catch {} }
      };

      /**
       * Open the working-changes editor inline: select the uncommitted
       * changes row in the log and focus its message box. There is no
       * separate commit window any more.
       */
      const openCommit = async () => {
        const session = currentSession();
        if (session === null || session.cwd === "") {
          showToast(t(session === null ? "noSession" : "noWorkspace"), true);
          return;
        }
        enterGitFullscreen();
        const before = dataBus.getSnapshot();
        if (before.repo !== true || before.sessionId !== session.id) {
          await load({});
        }
        const snap = dataBus.getSnapshot();
        const cwd = snap.repoPath || snap.selectedCommitRepo || sessionCwd() || session.cwd;
        if (snap.selectedHash !== "WORKING" || commitBus.getSnapshot().open !== true) {
          await loadDetail("WORKING", cwd);
        } else {
          activateWorking(cwd);
        }
        if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(focusCommitMessage);
        else window.setTimeout(focusCommitMessage, 0);
      };

      // A reload for a cwd the dialog no longer shows must drop `busy`.
      // Otherwise stage / commit / rollback stay disabled with nothing left
      // to clear the flag.
      const abandonCommitBusy = (cwd) => {
        const cur = commitBus.getSnapshot();
        if (cur.open !== true || cur.busy !== true || cur.cwd === cwd) return;
        commitBus.set({ ...cur, busy: false });
      };

      const reloadCommitFiles = async (cwd, patch, refreshDiff) => {
        try {
          const data = await postJson(STATE_PATH, { cwd });
          const snap = commitBus.getSnapshot();
          if (snap.open !== true || snap.cwd !== cwd) {
            abandonCommitBusy(cwd);
            return;
          }
          const { files, selected, openDirs } = commitFilesFrom(data.files);
          const next = {};
          for (let i = 0; i < files.length; i++) {
            const path = files[i].path;
            const keep = Object.prototype.hasOwnProperty.call(snap.selected || {}, path) ? snap.selected[path] : selected[path];
            next[path] = keep === true;
          }
          commitBus.set({
            ...snap,
            files,
            selected: next,
            openDirs: { ...openDirs, ...(snap.openDirs || {}) },
            busy: false,
            menu: null,
            ...(patch || {})
          });
        } catch (err) {
          const cur = commitBus.getSnapshot();
          if (cur.open !== true || cur.cwd !== cwd) {
            abandonCommitBusy(cwd);
            return;
          }
          commitBus.set({
            ...cur,
            busy: false,
            menu: null,
            status: err && err.message ? String(err.message) : t("rollbackFail"),
            bad: true
          });
        }
      };

      const rollbackFiles = async (paths) => {
        const snap = commitBus.getSnapshot();
        const cwd = commitCwd();
        if (!cwd) return;
        const list = [];
        const seen = new Set();
        for (let i = 0; i < (paths || []).length; i++) {
          const p = paths[i];
          if (typeof p !== "string" || p === "" || seen.has(p)) continue;
          seen.add(p);
          list.push(p);
        }
        if (list.length === 0) return;
        const byPath = new Map();
        for (let i = 0; i < (snap.files || []).length; i++) byPath.set(snap.files[i].path, snap.files[i]);
        const onlyUntracked = list.every((p) => {
          const file = byPath.get(p);
          return file !== undefined && String(file.xy || "") === "??";
        });
        const label = list.length === 1 ? baseNameOf(list[0]) : "";
        // Only an all-untracked set is really a deletion; a mixed set is a
        // rollback that happens to remove some files, so it keeps the generic
        // "cannot be recovered" wording.
        const msg = onlyUntracked && list.length === 1
          ? t("rollbackUntrackedConfirm").replace("{name}", label)
          : list.length === 1
            ? t("rollbackConfirm").replace("{name}", label)
            : t("rollbackConfirmMany").replace("{n}", String(list.length));
        const ok = await askConfirm({ title: t("rollbackTitle"), message: msg, confirmLabel: t("rollbackTitle"), danger: true });
        if (!ok) { commitBus.set({ ...commitBus.getSnapshot(), menu: null }); return; }
        commitBus.set({ ...commitBus.getSnapshot(), menu: null, busy: true, status: t("rollingBack"), bad: false });
        try {
          const data = await postJson(ROLLBACK_PATH, { cwd, paths: list });
          if (data && data.ok === false) {
            // Keep the failure visible in the footer: the reload must not clear
            // it, or the user would only see the toast-less silence.
            await reloadCommitFiles(cwd, {
              status: rollbackErrorText(data.error),
              bad: true
            });
            return;
          }
          const n = Array.isArray(data && data.rolledBack) ? data.rolledBack.length : list.length;
          showToast(n === 1 ? t("rollbackOkOne").replace("{name}", baseNameOf(list[0])) : t("rollbackOk").replace("{n}", String(n)));
          await reloadCommitFiles(cwd, { status: "", bad: false });
          if (uiBus.getSnapshot().visible) load({ quiet: true });
        } catch (err) {
          await reloadCommitFiles(cwd, {
            status: err && err.message ? String(err.message) : t("rollbackFail"),
            bad: true
          });
        }
      };

      // `git add` the paths, then reload. A file that was untracked or only
      // edited in the worktree moves into the 待提交 section and stays checked.
      const stageFiles = async (paths) => {
        const snap = commitBus.getSnapshot();
        const cwd = commitCwd();
        if (!cwd) return;
        const list = [];
        const seen = new Set();
        for (let i = 0; i < (paths || []).length; i++) {
          const p = paths[i];
          if (typeof p !== "string" || p === "" || seen.has(p)) continue;
          seen.add(p);
          list.push(p);
        }
        if (list.length === 0) return;
        commitBus.set({ ...commitBus.getSnapshot(), menu: null, busy: true, status: "", bad: false });
        try {
          const data = await postJson(STAGE_PATH, { cwd, paths: list });
          if (data && data.ok === false) {
            await reloadCommitFiles(cwd, { status: data.error || t("stageFail"), bad: true });
            return;
          }
          await reloadCommitFiles(cwd, { status: "", bad: false });
          const cur = commitBus.getSnapshot();
          if (cur.open !== true || cur.cwd !== cwd) {
            abandonCommitBusy(cwd);
            return;
          }
          const selected = { ...cur.selected };
          for (let i = 0; i < list.length; i++) selected[list[i]] = true;
          commitBus.set({ ...cur, selected });
          showToast(t("stageOk"));
          if (uiBus.getSnapshot().visible) load({ quiet: true });
        } catch (err) {
          await reloadCommitFiles(cwd, {
            status: err && err.message ? String(err.message) : t("stageFail"),
            bad: true
          });
        }
      };

      /**
       * Turn a host rollback error into text the user can act on.
       *
       * `path-is-directory:` is the data-loss guard: a tracked file was replaced
       * by a directory holding untracked files, and restoring it would delete
       * them. That detail is worth spelling out rather than showing the raw code.
       */
      const rollbackErrorText = (error) => {
        const raw = error ? String(error) : "";
        const marker = "path-is-directory:";
        if (raw.indexOf(marker) === 0) {
          return t("rollbackDirBlocked").replace("{name}", raw.slice(marker.length));
        }
        return raw || t("rollbackFail");
      };


      // -------------------------------------------------------------------
      // Changed-file tree shared by the inline working editor and the log
      // detail pane.
      //
      // Files are nested under their directories, the way the change list
      // reads in IDEA: a directory row groups everything below it (and in the
      // working editor carries one checkbox for its subtree). A chain of
      // single-child directories collapses into one row ("src/main/java") so
      // a deep path does not spend the column on levels that hold nothing but
      // the next level.
      //
      // The draw order is part of the contract: the arrow-key stepper and the
      // preview's next/previous buttons walk this tree, so "next file" always
      // means the next row on screen.
      // -------------------------------------------------------------------
      const treeLabelOrder = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" });

      /** Path → `{ name, path, dirs: Map, files: [] }`, root first. */
      const buildCommitTree = (list) => {
        const root = { name: "", path: "", dirs: new Map(), files: [] };
        for (let i = 0; i < list.length; i++) {
          const file = list[i];
          if (!file || typeof file.path !== "string" || file.path === "") continue;
          const parts = file.path.split("/");
          parts.pop();
          let node = root;
          for (let p = 0; p < parts.length; p++) {
            let next = node.dirs.get(parts[p]);
            if (next === undefined) {
              next = {
                name: parts[p],
                path: node.path === "" ? parts[p] : node.path + "/" + parts[p],
                dirs: new Map(),
                files: []
              };
              node.dirs.set(parts[p], next);
            }
            node = next;
          }
          node.files.push(file);
        }
        return root;
      };

      /** One row per directory, empty single-child levels folded into the label. */
      const commitTreeDirs = (node) => {
        const rows = [];
        for (const child of node.dirs.values()) {
          let cur = child;
          let label = child.name;
          while (cur.files.length === 0 && cur.dirs.size === 1) {
            const only = cur.dirs.values().next().value;
            label = label + "/" + only.name;
            cur = only;
          }
          rows.push({ label, node: cur });
        }
        rows.sort((a, b) => treeLabelOrder(a.label, b.label));
        return rows;
      };

      const commitTreeFiles = (node) => node.files.slice().sort((a, b) => treeLabelOrder(String(a.path), String(b.path)));

      const commitTreePaths = (node) => {
        const out = [];
        const walk = (n) => {
          const dirs = commitTreeDirs(n);
          for (let i = 0; i < dirs.length; i++) walk(dirs[i].node);
          const files = commitTreeFiles(n);
          for (let i = 0; i < files.length; i++) out.push(files[i].path);
        };
        walk(node);
        return out;
      };

      /**
       * The commit window's file rows in draw order — tracked changes first,
       * then untracked files, each in the order the list renders them: by path
       * while the list is flat, in tree order while it is grouped. The
       * arrow-key stepper and the footer buttons both walk this list so "next
       * file" always matches what is on screen.
       */
      const commitOrderedPaths = (snap) => {
        const staged = [];
        const changed = [];
        const extra = [];
        for (let i = 0; i < (snap.files || []).length; i++) {
          const f = snap.files[i];
          if (!f || !f.path) continue;
          if (String(f.xy || "") === "??") extra.push(f);
          else if (indexStaged(f.xy)) staged.push(f);
          else changed.push(f);
        }
        const bin = (list) => {
          if (uiBus.getSnapshot().commitGrouped === true) return commitTreePaths(buildCommitTree(list));
          return list
            .slice()
            .sort((a, b) => String(a.path).localeCompare(String(b.path)))
            .map((f) => f.path);
        };
        return bin(staged).concat(bin(changed), bin(extra));
      };

      /**
       * Ask the host for a commit message and stream it into the box.
       *
       * The message is only a suggestion: it lands in the editable textarea, so
       * a generated line the user dislikes costs nothing but a keystroke. The
       * host reads the staged diff when there is one and the worktree diff
       * otherwise, so this never depends on the checkbox selection.
       */
      const generateMessage = async () => {
        const snap = commitBus.getSnapshot();
        if (!snap.open || snap.busy || snap.generating) return;
        const session = currentSession();
        const cwd = commitCwd();
        if (!cwd) return;
        // Each click owns a sequence number: a later click, or closing the
        // window, retires this run so a slow reply cannot overwrite newer text.
        const seq = ++genSeq;
        if (genController !== null) {
          try { genController.abort(); } catch {}
        }
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        genController = controller;
        const stale = () => seq !== genSeq || !commitBus.getSnapshot().open || commitBus.getSnapshot().cwd !== cwd;
        // The button itself carries the progress label, so the status slot is
        // cleared rather than repeating the same words beside it.
        commitBus.set({ ...snap, generating: true, status: "", bad: false, message: "" });
        const fail = (detail) => {
          if (stale()) return;
          const err = String(detail || "");
          commitBus.set({
            ...commitBus.getSnapshot(),
            generating: false,
            message: snap.message,
            status: err === "no-changes" ? t("genNoChanges") : (err || t("genFail")),
            bad: true
          });
        };
        try {
          const response = await fetch(new URL(MESSAGE_PATH, originOf()), {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/x-ndjson" },
            credentials: "include",
            ...(controller !== null ? { signal: controller.signal } : {}),
            body: JSON.stringify({ cwd, lang: langBus.getSnapshot(), sessionId: session && session.id ? String(session.id) : "" })
          });
          if (!response.ok || response.body === null) {
            let detail = "HTTP " + response.status;
            try {
              const data = await response.json();
              if (data && data.error) detail = String(data.error);
            } catch {}
            fail(detail);
            return;
          }
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let streamed = "";
          let terminal = null;
          const consumeLine = (raw) => {
            const line = raw.trim();
            if (line === "") return;
            let row = null;
            try { row = JSON.parse(line); } catch { return; }
            if (row && typeof row.delta === "string" && row.delta !== "") {
              streamed += row.delta;
              if (!stale()) commitBus.set({ ...commitBus.getSnapshot(), message: streamed });
            } else if (row && typeof row === "object" && ("ok" in row || "error" in row || "message" in row)) {
              terminal = row;
            }
          };
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (stale()) {
              try { await reader.cancel(); } catch {}
              return;
            }
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();
            for (let i = 0; i < lines.length; i++) consumeLine(lines[i]);
          }
          buffer += decoder.decode();
          if (buffer.trim() !== "") consumeLine(buffer);
          if (stale()) return;
          if (terminal === null) { fail(streamed === "" ? "" : "incomplete-response"); return; }
          if (terminal.ok === false) { fail(terminal.error ? String(terminal.error) : ""); return; }
          const finalText = typeof terminal.message === "string" && terminal.message !== "" ? terminal.message : streamed;
          commitBus.set({ ...commitBus.getSnapshot(), generating: false, message: finalText, status: "", bad: false });
          showToast(t("genOk"));
        } catch (err) {
          fail(err && err.message ? String(err.message) : "");
        } finally {
          if (genController === controller) genController = null;
        }
      };

      const runCommit = async (alsoPush) => {
        const snap = commitBus.getSnapshot();
        if (!snap.open || snap.busy || snap.generating) return;
        const cwd = commitCwd();
        if (!cwd) return;
        const paths = selectedPaths(snap);
        if (paths.length === 0) {
          commitBus.set({ ...snap, status: t("noFiles"), bad: true });
          return;
        }
        // A commit always needs text in the box before anything else runs.
        if (String(snap.message || "").trim() === "") {
          commitBus.set({ ...snap, status: t("noMessage"), bad: true });
          return;
        }
        const startSession = dataBus.getSnapshot().sessionId;
        const stillSameCommit = () => dataBus.getSnapshot().sessionId === startSession && commitBus.getSnapshot().cwd === cwd;
        commitBus.set({ ...snap, busy: true, status: t("committing"), bad: false });
        try {
          const data = await postJson(COMMIT_PATH, { cwd, message: snap.message, paths });
          if (!stillSameCommit()) return;
          if (data && data.ok === false) {
            commitBus.set({ ...commitBus.getSnapshot(), busy: false, status: data.error ? String(data.error) : t("commitFail"), bad: true });
            return;
          }
          if (alsoPush) {
            const repoName = repoNameOf(cwd);
            commitBus.set({ ...commitBus.getSnapshot(), status: repoName ? t("pushingRepo", { name: repoName }) : t("pushing") });
            const pushed = await postJson(PUSH_PATH, { cwd });
            if (!stillSameCommit()) return;
            if (pushed && pushed.ok === false) {
              const err = errorText(pushed.error, "pushFail");
              commitBus.set({ ...commitBus.getSnapshot(), busy: false, status: repoName ? t("pushFailRepo", { name: repoName, error: err }) : err, bad: true });
              if (uiBus.getSnapshot().visible) load({});
              return;
            }
            showToast(repoName ? t("pushOkRepo", { name: repoName }) : t("pushOk"));
          } else showToast(t("commitOk"));
          const after = commitBus.getSnapshot();
          commitBus.set({ ...after, open: false, busy: false, generating: false, status: "", message: "", selected: {}, menu: null });
          setData({
            selectedHash: "",
            selectedCommitRepo: "",
            detail: null,
            detailOpenDirs: {},
            historyFile: "",
            diffPath: "",
            diffText: "",
            diffLoading: false,
            sourceView: null
          });
          if (uiBus.getSnapshot().visible) load({});
        } catch (err) {
          if (!stillSameCommit()) return;
          commitBus.set({ ...commitBus.getSnapshot(), busy: false, status: err && err.message ? String(err.message) : t("commitFail"), bad: true });
        }
      };

      // Upstream counts painted on the branch rows — for one repository at a
      // time, so a refresh rewrites only the rows of the repo it read. Keyed by
      // path: { hash, root, counts }.
      let countsTimer = 0;
      let countsSeq = 0;
      const loadRepoCounts = (path, hash, root) => {
        if (countsTimer !== 0) window.clearTimeout(countsTimer);
        countsTimer = window.setTimeout(() => {
          countsTimer = 0;
          if (!path || !hash) return;
          const seq = ++countsSeq;
          postJson(COUNT_PATH, { cwd: path, root }).then((data) => {
            if (seq !== countsSeq) return;
            const cur = dataBus.getSnapshot();
            if (cur.sessionId === "") return;
            const all = cur.repoCounts || {};
            const counts = data && typeof data === "object" && data.ok === false ? {} : (data || {});
            const patch = withCountsEntry(all, path, counts, hash);
            if (patch !== null) setData({ repoCounts: patch });
          }).catch(() => {});
        }, 220);
      };
      /** Replace one repository's counts, keeping the map when nothing moved. */
      const withCountsEntry = (all, path, counts, hash) => {
        const prev = all[path];
        if (prev && prev.hash === hash && JSON.stringify(prev.counts) === JSON.stringify(counts)) return null;
        return { ...all, [path]: { hash, counts } };
      };

      /**
       * Install the "the current session changed" wake-up.
       *
       * Both sources are subscribed, because either can move the selection: the
       * `uiSession` binding is the selection signal itself, while the list store
       * also carries the row's `cwd` and its `mainView` retention (the fallback
       * path). Watching only the list missed a selection that did not change any
       * row, and watching only `uiSession` missed a workspace change.
       *
       * Read through injections rather than once at apply time: neither provider
       * is in this plugin's inject list, so either can arrive after this apply
       * runs. Reading them eagerly left the stores unwatched and the panel blank
       * until the 15s poll — `syncSession` right below only sees an empty list
       * and does nothing.
       */
      // The list store notifies for far more than "the current session changed"
      // (any title, model, or cwd edit) and `syncSession` costs a `/state` round
      // trip, so both subscriptions share one memo of the pair acted on: a change
      // that lands on both sources refreshes once, not twice.
      let lastSelectionKey = null;
      const onSelectionMaybeChanged = () => {
        let key = null;
        try {
          const sessions = sessionsService();
          const snap = sessions === undefined || sessions.list === undefined ? undefined : sessions.list.getSnapshot();
          const id = uiSessionId() ?? (snap === undefined || snap === null ? undefined : mainSessionId(snap));
          const row = snap === undefined || snap === null || snap.byId === undefined || id === undefined ? undefined : snap.byId[id];
          key = String(id) + "\0" + String(row && row.cwd);
        } catch {}
        if (key === lastSelectionKey) return;
        lastSelectionKey = key;
        if (selectionTimer !== 0) window.clearTimeout(selectionTimer);
        // A closed dock has nothing to refresh. Skipping the timer keeps a fast
        // session switch off the git path entirely — `load` is discover + status
        // + log, and those share the process that is opening the session.
        // `gitVisible` / `markVisible` are defined later in this apply; the
        // timeout runs after both exist. A synchronous call here would hit them
        // before initialization when the subscription fires during apply.
        if (dockBus.getSnapshot().open !== true) return;
        selectionTimer = window.setTimeout(() => {
          selectionTimer = 0;
          const showing = gitVisible();
          if (uiBus.getSnapshot().visible !== showing) markVisible(showing);
          if (!showing) return;
          syncSession();
        }, 200);
      };
      const watchSelection = (scopeCtx, source) => {
        if (source === undefined || typeof source.subscribe !== "function") return;
        scopeCtx.effect(() => {
          const stop = source.subscribe(onSelectionMaybeChanged);
          return typeof stop === "function" ? stop : undefined;
        });
      };
      ctx.inject(["uiSession"], (uiCtx) => {
        const ui = uiCtx.uiSession;
        watchSelection(uiCtx, ui === undefined || ui.adapter === undefined ? undefined : ui.adapter.current);
      });
      ctx.inject(["sessions"], (sessionsCtx) => {
        const sessions = sessionsCtx.sessions;
        watchSelection(sessionsCtx, sessions === undefined ? undefined : sessions.list);
      });
      syncSession();

      const useBus = (bus) => {
        const [value, setValue] = React.useState(bus.getSnapshot);
        React.useEffect(() => {
          const update = () => setValue(bus.getSnapshot());
          update();
          return bus.subscribe(update);
        }, [bus]);
        return value;
      };

      function IconSearch() {
        return React.createElement("svg", { width: 13, height: 13, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
          React.createElement("circle", { cx: 7, cy: 7, r: 4.2, stroke: "currentColor", strokeWidth: 1.4 }),
          React.createElement("path", { d: "M10.2 10.2L13 13", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" })
        );
      }
      function IconRefresh() {
        return React.createElement("svg", { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
          React.createElement("path", { d: "M13 8a5 5 0 1 1-1.3-3.4", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" }),
          React.createElement("path", { d: "M13 3.5V6h-2.5", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" })
        );
      }
      function IconCommit() {
        return React.createElement("svg", { width: 13, height: 13, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
          React.createElement("circle", { cx: 8, cy: 8, r: 2.6, stroke: "currentColor", strokeWidth: 1.4 }),
          React.createElement("path", { d: "M2 8h3.4M10.6 8H14", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" })
        );
      }
      function IconCherry() {
        return React.createElement("svg", { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
          React.createElement("path", { d: "M8 7.2C8 7.2 9.6 3.2 12.4 2.4", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" }),
          React.createElement("path", { d: "M8 7.2C8 7.2 6.2 3.6 3.6 3", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" }),
          React.createElement("circle", { cx: 5.2, cy: 11, r: 2.4, fill: "currentColor" }),
          React.createElement("circle", { cx: 10.4, cy: 10.4, r: 2.4, fill: "currentColor" })
        );
      }
      function IconChev({ up }) {
        return React.createElement("svg", { width: 12, height: 12, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
          React.createElement("path", { d: up ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" })
        );
      }
      function IconCross() {
        return React.createElement("svg", { width: 11, height: 11, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
          React.createElement("path", { d: "M4.5 4.5l7 7M11.5 4.5l-7 7", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" })
        );
      }
      function IconPlus() {
        return React.createElement("svg", { width: 11, height: 11, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
          React.createElement("path", { d: "M8 3.5v9M3.5 8h9", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" })
        );
      }

      function BranchRow({ name, current, selected, onSelect, onCheckout, onMenu, title, depth, shown, counts }) {
        const row = React.createElement("button", {
          type: "button",
          className: "dgit-brow",
          // Which repository's tracking counts this row belongs to: the row
          // only carries counts for its own repository, so a poll for another
          // repo cannot rewrite it.
          "data-shown": shown === "" || shown === undefined ? undefined : shown,
          "data-on": selected ? "true" : "false",
          "data-current": current ? "true" : "false",
          "data-depth": depth ? String(depth) : undefined,
          title: title || t("doubleCheckout"),
          onClick: onSelect,
          onDoubleClick: onCheckout,
          onContextMenu: onMenu
        },
          React.createElement("span", { className: "dgit-dot", style: current ? undefined : { background: "#6d7684" } }),
          React.createElement("span", { className: "dgit-bname" }, name),
          counts ? React.createElement("span", { className: "dgit-bcounts" },
            counts.ahead > 0 ? React.createElement("span", { key: "a", className: "dgit-bc", "data-k": "a" }, "↑" + counts.ahead) : null,
            counts.behind > 0 ? React.createElement("span", { key: "b", className: "dgit-bc", "data-k": "b" }, "↓" + counts.behind) : null
          ) : null
        );
        if (typeof onMenu !== "function") return row;
        return React.createElement("div", { className: "dgit-bitem" },
          row,
          React.createElement("button", {
            type: "button",
            className: "dgit-bmore",
            title: t("moreActions"),
            "aria-label": t("moreActions"),
            onClick: onMenu
          }, "⋯")
        );
      }

      /**
       * A unified diff that also tracks *where* the reader is.
       *
       * The jump chord needs a line, not just a file. The hunk around the
       * viewport centre is the one the reader is looking at, so its first
       * changed line is published into `jumpRef` — on every new diff and on
       * every scroll — and the F4 handlers read it when the key fires.
       */
      function DiffView({ text, loading, jumpRef, viewKey }) {
        const preRef = React.useRef(null);
        const geoRef = React.useRef(null);
        const frameRef = React.useRef(0);
        const raw = String(text || "");

        // Row at the viewport centre. Every row is one unwrapped line, so the
        // height is uniform and the row is plain arithmetic — no per-row
        // measurement, which matters on diffs with thousands of spans.
        const visibleRow = () => {
          const el = preRef.current;
          if (!el) return 0;
          const lh = parseFloat(window.getComputedStyle(el).lineHeight);
          if (!Number.isFinite(lh) || lh <= 0) return 0;
          // `.dgit-diff` pads 6px above the first row.
          return Math.max(0, Math.floor((el.scrollTop + el.clientHeight / 2 - 6) / lh));
        };
        const publish = () => {
          if (jumpRef === undefined || jumpRef === null) return;
          const geo = geoRef.current;
          jumpRef.current = geo === null ? 0 : diffLineAt(geo.hunks, visibleRow());
        };

        React.useEffect(() => {
          geoRef.current = loading ? null : diffGeometry(raw);
          publish();
        }, [raw, loading]);
        // A newly arrived diff starts at the top; reusing the <pre> across
        // files would otherwise flash the previous file's scroll offset.
        React.useEffect(() => {
          if (!loading && preRef.current !== null) preRef.current.scrollTop = 0;
        }, [viewKey, raw, loading]);
        React.useEffect(() => () => {
          if (frameRef.current !== 0) {
            try { window.cancelAnimationFrame(frameRef.current); } catch {}
            frameRef.current = 0;
          }
        }, []);

        const onScroll = () => {
          if (typeof window.requestAnimationFrame !== "function") { publish(); return; }
          if (frameRef.current !== 0) return;
          frameRef.current = window.requestAnimationFrame(() => {
            frameRef.current = 0;
            publish();
          });
        };

        // While the next file's diff is in flight the previous one stays
        // mounted (dimmed via data-loading) instead of flashing a blank
        // "loading" placeholder and rebuilding the pane each step.
        if (loading && raw.trim() === "") return React.createElement("div", { className: "dgit-diff" }, t("loading"));
        if (!loading && raw.trim() === "") return React.createElement("div", { className: "dgit-diff" }, t("noDiff"));
        const loadingAttr = loading ? "true" : undefined;
        const lines = raw.replace(/\n$/, "").split("\n");
        // Huge diffs skip per-line vnodes; coloring is not worth thousands of nodes.
        if (lines.length > 800) {
          return React.createElement("pre", { ref: preRef, onScroll, "data-loading": loadingAttr, className: "dgit-diff dgit-diffplain" }, raw);
        }
        return React.createElement("pre", { ref: preRef, onScroll, "data-loading": loadingAttr, className: "dgit-diff" },
          lines.map((line, i) => {
            let k = " ";
            if (line.indexOf("+++") === 0 || line.indexOf("---") === 0 || line.indexOf("diff ") === 0 || line.indexOf("index ") === 0) k = "h";
            else if (line.indexOf("@@") === 0) k = "@";
            else if (line.charAt(0) === "+") k = "+";
            else if (line.charAt(0) === "-") k = "-";
            return React.createElement("span", { key: i, className: "dgit-dl", "data-k": k }, line === "" ? "\n" : line + "\n");
          })
        );
      }

      /**
       * Plain source file shown in the bottom pane when F4 is pressed on a
       * diff. Renders numbered lines with the target line highlighted; huge
       * files fall back to a single pre block so the DOM stays small.
       */
      function SourceView({ view }) {
        const boxRef = React.useRef(null);
        const text = String(view.text || "");
        const lines = text === "" ? [] : text.replace(/\n$/, "").split("\n");
        const many = lines.length > 3000;
        React.useEffect(() => {
          const el = boxRef.current;
          if (!el || view.loading || view.error || view.binary || text === "") return;
          const target = Math.max(1, Math.min(lines.length, view.line || 1));
          const rows = el.querySelectorAll(".dgit-srow");
          if (rows.length > 0) {
            const row = rows[target - 1];
            if (!row) return;
            const delta = row.getBoundingClientRect().top - el.getBoundingClientRect().top;
            el.scrollTop = Math.max(0, el.scrollTop + delta - el.clientHeight * 0.3);
            return;
          }
          const lh = parseFloat(window.getComputedStyle(el).lineHeight) || 16;
          el.scrollTop = Math.max(0, (target - 1) * lh + 6 - el.clientHeight * 0.3);
        }, [view.path, view.text, view.line, view.loading]);
        if (view.loading) return React.createElement("div", { className: "dgit-diff dgit-diffplain dgit-source" }, t("sourceLoading"));
        if (view.error) return React.createElement("div", { className: "dgit-diff dgit-diffplain dgit-source" }, view.error);
        if (view.binary) return React.createElement("div", { className: "dgit-diff dgit-diffplain dgit-source" }, t("sourceBinary"));
        if (many) {
          const numbered = lines.map((line, i) => String(i + 1).padStart(5, " ") + "  " + line).join("\n");
          return React.createElement("pre", { ref: boxRef, className: "dgit-diff dgit-diffplain dgit-source" }, numbered);
        }
        return React.createElement("div", { ref: boxRef, className: "dgit-diff dgit-source" },
          lines.map((line, i) => React.createElement("div", {
            key: i,
            className: "dgit-srow",
            "data-hit": (view.line || 0) === i + 1 ? "true" : undefined
          },
            React.createElement("span", { className: "dgit-snum" }, String(i + 1)),
            React.createElement("span", { className: "dgit-stxt" }, line === "" ? " " : line)
          ))
        );
      }

      function fileStatus(xy) {
        const s = String(xy || "  ");
        if (s === "??") return "untracked";
        if (s.indexOf("D") >= 0) return "del";
        if (s.indexOf("A") >= 0 || s.indexOf("?") >= 0) return "add";
        return "mod";
      }

      // Porcelain v2 writes "." where v1 writes a space. Unmerged codes are not
      // a staged index: `git add` on them marks the conflict resolved.
      function isUnmergedXY(xy) {
        const s = String(xy || "");
        return s === "DD" || s === "AU" || s === "UD" || s === "UA" || s === "DU" || s === "AA" || s === "UU";
      }

      function xyUnmodified(ch) {
        return ch === " " || ch === "." || ch === "?" || ch === "";
      }

      // Prefer the worktree column when modified, then the index column
      // (porcelain v2 writes "." for an unmodified side), else "M".
      function statusLetter(xy) {
        const s = String(xy || "");
        if (s === "??") return "?";
        const work = s.length > 1 ? s.charAt(1) : "";
        if (!xyUnmodified(work)) return work;
        const idx = s.length > 0 ? s.charAt(0) : "";
        if (!xyUnmodified(idx)) return idx;
        return "M";
      }

      // Index column is staged only when it carries a real change mark.
      function indexStaged(xy) {
        const s = String(xy || "  ");
        if (s === "??" || isUnmergedXY(s)) return false;
        return !xyUnmodified(s.charAt(0));
      }

      // Untracked files, and tracked edits that are still only in the worktree,
      // are not in 待提交 until `git add`. Unmerged paths are not offered that.
      function fileNeedsStage(file) {
        if (!file) return false;
        const xy = String(file.xy || "  ");
        if (xy === "??") return true;
        if (isUnmergedXY(xy)) return false;
        const work = xy.length > 1 ? xy.charAt(1) : " ";
        return !xyUnmodified(work);
      }

      /** Directory portion of a repo-relative path, "" for a root-level file. */
      function dirOf(path) {
        const normalized = String(path || "");
        const slash = normalized.lastIndexOf("/");
        return slash < 0 ? "" : normalized.slice(0, slash);
      }

      function baseNameOf(path) {
        const normalized = String(path || "");
        const slash = normalized.lastIndexOf("/");
        return slash < 0 ? normalized : normalized.slice(slash + 1);
      }

      /** The commit list's view switch: three flat lines, or an indented tree. */
      function ViewGlyph(props) {
        const d = props.grouped
          ? "M3 4h10M6 8h7M9 12h4"
          : "M3 4h10M3 8h10M3 12h10";
        return React.createElement("svg", {
          width: 15,
          height: 15,
          viewBox: "0 0 16 16",
          fill: "none",
          "aria-hidden": "true"
        }, React.createElement("path", {
          d: d,
          stroke: "currentColor",
          "stroke-width": 1.4,
          "stroke-linecap": "round"
        }));
      }

      /** The folder glyph that heads a directory row of the commit tree. */
      function FolderGlyph() {
        return React.createElement("svg", {
          className: "dgit-ficon",
          "data-type": "folder",
          width: 15,
          height: 15,
          viewBox: "0 0 16 16",
          fill: "none",
          "aria-hidden": "true"
        }, React.createElement("path", {
          d: "M2.5 4.5c0-.6.4-1 1-1h2.8l1.1 1.3h4.1c.6 0 1 .4 1 1v5.7c0 .6-.4 1-1 1h-8c-.6 0-1-.4-1-1z",
          stroke: "currentColor",
          "stroke-width": 1.3,
          "stroke-linecap": "round",
          "stroke-linejoin": "round"
        }));
      }

      /** "9 files" in English, bare "9" in Chinese where the heading already says 文件. */
      function countLabel(n) {
        const unit = t("fileUnit");
        return unit === "" ? String(n) : n + " " + unit;
      }

      /**
       * The inline working-changes editor that replaced the separate commit
       * window. It lives in the detail column while the log has "uncommitted
       * changes" selected: checkboxes pick files, the footer carries the
       * message box and commit buttons, and clicking a row previews its diff
       * in the bottom diff pane (via `openHistoryFile`).
       */
      function WorkingChanges(props) {
        const snap = useBus(commitBus);
        const ui = useBus(uiBus);
        useBus(langBus);
        const activePath = props.activePath || "";
        const onSplit = props.onSplit;
        const staged = [];
        const changed = [];
        const extra = [];
        for (let i = 0; i < (snap.files || []).length; i++) {
          const file = snap.files[i];
          if (String(file.xy || "") === "??") extra.push(file);
          else if (indexStaged(file.xy)) staged.push(file);
          else changed.push(file);
        }
        const setSel = (paths, on) => {
          const cur = commitBus.getSnapshot();
          const next = { ...cur.selected };
          for (let i = 0; i < paths.length; i++) next[paths[i]] = on;
          commitBus.set({ ...cur, selected: next });
        };
        const grouped = ui.commitGrouped === true;
        const byPath = (a, b) => String(a.path).localeCompare(String(b.path));
        const selectedForRow = (file) => {
          const picks = selectedPaths(snap);
          if (snap.selected[file.path] && picks.length > 1) return picks;
          return [file.path];
        };
        const renderRow = (file, depth) => {
          const k = fileStatus(file.xy);
          const st = statusLetter(file.xy);
          const name = file.name || baseNameOf(file.path);
          const label = grouped ? name : file.path;
          const active = activePath === file.path;
          return React.createElement("div", {
            key: file.path,
            className: "dgit-crow",
            "data-on": active ? "true" : "false",
            style: grouped ? { paddingLeft: 8 + depth * 14 + "px" } : undefined,
            title: file.path,
            onContextMenu: (event) => {
              event.preventDefault();
              event.stopPropagation();
              commitBus.set({
                ...commitBus.getSnapshot(),
                menu: {
                  x: event.clientX,
                  y: event.clientY,
                  path: file.path,
                  paths: selectedForRow(file)
                }
              });
            }
          },
            React.createElement("input", {
              type: "checkbox",
              checked: !!snap.selected[file.path],
              onChange: () => setSel([file.path], !snap.selected[file.path])
            }),
            React.createElement("span", {
              className: "dgit-cbody",
              role: "button",
              tabIndex: 0,
              onKeyDown: (event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                openHistoryFile(file.path);
              },
              onClick: () => openHistoryFile(file.path)
            },
              React.createElement("span", { className: "dgit-fst", "data-s": st }, st),
              React.createElement("span", { className: "dgit-bname" }, label)
            ),
            fileNeedsStage(file) || k === "untracked" ? React.createElement("span", { className: "dgit-cops" },
              fileNeedsStage(file) ? React.createElement("button", {
                type: "button",
                className: "dgit-cstage",
                title: t("stageToCommit"),
                "aria-label": t("stageToCommit"),
                disabled: snap.busy,
                onClick: (event) => {
                  event.stopPropagation();
                  stageFiles([file.path]);
                }
              }, React.createElement(IconPlus)) : null,
              k === "untracked" ? React.createElement("button", {
                type: "button",
                className: "dgit-cdel",
                title: t("rollbackUntracked"),
                "aria-label": t("rollbackUntracked"),
                disabled: snap.busy,
                onClick: (event) => {
                  event.stopPropagation();
                  rollbackFiles([file.path]);
                }
              }, React.createElement(IconCross)) : null
            ) : null
          );
        };
        const setDirOpen = (key, open) => {
          const cur = commitBus.getSnapshot();
          commitBus.set({ ...cur, openDirs: { ...cur.openDirs, [key]: !open } });
        };
        const renderDir = (secId, entry, depth) => {
          const node = entry.node;
          const key = secId + ":" + node.path;
          const paths = commitTreePaths(node);
          const on = paths.length > 0 && paths.every((p) => snap.selected[p]);
          const some = !on && paths.some((p) => snap.selected[p]);
          const open = snap.openDirs[key] !== false;
          const rows = [React.createElement("div", {
            key,
            className: "dgit-cdirrow",
            style: { paddingLeft: 8 + depth * 14 + "px" },
            title: node.path
          },
            React.createElement("input", {
              type: "checkbox",
              checked: on,
              ref: (el) => { if (el !== null) el.indeterminate = some; },
              onChange: () => setSel(paths, !on)
            }),
            React.createElement("span", {
              className: "dgit-carrow",
              onClick: () => setDirOpen(key, open)
            }, open ? "▾" : "▸"),
            React.createElement(FolderGlyph),
            React.createElement("span", {
              className: "dgit-cdname",
              onClick: () => setDirOpen(key, open)
            }, entry.label),
            React.createElement("span", { className: "dgit-ccount" }, countLabel(paths.length))
          )];
          if (!open) return rows;
          const dirs = commitTreeDirs(node);
          for (let i = 0; i < dirs.length; i++) {
            const below = renderDir(secId, dirs[i], depth + 1);
            for (let j = 0; j < below.length; j++) rows.push(below[j]);
          }
          const files = commitTreeFiles(node);
          for (let i = 0; i < files.length; i++) rows.push(renderRow(files[i], depth + 1));
          return rows;
        };
        const section = (id, label, list) => {
          if (list.length === 0) return null;
          const paths = list.map((f) => f.path);
          const on = paths.every((p) => snap.selected[p]);
          const open = snap.openDirs[id] !== false;
          let rows = null;
          if (open) {
            if (grouped) {
              const tree = buildCommitTree(list);
              rows = [];
              const dirs = commitTreeDirs(tree);
              for (let i = 0; i < dirs.length; i++) {
                const below = renderDir(id, dirs[i], 1);
                for (let j = 0; j < below.length; j++) rows.push(below[j]);
              }
              const files = commitTreeFiles(tree);
              for (let i = 0; i < files.length; i++) rows.push(renderRow(files[i], 1));
            } else {
              rows = list.slice().sort(byPath).map((file) => renderRow(file, 0));
            }
          }
          return React.createElement("div", { key: id, className: "dgit-cgroup" },
            React.createElement("label", { className: "dgit-csec" },
              React.createElement("input", { type: "checkbox", checked: on, onChange: () => setSel(paths, !on) }),
              React.createElement("span", {
                style: { cursor: "pointer" },
                onClick: (event) => {
                  event.preventDefault();
                  const cur = commitBus.getSnapshot();
                  commitBus.set({ ...cur, openDirs: { ...cur.openDirs, [id]: !open } });
                }
              }, (open ? "▾ " : "▸ ") + label),
              React.createElement("span", { className: "dgit-ccount" }, countLabel(list.length))
            ),
            rows
          );
        };
        const total = (snap.files || []).length;
        return React.createElement("div", { className: "dgit-detail dgit-detail-work", role: "region", "aria-label": t("dirty") },
          React.createElement("div", { className: "dgit-detail-handle", onMouseDown: onSplit }),
          React.createElement("div", { className: "dgit-dbody" },
            React.createElement("div", { className: "dgit-dfileshead" },
              React.createElement("span", null, t("files")),
              React.createElement("span", { className: "dgit-ccount" }, countLabel(total)),
              React.createElement("span", { className: "dgit-spacer" }),
              React.createElement("button", {
                type: "button",
                className: "dgit-iconbtn",
                "data-on": grouped ? "true" : "false",
                "aria-pressed": grouped ? "true" : "false",
                title: grouped ? t("flatList") : t("groupByDir"),
                "aria-label": grouped ? t("flatList") : t("groupByDir"),
                onClick: () => {
                  const cur = uiBus.getSnapshot();
                  const next = cur.commitGrouped !== true;
                  writeLS(COMMIT_GROUP_KEY, next ? "1" : "0");
                  uiBus.set({ ...cur, commitGrouped: next });
                }
              }, React.createElement(ViewGlyph, { grouped }))
            ),
            React.createElement("div", { className: "dgit-dfiles" },
              total === 0
                ? React.createElement("div", { className: "dgit-empty" }, snap.busy ? t("loading") : t("genNoChanges"))
                : React.createElement(React.Fragment, null,
                    section("staged", t("staged"), staged),
                    section("changes", t("changes"), changed),
                    section("unversioned", t("unversioned"), extra)
                  )
            ),
            React.createElement("div", { className: "dgit-cfoot" },
              React.createElement("div", { className: "dgit-cmsghdr" },
                React.createElement("span", { className: "dgit-cmsglabel" }, t("commitMsg")),
                React.createElement("span", { className: "dgit-spacer" }),
                React.createElement("button", {
                  type: "button",
                  className: "dgit-cgenbtn",
                  disabled: snap.busy || snap.generating,
                  title: snap.generating ? t("genWorking") : t("genMessage"),
                  onClick: () => generateMessage()
                }, snap.generating ? t("genWorking") : t("genMessage"))
              ),
              React.createElement("textarea", {
                className: "dgit-cmsg",
                value: snap.message,
                placeholder: t("commitMsg"),
                disabled: snap.busy,
                onChange: (event) => commitBus.set({ ...commitBus.getSnapshot(), message: event.target.value }),
                onKeyDown: (event) => {
                  if (event.isComposing === true || event.keyCode === 229) return;
                  if (event.key !== "Enter" && event.key !== "NumpadEnter") return;
                  const primary = IS_MAC ? (event.metaKey && !event.ctrlKey) : (event.ctrlKey && !event.metaKey);
                  if (!primary || event.altKey) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (!snap.busy && !snap.generating) runCommit(event.shiftKey === true);
                }
              }),
              React.createElement("div", { className: "dgit-cstatus", "data-bad": snap.bad ? "true" : "false", title: snap.status }, snap.status),
              React.createElement("div", { className: "dgit-cactions" },
                React.createElement("span", { className: "dgit-spacer" }),
                React.createElement("button", {
                  type: "button",
                  className: "dgit-cbtn",
                  "data-k": "primary",
                  disabled: snap.busy || snap.generating,
                  title: t("commitSubmitHint", { key: IS_MAC ? "⌘⏎" : "Ctrl+Enter" }),
                  onClick: () => runCommit(false)
                }, t("commitBtn")),
                React.createElement("button", {
                  type: "button",
                  className: "dgit-cbtn",
                  "data-k": "ghost",
                  disabled: snap.busy || snap.generating,
                  title: t("commitPushHint", { key: IS_MAC ? "⇧⌘⏎" : "Ctrl+Shift+Enter" }),
                  onClick: () => runCommit(true)
                }, t("commitPush"))
              )
            )
          ),
          commitMenu(snap)
        );
      }

      /**
       * The commit window's right-click menu, rendered into `document.body` so
       * the docked panel's `overflow` cannot clip it.
       *
       * A single path rolls back exactly what was clicked. When the clicked row
       * is part of a multi-file selection the entry switches to that whole set,
       * which is the escape hatch for "I picked ten files, throw them all away".
       * Only an all-untracked set is labelled as a deletion, because those files
       * have no committed version to restore to.
       */
      function commitMenu(snap) {
        const menu = snap.menu;
        if (!menu) return null;
        const many = menu.paths.length > 1;
        const n = menu.paths.length;
        const byPath = new Map();
        for (let i = 0; i < (snap.files || []).length; i++) byPath.set(snap.files[i].path, snap.files[i]);
        const allUntracked = menu.paths.every((p) => {
          const file = byPath.get(p);
          return file !== undefined && String(file.xy || "") === "??";
        });
        const stagePaths = menu.paths.filter((p) => fileNeedsStage(byPath.get(p)));
        const portal = createPortal || ((node) => node);
        return portal(React.createElement("div", {
          className: "dgit-menu",
          style: {
            left: Math.min(menu.x, window.innerWidth - 200),
            top: Math.min(menu.y, window.innerHeight - 100)
          },
          onClick: (event) => event.stopPropagation(),
          onMouseDown: (event) => event.stopPropagation()
        },
          React.createElement("div", {
            className: "dgit-menuhead",
            title: menu.path
          }, many ? t("rollbackFiles").replace("{n}", String(n)) : baseNameOf(menu.path)),
          stagePaths.length > 0 ? React.createElement("button", {
            type: "button",
            disabled: snap.busy,
            onClick: () => stageFiles(stagePaths)
          }, t("stageToCommit") + (stagePaths.length > 1 ? " (" + stagePaths.length + ")" : "")) : null,
          React.createElement("button", {
            type: "button",
            onClick: () => rollbackFiles(menu.paths)
          }, (allUntracked ? t("rollbackUntracked") : t("rollbackTitle")) + (many ? " (" + n + ")" : ""))
        ), document.body);
      }

      function InitPanel() {
        const data = useBus(dataBus);
        useBus(langBus);
        return React.createElement("div", { className: "dgit-init" },
          React.createElement("div", { className: "dgit-initcard" },
            React.createElement("div", { className: "dgit-inittitle" }, t("initRepo")),
            React.createElement("div", { className: "dgit-initdesc" }, t("initRepoDesc")),
            data.cwd ? React.createElement("div", { className: "dgit-cfrom", title: data.cwd }, data.cwd) : null,
            React.createElement("div", { className: "dgit-inithint" }, t("initRepoHint")),
            React.createElement("button", {
              type: "button",
              className: "dgit-cbtn",
              "data-k": "primary",
              disabled: data.initializing,
              onClick: () => initRepo()
            }, data.initializing ? t("initing") : t("initBtn"))
          )
        );
      }

      function NameDialog() {
        const data = useBus(dataBus);
        useBus(langBus);
        const kind = data.newBranch ? "create" : (data.rename ? "rename" : "");
        const draft = kind === "create" ? data.newBranch : data.rename;
        const field = kind === "create" ? "newBranch" : "rename";
        const inputRef = React.useRef(null);
        // Ref on the dialog card so the window-level Enter handler can tell
        // whether a key originated inside the dialog or somewhere else in the UI.
        const cardRef = React.useRef(null);
        React.useEffect(() => {
          if (!draft) return undefined;
          if (inputRef.current && typeof inputRef.current.focus === "function") {
            try {
              inputRef.current.focus();
              if (kind === "rename" && typeof inputRef.current.select === "function") inputRef.current.select();
            } catch {}
          }
          const onKey = (event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              if (kind === "create") closeNewBranch();
              else closeRename();
            } else if (event.key === "Enter") {
              // This listener is on window and sees every Enter, including
              // ones typed into unrelated inputs elsewhere in the UI; only
              // keys from inside the dialog card (or with no specific focus
              // element, i.e. body/document) may confirm the dialog.
              const card = cardRef.current;
              const target = event.target;
              const fromBody = target === document.body || target === document.documentElement || target === document;
              if (card && target && !fromBody && typeof card.contains === "function" && !card.contains(target)) return;
              const snap = dataBus.getSnapshot();
              const cur = kind === "create" ? snap.newBranch : snap.rename;
              if (cur && !cur.busy) {
                event.preventDefault();
                if (kind === "create") createBranch();
                else renameBranch();
              }
            }
          };
          window.addEventListener("keydown", onKey, true);
          return () => window.removeEventListener("keydown", onKey, true);
        }, [kind]);
        if (!draft || kind === "") return null;
        const from = kind === "create" ? (draft.from || data.head || "HEAD") : draft.ref;
        const title = t(kind === "create" ? "newBranchTitle" : "renameTitle");
        const hint = kind === "create"
          ? (draft.status || t("newBranchHint").replace("{from}", from))
          : (draft.status || "");
        const close = kind === "create" ? closeNewBranch : closeRename;
        const submit = kind === "create" ? createBranch : renameBranch;
        const submitLabel = draft.busy
          ? t(kind === "create" ? "creating" : "renaming")
          : t(kind === "create" ? "createBranchBtn" : "renameBtn");
        return React.createElement("div", {
          className: "dgit-modal",
          onMouseDown: (event) => {
            if (event.target === event.currentTarget && !draft.busy) close();
          }
        },
          React.createElement("div", { className: "dgit-card", role: "dialog", "aria-label": title, ref: cardRef },
            React.createElement("div", { className: "dgit-chead" }, title),
            React.createElement("div", { className: "dgit-cform" },
              React.createElement("label", { className: "dgit-clabel" }, t(kind === "create" ? "newBranchFrom" : "branch")),
              React.createElement("div", { className: "dgit-cfrom", title: from }, from),
              React.createElement("label", { className: "dgit-clabel" }, t("newBranchName")),
              React.createElement("input", {
                ref: inputRef,
                className: "dgit-cinput",
                value: draft.name,
                placeholder: t("newBranchPlaceholder"),
                disabled: draft.busy,
                spellCheck: false,
                onChange: (event) => {
                  const cur = dataBus.getSnapshot()[field];
                  if (cur) setData({ [field]: { ...cur, name: event.target.value, bad: false, status: "" } });
                }
              }),
              React.createElement("div", { className: "dgit-cstatus", "data-bad": draft.bad ? "true" : "false" }, hint)
            ),
            React.createElement("div", { className: "dgit-cactions dgit-cactions-pad" },
              React.createElement("span", { className: "dgit-spacer" }),
              React.createElement("button", {
                type: "button",
                className: "dgit-cbtn",
                "data-k": "ghost",
                disabled: draft.busy,
                onClick: () => close()
              }, t("cancel")),
              React.createElement("button", {
                type: "button",
                className: "dgit-cbtn",
                "data-k": "primary",
                disabled: draft.busy,
                onClick: () => submit()
              }, submitLabel)
            )
          )
        );
      }

      function ConfirmDialog() {
        const req = useBus(confirmBus);
        useBus(langBus);
        const cancelRef = React.useRef(null);
        React.useEffect(() => {
          if (!req) return undefined;
          if (cancelRef.current && typeof cancelRef.current.focus === "function") {
            try { cancelRef.current.focus(); } catch {}
          }
          const onKey = (event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
            settleConfirm(false);
          };
          window.addEventListener("keydown", onKey, true);
          return () => window.removeEventListener("keydown", onKey, true);
        }, [req]);
        if (!req) return null;
        const portal = createPortal || ((node) => node);
        return portal(React.createElement("div", {
          className: "dgit-modal",
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) settleConfirm(false);
          }
        },
          React.createElement("div", { className: "dgit-card", role: "dialog", "aria-modal": "true", "aria-label": req.title || t("cancel") },
            req.title ? React.createElement("div", { className: "dgit-chead" }, req.title) : null,
            React.createElement("div", { className: "dgit-confirmmsg" }, req.message),
            React.createElement("div", { className: "dgit-cactions dgit-cactions-pad" },
              React.createElement("span", { className: "dgit-spacer" }),
              React.createElement("button", {
                type: "button",
                className: "dgit-cbtn",
                "data-k": "ghost",
                ref: cancelRef,
                onClick: () => settleConfirm(false)
              }, t("cancel")),
              React.createElement("button", {
                type: "button",
                className: "dgit-cbtn",
                "data-k": req.danger ? "danger" : "primary",
                onClick: () => settleConfirm(true)
              }, req.confirmLabel || t("opContinue"))
            )
          )
        ), document.body);
      }

      /**
       * Persistent banner for an in-progress merge / rebase / cherry-pick.
       * It stays visible (unlike a toast) because the repository is in a state
       * the user must resolve or abort before doing anything else.
       */
      function OperationBar({ kind, conflicted, busy, onContinue, onAbort }) {
        const labelKey = {
          merge: "conflictMerge",
          "cherry-pick": "conflictCherry",
          revert: "conflictRevert",
          rebase: "conflictRebase"
        }[kind] || "conflictMerge";
        return React.createElement("div", { className: "dgit-opbar", "data-conflict": conflicted ? "true" : "false" },
          React.createElement("span", { className: "dgit-opdot" }),
          React.createElement("span", { className: "dgit-optext" },
            React.createElement("strong", null, t(labelKey)),
            React.createElement("span", { className: "dgit-ophint" }, conflicted ? t("conflictHint") : kind)
          ),
          React.createElement("span", { className: "dgit-spacer" }),
          React.createElement("button", {
            type: "button",
            className: "dgit-opbtn",
            disabled: busy,
            onClick: onContinue
          }, t("opContinue")),
          React.createElement("button", {
            type: "button",
            className: "dgit-opbtn",
            "data-k": "warn",
            disabled: busy,
            onClick: onAbort
          }, t("opAbort"))
        );
      }

      /**
       * One repository row of the left tree, with its branches underneath.
       *
       * `children` arrives as plain elements from `buildBranchRows`, which runs
       * at module level; the row itself owns only what it needs — the name, the
       * expander and the context menu.
       */
      function RepositoryRow({ name, path, open, selected, onSelect, onToggle, onHeadMenu, children }) {
        return React.createElement(React.Fragment, null,
          React.createElement("button", {
            type: "button",
            className: "dgit-rrow",
            "data-on": selected ? "true" : "false",
            "data-depth": "1",
            title: path,
            onClick: onSelect,
            onContextMenu: onHeadMenu
          },
            React.createElement("span", {
              className: "dgit-chev",
              onClick: (event) => {
                event.preventDefault();
                event.stopPropagation();
                onToggle();
              }
            }, open ? "▾" : "▸"),
            React.createElement("span", { className: "dgit-bname" }, name)
          ),
          open ? children : null
        );
      }

      function Dock() {
        const ui = useBus(uiBus);
        const data = useBus(dataBus);
        const commitOpen = useBus(commitOpenBus);
        const lang = useBus(langBus);
        const treeRefIdsRef = React.useRef(null);
        if (treeRefIdsRef.current === null) treeRefIdsRef.current = new WeakMap();
        const refSeqRef = React.useRef(0);
        const rowMetaRef = React.useRef(null);
        if (rowMetaRef.current === null) rowMetaRef.current = new WeakMap();
        const hostRef = React.useRef(null);
        const dragCleanupRef = React.useRef(null);
        // The left branch tree is rendered through a portal and rebuilt only
        // when its own inputs change, so a polling re-render of the dock cannot
        // repaint it. `branchTreeRowsRef` keeps the last rows; the fingerprint
        // below is what invalidates them.
        const branchTreeRowsRef = React.useRef(null);
        const branchTreeDepsRef = React.useRef(null);
        // Flat ["id", key] rows of the last build, for the in-place patch below.
        const branchTreeModelRef = React.useRef(null);
        const paintedRowsRef = React.useRef(null);
        const btreeHostRef = React.useRef(null);
        const btreeRootRef = React.useRef(null);
        const btreeMountRef = React.useRef(null);
        const branchCacheRef = React.useRef(new Map());
        // Which pane the arrow keys are driving: "tree" (branch tree),
        // "log" (commit log) or "files" (changed files / working editor).
        // `treeIndex` remembers the tree cursor across a repaint.
        const navRef = React.useRef({ zone: "log", treeIndex: -1 });
        React.useEffect(() => () => {
          if (dragCleanupRef.current !== null) dragCleanupRef.current();
        }, []);
        // The tree root outlives a single render but must not outlive the dock:
        // unmount it when this component goes away.
        React.useEffect(() => () => {
          const treeRoot = btreeRootRef.current;
          btreeRootRef.current = null;
          btreeMountRef.current = null;
          paintedRowsRef.current = null;
          if (treeRoot !== null) {
            const rootToDrop = treeRoot;
            queueMicrotask(() => { try { rootToDrop.unmount(); } catch {} });
          }
        }, []);
        // Line of the change the history preview is scrolled to, kept by
        // DiffView. The chord lands there, not at the top of the file.
        const jumpRef = React.useRef(0);

        /**
         * Publish the left tree outside this React subtree.
         *
         * The dock re-renders on every poll tick and on every selection change,
         * which used to reconcile the branch rows each time. They now live in
         * their own root under `.dgit-btree`, so hover, focus and scroll survive
         * the tables around them updating.
         *
         * Rows are rebuilt only when their fingerprint moved (a repository,
         * ref, tag, expansion or selection change). Even then, rows whose props
         * did not change keep the same element object, so React patches the few
         * that differ instead of recreating the list.
         */
        React.useEffect(() => {
          const mount = btreeHostRef.current;
          // The commit dialog replaces the dock body and unmounts `.dgit-btree`.
          // Drop the root now so a later host is not left bound to a detached
          // node, but keep the row cache so closing the dialog can paint
          // the same elements into the new host.
          if (mount === null) {
            const treeRoot = btreeRootRef.current;
            btreeRootRef.current = null;
            btreeMountRef.current = null;
            if (treeRoot !== null) {
              try { treeRoot.unmount(); } catch {}
            }
            return undefined;
          }
          const rows = branchTreeRowsRef.current || [];
          const model = branchTreeModelRef.current || [];
          const painted = paintedRowsRef.current;
          const metaMap = rowMetaRef.current;
          let next = null;
          if (painted !== null && painted.length === rows.length && model.length === rows.length) {
            let aligned = true;
            for (let i = 0; i < rows.length; i++) {
              const pm = metaMap.get(painted[i]);
              if (!pm || pm.id !== model[i].id) { aligned = false; break; }
            }
            if (aligned) {
              next = rows.slice();
              for (let i = 0; i < rows.length; i++) {
                const pm = metaMap.get(painted[i]);
                const rk = rowKey(model[i]);
                if (pm && pm.key === rk) next[i] = painted[i];
                else metaMap.set(next[i], { id: model[i].id, key: rk });
              }
            }
          }
          if (next === null) {
            next = rows.slice();
            for (let i = 0; i < next.length; i++) {
              metaMap.set(next[i], { id: model[i] ? model[i].id : "", key: model[i] ? rowKey(model[i]) : "" });
            }
          }
          paintedRowsRef.current = next;
          // Dock re-renders on every poll tick. If this host already shows
          // these exact row elements, do not render again — a fresh root
          // element would still reconcile, and that is what flashed the tree.
          if (btreeRootRef.current !== null && btreePaintIsCurrent(mount, btreeMountRef.current, painted, next)) {
            return undefined;
          }
          const tree = React.createElement("div", { className: "dgit-brows" }, next);
          if (btreeRootRef.current === null || btreeMountRef.current !== mount) {
            if (btreeRootRef.current !== null) {
              try { btreeRootRef.current.unmount(); } catch {}
              btreeRootRef.current = null;
            }
            btreeRootRef.current = createRoot(mount);
            btreeMountRef.current = mount;
          }
          btreeRootRef.current.render(tree);
          return undefined;
        });

        // ---- Arrow-key pane navigation ---------------------------------
        // Left/Right move between the branch tree, the commit log and the
        // changed-files list; Up/Down walk the current pane.
        const setNavZone = (zone) => {
          if (navRef.current.zone === zone) return;
          navRef.current.zone = zone;
          const host = hostRef.current;
          if (host) host.dataset.zone = zone;
        };
        const treeRowEls = () => {
          const host = hostRef.current;
          if (!host) return [];
          return Array.from(host.querySelectorAll(".dgit-btree .dgit-brow"))
            .filter((el) => el.getClientRects().length > 0);
        };
        const focusTreeEl = (el) => {
          if (!el) return;
          revealWithin(el);
          try { el.focus({ preventScroll: true }); } catch {}
        };
        const activeTreeIndex = (rows) => {
          let idx = rows.findIndex((el) => el.getAttribute("data-on") === "true");
          if (idx < 0) idx = rows.findIndex((el) => el.getAttribute("data-current") === "true");
          return idx;
        };
        const enterTree = () => {
          const rows = treeRowEls();
          if (rows.length === 0) return false;
          let idx = activeTreeIndex(rows);
          if (idx < 0) idx = 0;
          navRef.current.treeIndex = idx;
          setNavZone("tree");
          focusTreeEl(rows[idx]);
          return true;
        };
        const stepTree = (dir) => {
          const rows = treeRowEls();
          if (rows.length === 0) return;
          let idx = navRef.current.treeIndex;
          if (!Number.isFinite(idx) || idx < 0 || idx >= rows.length) {
            idx = activeTreeIndex(rows);
            if (idx < 0) idx = 0;
          }
          const next = Math.max(0, Math.min(rows.length - 1, idx + dir));
          if (next === idx) { focusTreeEl(rows[idx]); return; }
          navRef.current.treeIndex = next;
          const row = rows[next];
          focusTreeEl(row);
          row.click();
        };
        const commitRowEl = (hash, repoPath) => {
          const host = hostRef.current;
          if (!host) return null;
          const rows = host.querySelectorAll(".dgit-table .dgit-row");
          for (let i = 0; i < rows.length; i++) {
            const el = rows[i];
            if (el.getAttribute("data-hash") !== hash) continue;
            const rp = el.getAttribute("data-repo") || "";
            if (repoPath && rp && rp !== repoPath) continue;
            return el;
          }
          return null;
        };
        const focusCommitRow = (hash, repoPath) => {
          window.requestAnimationFrame(() => {
            const el = commitRowEl(hash, repoPath);
            if (!el) return;
            revealWithin(el);
            try { el.focus({ preventScroll: true }); } catch {}
          });
        };
        const enterLog = () => {
          const snap = dataBus.getSnapshot();
          setNavZone("log");
          const list = displayCommitsOf(snap);
          let target = null;
          if (snap.selectedHash !== "") {
            const key = commitRowKey({ hash: snap.selectedHash, repoPath: snap.selectedCommitRepo });
            target = list.find((c) => commitRowKey(c) === key) || null;
          }
          if (!target && list.length > 0) {
            target = list[0];
            loadDetail(target.hash, target.repoPath);
          }
          if (target) focusCommitRow(target.hash, target.repoPath);
        };
        const focusActiveFileRow = () => {
          window.requestAnimationFrame(() => {
            const host = hostRef.current;
            if (!host) return;
            const el = host.querySelector(".dgit-dfiles [data-on=\"true\"]");
            if (!el) return;
            const target = el.classList.contains("dgit-crow") ? el.querySelector(".dgit-cbody") : el;
            revealWithin(el);
            if (target && typeof target.focus === "function") {
              try { target.focus({ preventScroll: true }); } catch {}
            }
          });
        };
        const currentNavZone = (focus) => {
          if (focus && typeof focus.closest === "function") {
            if (focus.closest(".dgit-btree")) return "tree";
            if (focus.closest(".dgit-dfiles")) return "files";
          }
          const z = navRef.current.zone;
          return z === "tree" || z === "files" ? z : "log";
        };

        React.useEffect(() => {
          const onDoc = (event) => {
            if (dataBus.getSnapshot().menu) setData({ menu: null });
            if (commitBus.getSnapshot().menu) {
              commitBus.set({ ...commitBus.getSnapshot(), menu: null });
            }
            const target = event && event.target;
            if (!target || typeof target.closest !== "function") return;
            if (target.closest(".dgit-btree")) {
              // A real mouse click on a row starts a fresh cursor there; the
              // programmatic click() that stepTree issues keeps its index.
              if (navRef.current.zone !== "tree" || event.isTrusted === true) navRef.current.treeIndex = -1;
              setNavZone("tree");
            } else if (target.closest(".dgit-dfiles") || target.closest(".dgit-diffpane")) {
              setNavZone("files");
            } else if (target.closest(".dgit-table")) {
              setNavZone("log");
            }
          };
          const onKey = (event) => {
            if (event.key === "Escape" && dataBus.getSnapshot().menu) {
              event.preventDefault();
              event.stopPropagation();
              setData({ menu: null });
              return;
            }
            if (event.key === "Escape" && commitBus.getSnapshot().menu) {
              event.preventDefault();
              event.stopPropagation();
              commitBus.set({ ...commitBus.getSnapshot(), menu: null });
              return;
            }
            if (gitChordHeld("git.jumpToSource", event)) {
              if (!uiBus.getSnapshot().visible) return;
              const focus = event.target;
              const tag = focus && focus.tagName;
              if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
              if (focus && focus.isContentEditable === true) return;
              const path = dataBus.getSnapshot().historyFile;
              if (!path || event.__dgitF4 === true) return;
              event.__dgitF4 = true;
              event.preventDefault();
              event.stopPropagation();
              jumpToSourceFile(path, jumpRef.current);
              return;
            }
            const vertical = event.key === "ArrowDown" || event.key === "ArrowUp";
            const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
            if (!vertical && !horizontal) return;
            const focus = event.target;
            const tag = focus && focus.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
            // The composer and other rich inputs are contenteditable, not
            // INPUT/TEXTAREA, so a tag check alone would eat their arrows.
            if (focus && focus.isContentEditable === true) return;
            if (event.isComposing === true) return;
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (!uiBus.getSnapshot().visible) return;
            const snap = dataBus.getSnapshot();
            const workingOpen = commitBus.getSnapshot().open === true;
            const zone = currentNavZone(focus);
            if (horizontal) {
              event.preventDefault();
              event.stopPropagation();
              if (zone === "tree") {
                if (event.key === "ArrowRight") enterLog();
                return;
              }
              if (zone === "log") {
                if (event.key === "ArrowLeft") {
                  enterTree();
                  return;
                }
                // → enters the selected commit's changed files. Nothing
                // selected yet: take the first row, then open its files.
                const ready = (snap.detail && snap.selectedHash !== "") || workingOpen;
                if (!ready) {
                  const list = displayCommitsOf(snap);
                  if (list.length === 0) return;
                  const first = list[0];
                  loadDetail(first.hash, first.repoPath);
                  if (first.hash === "WORKING") enterCommitFiles();
                  else armEnterFiles = true;
                  setNavZone("files");
                  return;
                }
                if (snap.historyFile === "") enterCommitFiles();
                setNavZone("files");
                focusActiveFileRow();
                return;
              }
              // files zone
              if (event.key === "ArrowLeft") {
                if (snap.historyFile !== "") leaveCommitFiles();
                setNavZone("log");
                const cur = dataBus.getSnapshot();
                const list = displayCommitsOf(cur);
                let target = null;
                if (cur.selectedHash !== "") {
                  const key = commitRowKey({ hash: cur.selectedHash, repoPath: cur.selectedCommitRepo });
                  target = list.find((c) => commitRowKey(c) === key) || null;
                }
                if (!target && list.length > 0) target = list[0];
                if (target) focusCommitRow(target.hash, target.repoPath);
              }
              return;
            }
            // vertical
            if (zone === "tree") {
              event.preventDefault();
              event.stopPropagation();
              stepTree(event.key === "ArrowDown" ? 1 : -1);
              return;
            }
            if (!snap.detail && snap.selectedHash === "" && !workingOpen) return;
            event.preventDefault();
            event.stopPropagation();
            const dir = event.key === "ArrowDown" ? 1 : -1;
            if (zone === "files") stepHistoryFile(dir);
            else stepCommit(dir);
          };
          window.addEventListener("click", onDoc);
          window.addEventListener("keydown", onKey);
          return () => {
            window.removeEventListener("click", onDoc);
            window.removeEventListener("keydown", onKey);
          };
        }, []);

        const sinceOptions = [
          { id: "", label: t("date") },
          { id: "midnight", label: t("today") },
          { id: "7 days ago", label: t("week") },
          { id: "30 days ago", label: t("month") }
        ];

        const authors = [];
        const seenA = {};
        for (let i = 0; i < data.commits.length; i++) {
          const a = data.commits[i].author;
          if (!a || seenA[a]) continue;
          seenA[a] = 1;
          authors.push(a);
        }

        const branchQ = (data.branchQuery || "").trim();
        const currentPath = data.repoPath || data.cwd || "";
        const treesByPath = { ...(data.repoTrees || {}) };
        if (currentPath) {
          const merged = mergeLiveRepoTree(treesByPath[currentPath], {
            head: data.head || "",
            local: data.local,
            remote: data.remote,
            tags: data.tags
          }, { currentPath, cwd: data.cwd || "", loading: data.loading === true });
          if (merged !== undefined) treesByPath[currentPath] = merged;
        }
        const repoList = Array.isArray(data.repos) && data.repos.length > 0
          ? data.repos
          : (currentPath ? [{ name: String(currentPath).split(/[/\\]/).filter(Boolean).pop() || currentPath, path: currentPath }] : []);
        // The branch tree keeps its own memo. `data` changes on every poll tick
        // (file counts, HEAD, loading flags) and folding all of it into the
        // tree is what made the left column repaint under the cursor, so only
        // the fields the tree draws from are fingerprinted here.
        const treeLogPath = typeof data.logRepoPath === "string" ? data.logRepoPath : "";
        const treeSelectedRef = data.selectedRef || "";
        // `repoTrees` is reference-stable per repository (`withRepoTree` keeps
        // the old entry when nothing moved), so this key changes only when a
        // ref list actually did.
        const storedTrees = data.repoTrees || {};
        const refId = (entry) => {
          if (entry === undefined || entry === null || typeof entry !== "object") return "none";
          let id = treeRefIdsRef.current.get(entry);
          if (id === undefined) { refSeqRef.current += 1; id = String(refSeqRef.current); treeRefIdsRef.current.set(entry, id); }
          return id;
        };
        const treeRefKey = [];
        for (let i = 0; i < repoList.length; i++) {
          const row = repoList[i];
          if (!row || !row.path) continue;
          // Fingerprint the tree actually drawn. Live `data.local` / `head`
          // still belong to `cwd` and must not key another repository while
          // a cross-repo click is in flight.
          const entry = storedTrees[row.path];
          treeRefKey.push(repoTreeDepKey(row.path, entry, treesByPath[row.path], refId));
        }
        const shownRepo = data.treeShown || "";
        const shownCounts = (data.repoCounts && data.repoCounts[shownRepo]) || null;
        const branchDeps = [
          data.treeVersion || 0,
          shownRepo,
          shownCounts === null ? "" : JSON.stringify(shownCounts),
          currentPath,
          // Selection-only changes (which branch or repository the log
          // filters on) must rebuild the rows so the portal can patch just
          // the ones whose `selected` flag moved. These are not folded into
          // `treeVersion` — a click must not look like a structural rebuild.
          treeLogPath,
          treeSelectedRef,
          branchQ,
          lang,
          JSON.stringify(data.leftOpen || {}),
          treeRefKey.join("\u0000")
        ].join("\u0000");
        const toggleGroup = (group) => {
          const open = isGroupOpen(data.leftOpen, "", group);
          const next = !open;
          setData({ leftOpen: { ...data.leftOpen, [group]: next } });
          if (group === "tags" && next) {
            for (let i = 0; i < repoList.length; i++) {
              const path = repoList[i] && repoList[i].path;
              if (!path) continue;
              const tree = (data.repoTrees || {})[path] || {};
              if (tree.tagsLoaded !== true) loadTags(path);
            }
          }
        };

        const toggleRepo = (path, group) => {
          const key = groupOpenKey(path, group);
          const open = isGroupOpen(data.leftOpen, path, group, true);
          setData({ leftOpen: { ...data.leftOpen, [key]: !open } });
          if (group === "tags" && !open) loadTags(path);
        };

        if (branchTreeDepsRef.current !== branchDeps) {
          const repoTree = buildRepoBranchTree(repoList, treesByPath, {
            currentPath,
            logRepoPath: treeLogPath,
            selectedRef: treeSelectedRef,
            query: branchQ,
            leftOpen: data.leftOpen,
            cache: branchCacheRef.current
          });
          branchTreeDepsRef.current = branchDeps;
          branchTreeRowsRef.current = buildBranchRows(
            RepositoryRow,
            BranchRow,
            {
              t,
              head: data.head || "",
              scheduleLoad,
              selectRepoRef,
              selectRepo,
              checkout,
              openBranchMenu: (event, ref, current, kind, repoPath, headOnly) => {
                // A click on the repository row opens the same menu as its
                // branches, pinned to HEAD of that repository.
                if (headOnly === true) {
                  event.preventDefault();
                  event.stopPropagation();
                  setData({ menu: { x: event.clientX, y: event.clientY, ref, current: true, headOnly: true, repoPath } });
                  return;
                }
                openBranchMenu(event, ref, current, kind, repoPath);
              },
              toggleGroup,
              toggleRepo
            },
            repoList,
            repoTree,
            currentPath,
            shownRepo,
            shownCounts ? shownCounts.counts : null
          );
          branchTreeModelRef.current = flattenBranchRows(repoTree, currentPath, repoList.length === 1);
        }

        // Any active query was already applied server-side (git log --grep /
        // hash lookup), so the returned commits are the result set. Filtering
        // again here would wrongly drop commits whose match was in the body
        // rather than in the fields echoed back on the row.
        const displayCommits = displayCommitsOf(data);

        const startDrag = (event, { move, finish, cursor }) => {
          event.preventDefault();
          if (dragCleanupRef.current !== null) dragCleanupRef.current();
          // Hold the resize cursor and kill selection for the duration of the
          // drag: the pointer outruns mousemove often enough that the cursor
          // flickers over whatever sits under it, and a fast drag otherwise
          // paints a text selection across the tree.
          const bodyStyle = document.body.style;
          const heldCursor = bodyStyle.cursor;
          const heldSelect = bodyStyle.userSelect;
          bodyStyle.cursor = cursor || "ew-resize";
          bodyStyle.userSelect = "none";
          const onMove = (ev) => move(ev);
          const stop = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            window.removeEventListener("pointercancel", onUp);
            window.removeEventListener("blur", onUp);
            bodyStyle.cursor = heldCursor;
            bodyStyle.userSelect = heldSelect;
            if (dragCleanupRef.current === stop) dragCleanupRef.current = null;
          };
          const onUp = () => {
            stop();
            if (finish) finish();
          };
          dragCleanupRef.current = stop;
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
          window.addEventListener("pointercancel", onUp);
          window.addEventListener("blur", onUp);
        };

        const onBranchSplit = (event) => {
          const host = hostRef.current;
          if (!host) return;
          const startX = event.clientX;
          const painted = host.querySelector(".dgit-left");
          const paintedW = painted ? painted.getBoundingClientRect().width : 0;
          // `max-width:46%` can already be showing the column narrower than the
          // stored width, so the drag starts from what is on screen.
          const startW = paintedW > 0 ? paintedW : ui.branchW;
          // Same reasoning as the commit-tree splitter: paint `--dgit-bw`
          // directly and publish to `uiBus` once, on release, so dragging does
          // not re-render the commit table on every mousemove.
          let live = startW;
          dragW.branch = startW;
          startDrag(event, {
            move: (ev) => {
              const w = Math.min(420, Math.max(140, startW + (ev.clientX - startX)));
              host.style.setProperty("--dgit-bw", w + "px");
              live = w;
              dragW.branch = w;
            },
            finish: () => {
              dragW.branch = null;
              const settled = Math.round(live);
              writeLS(BRANCH_W_KEY, settled);
              uiBus.set({ ...uiBus.getSnapshot(), branchW: settled });
            }
          });
        };

        // The detail pane is the right-hand column: message and changed files
        // sit beside the log instead of under it, which is what gives them room
        // in a dock only a few hundred pixels tall.
        const detailWidth = dragW.detail === null ? ui.detailW : dragW.detail;
        const hostStyle = { "--dgit-bw": (dragW.branch === null ? ui.branchW : dragW.branch) + "px" };
        // 0 means "use the responsive CSS share"; only a dragged width is
        // written as an explicit pixel preference.
        if (detailWidth > 0) hostStyle["--dgit-detail-w"] = Math.round(detailWidth) + "px";
        const diffHeight = dragW.diff === null ? ui.diffH : dragW.diff;
        if (diffHeight > 0) hostStyle["--dgit-diffh"] = Math.round(diffHeight) + "px";
        const onDetailSplit = (event) => {
          const host = hostRef.current;
          const pane = event.currentTarget.parentNode;
          if (!host || !pane) return;
          const startX = event.clientX;
          const startW = pane.getBoundingClientRect().width;
          const rootW = host.getBoundingClientRect().width;
          pane.dataset.drag = "1";
          let live = Math.round(startW);
          dragW.detail = live;
          startDrag(event, {
            move: (ev) => {
              // Dragging left widens the pane, because it hangs off the right
              // edge of the log.
              const next = startW - (ev.clientX - startX);
              const capped = Math.min(Math.max(DETAIL_MIN_W, Math.round(rootW * 0.6)), DETAIL_MAX_W);
              live = Math.min(capped, Math.max(DETAIL_MIN_W, next));
              host.style.setProperty("--dgit-detail-w", live + "px");
              dragW.detail = live;
            },
            finish: () => {
              pane.dataset.drag = "0";
              dragW.detail = null;
              writeLS(DETAIL_W_KEY, live);
              uiBus.set({ ...uiBus.getSnapshot(), detailW: live });
            },
            cursor: "col-resize"
          });
        };
        // Vertical split for the bottom diff pane: dragging its top edge up
        // makes it taller, mirroring onDetailSplit for the side column.
        const onDiffSplit = (event) => {
          const host = hostRef.current;
          const pane = event.currentTarget.parentNode;
          if (!host || !pane || !pane.parentNode) return;
          const startY = event.clientY;
          const startH = pane.getBoundingClientRect().height;
          const parentH = pane.parentNode.getBoundingClientRect().height;
          pane.dataset.drag = "1";
          let live = Math.round(startH);
          dragW.diff = live;
          startDrag(event, {
            move: (ev) => {
              const next = startH - (ev.clientY - startY);
              const maxH = Math.max(DIFF_MIN_H, Math.round(parentH - 120));
              live = Math.min(maxH, Math.max(DIFF_MIN_H, Math.round(next)));
              host.style.setProperty("--dgit-diffh", live + "px");
              dragW.diff = live;
            },
            finish: () => {
              pane.dataset.drag = "0";
              dragW.diff = null;
              writeLS(DIFF_H_KEY, live);
              uiBus.set({ ...uiBus.getSnapshot(), diffH: live });
            },
            cursor: "ns-resize"
          });
        };

        let body = null;
        {
          let main;
          if (data.loading && data.commits.length === 0) main = React.createElement("div", { className: "dgit-status" }, data.checkingOut ? t("checkout") : t("loading"));
          else if (data.error === "noWorkspace" || data.error === "noSession") main = React.createElement("div", { className: "dgit-empty" }, t(data.error));
          else if (!data.repo && data.cwd !== "") main = React.createElement(InitPanel);
          else if (data.error && data.commits.length === 0) main = React.createElement("div", { className: "dgit-empty" }, t(data.error) === data.error ? data.error : t(data.error));
          else if (displayCommits.length === 0) main = React.createElement("div", { className: "dgit-empty" }, t("empty"));
          else {
            const rows = displayCommits.map((c) => {
              const pills = compactPills(parseDecorations(c.refs));
              const selected = data.selectedHash === c.hash && (!c.repoPath || !data.selectedCommitRepo || c.repoPath === data.selectedCommitRepo);
              return React.createElement("div", {
                key: commitRowKey(c),
                className: "dgit-row",
                role: "button",
                tabIndex: 0,
                "data-hash": c.hash,
                "data-repo": c.repoPath || "",
                "data-on": selected ? "true" : "false",
                onClick: () => loadDetail(c.hash, c.repoPath),
                onKeyDown: (event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  loadDetail(c.hash, c.repoPath);
                },
                onDoubleClick: () => {
                  try {
                    if (c.hash && c.hash !== "WORKING") {
                      Promise.resolve(window.navigator.clipboard.writeText(c.hash)).then(() => showToast(t("copied")), () => {});
                    }
                  } catch {}
                }
              },
                React.createElement("div", { className: "dgit-msg" },
                  pills.map((p, pi) => React.createElement("span", { key: pi, className: "dgit-pill", "data-k": p.kind }, p.name)),
                  React.createElement("span", { className: "dgit-subj", title: c.subject }, c.subject)
                ),
                React.createElement("div", { className: "dgit-author", title: c.email || c.author }, c.author),
                React.createElement("div", { className: "dgit-date" }, formatWhen(c.at, t("today")))
              );
            });
            main = React.createElement("div", { className: "dgit-table" }, rows);
          }

          const detailGrouped = ui.detailGrouped === true;
          const detailOpenDirs = data.detailOpenDirs || {};
          const toggleDetailDir = (dirPath) => {
            const cur = dataBus.getSnapshot();
            const dirs = cur.detailOpenDirs || {};
            const open = dirs[dirPath] !== false;
            setData({ detailOpenDirs: { ...dirs, [dirPath]: !open } });
          };
          const renderDetailFileRow = (f, depth, hasDirs) => {
            const st = String(f.status || "M").charAt(0);
            const label = detailGrouped ? baseNameOf(f.path) : f.path;
            const tip = f.orig ? f.orig + " → " + f.path : f.path;
            const pad = detailGrouped ? ((hasDirs ? 22 : 12) + depth * 14) + "px" : undefined;
            return React.createElement("button", {
              key: f.path,
              type: "button",
              className: "dgit-frow",
              tabIndex: -1,
              "data-on": data.historyFile === f.path ? "true" : "false",
              "data-tree": detailGrouped ? "true" : undefined,
              style: pad !== undefined ? { paddingLeft: pad } : undefined,
              title: tip,
              onClick: () => openHistoryFile(f.path)
            },
              React.createElement("span", { className: "dgit-fst", "data-s": st }, st),
              React.createElement("span", { className: "dgit-bname" }, label)
            );
          };
          const renderDetailDir = (entry, depth) => {
            const node = entry.node;
            const paths = commitTreePaths(node);
            const open = detailOpenDirs[node.path] !== false;
            const rows = [React.createElement("button", {
              key: "dir:" + node.path,
              type: "button",
              className: "dgit-ddirrow",
              tabIndex: -1,
              "aria-expanded": open ? "true" : "false",
              style: { paddingLeft: 8 + depth * 14 + "px" },
              title: node.path,
              onMouseDown: (event) => event.preventDefault(),
              onClick: () => toggleDetailDir(node.path)
            },
              React.createElement("span", { className: "dgit-carrow" }, open ? "▾" : "▸"),
              React.createElement(FolderGlyph),
              React.createElement("span", { className: "dgit-cdname" }, entry.label),
              React.createElement("span", { className: "dgit-ccount" }, countLabel(paths.length))
            )];
            if (!open) return rows;
            const dirs = commitTreeDirs(node);
            for (let i = 0; i < dirs.length; i++) {
              const below = renderDetailDir(dirs[i], depth + 1);
              for (let j = 0; j < below.length; j++) rows.push(below[j]);
            }
            const files = commitTreeFiles(node);
            for (let i = 0; i < files.length; i++) rows.push(renderDetailFileRow(files[i], depth + 1, true));
            return rows;
          };
          const renderDetailFiles = (list) => {
            const files = Array.isArray(list) ? list : [];
            if (!detailGrouped) return files.map((f) => renderDetailFileRow(f, 0, false));
            const tree = buildCommitTree(files);
            const dirs = commitTreeDirs(tree);
            const hasDirs = dirs.length > 0;
            const rows = [];
            for (let i = 0; i < dirs.length; i++) {
              const below = renderDetailDir(dirs[i], 0);
              for (let j = 0; j < below.length; j++) rows.push(below[j]);
            }
            const rootFiles = commitTreeFiles(tree);
            for (let i = 0; i < rootFiles.length; i++) rows.push(renderDetailFileRow(rootFiles[i], 0, hasDirs));
            return rows;
          };
          const detail = data.detail && data.selectedHash ? (function () {
            const commit = data.detail.commit || {};
            const subject = String(commit.subject || "").trim();
            let bodyText = String(commit.body || "").trim();
            if (subject !== "" && bodyText.startsWith(subject)) {
              bodyText = bodyText.slice(subject.length).replace(/^\s*\n/, "").trim();
            }
            if (subject !== "" && bodyText === subject) bodyText = "";
            const metaParts = [];
            if (commit.author) metaParts.push(String(commit.author));
            if (commit.at) {
              const when = formatWhen(commit.at, t("today"));
              if (when !== "") metaParts.push(when);
            }
            const shortHash = commit.short || (commit.hash ? String(commit.hash).slice(0, 7) : "");
            if (shortHash !== "") metaParts.push(shortHash);
            const detailFiles = Array.isArray(data.detail.files) ? data.detail.files : [];
            return React.createElement("div", { className: "dgit-detail" },
              React.createElement("div", { className: "dgit-detail-handle", onMouseDown: onDetailSplit }),
              React.createElement("div", { className: "dgit-dbody" },
                React.createElement("div", { className: "dgit-dmeta", title: t("tabMessage") },
                  subject !== "" ? React.createElement("div", { className: "dgit-dmsubj" }, subject) : null,
                  bodyText !== "" ? React.createElement("div", { className: "dgit-dmbody" }, bodyText) : null,
                  metaParts.length > 0 ? React.createElement("div", { className: "dgit-dmmeta" }, metaParts.join(" · ")) : null
                ),
                React.createElement("div", { className: "dgit-dfileshead" },
                  React.createElement("span", null, t("files")),
                  React.createElement("span", { className: "dgit-ccount" }, String(detailFiles.length)),
                  React.createElement("span", { className: "dgit-spacer" }),
                  React.createElement("button", {
                    type: "button",
                    className: "dgit-iconbtn",
                    "data-on": detailGrouped ? "true" : "false",
                    "aria-pressed": detailGrouped ? "true" : "false",
                    title: detailGrouped ? t("flatList") : t("groupByDir"),
                    "aria-label": detailGrouped ? t("flatList") : t("groupByDir"),
                    onClick: () => {
                      const cur = uiBus.getSnapshot();
                      const next = cur.detailGrouped !== true;
                      writeLS(DETAIL_GROUP_KEY, next ? "1" : "0");
                      uiBus.set({ ...cur, detailGrouped: next });
                    }
                  }, React.createElement(ViewGlyph, { grouped: detailGrouped }))
                ),
                React.createElement("div", { className: "dgit-dfiles" },
                  renderDetailFiles(detailFiles)
                )
              )
            );
          })() : null;
          // Inline working-changes editor replaces the old commit window.
          const workPane = commitOpen
            ? React.createElement(WorkingChanges, { onSplit: onDetailSplit, activePath: data.historyFile })
            : detail;
          // The diff lives in a bottom pane spanning the log + detail width,
          // half the right column's height by default and resizable.
          const diffPane = data.historyFile
            ? React.createElement("div", { className: "dgit-diffpane" },
                React.createElement("div", { className: "dgit-diffsplit", onMouseDown: onDiffSplit }),
                React.createElement("div", { className: "dgit-diffhead" },
                  React.createElement("strong", { title: data.historyFile }, baseNameOf(data.historyFile)),
                  React.createElement("span", { className: "dgit-dpath" }, data.historyFile),
                  React.createElement("span", { className: "dgit-spacer" }),
                  React.createElement("button", {
                    type: "button",
                    className: "dgit-iconbtn",
                    style: { width: 20, height: 20 },
                    title: t("prevFile") + " (↑)",
                    disabled: data.diffLoading,
                    onClick: () => stepHistoryFile(-1)
                  }, React.createElement(IconChev, { up: true })),
                  React.createElement("button", {
                    type: "button",
                    className: "dgit-iconbtn",
                    style: { width: 20, height: 20 },
                    title: t("nextFile") + " (↓)",
                    disabled: data.diffLoading,
                    onClick: () => stepHistoryFile(1)
                  }, React.createElement(IconChev, { up: false })),
                  React.createElement("button", {
                    type: "button",
                    className: "dgit-jumpbtn",
                    title: data.sourceView
                      ? withChord(t("backToDiff"), "git.jumpToSource")
                      : t("jumpSource", { key: gitChordLabel("git.jumpToSource") }),
                    onClick: () => jumpToSourceFile(data.historyFile, jumpRef.current)
                  }, data.sourceView ? t("backToDiff") : gitChordLabel("git.jumpToSource"))
                ),
                data.sourceView
                  ? React.createElement(SourceView, { view: data.sourceView })
                  : React.createElement(DiffView, { text: data.diffText, loading: data.diffLoading, jumpRef, viewKey: data.diffPath })
              )
            : null;

          const dirtyCount = Array.isArray(data.files) ? data.files.length : 0;
          body = React.createElement(React.Fragment, null,
            React.createElement("div", { className: "dgit-tools" },
              React.createElement("div", { className: "dgit-search" },
                React.createElement(IconSearch, null),
                React.createElement("input", {
                  value: data.query,
                  placeholder: t("search"),
                  onChange: (event) => scheduleLoad({ query: event.target.value }, { logOnly: true })
                }),
                data.query !== "" ? React.createElement("button", {
                  type: "button",
                  className: "dgit-clearbtn",
                  title: t("clear"),
                  "aria-label": t("clear"),
                  onClick: () => scheduleLoad({ query: "" }, { logOnly: true })
                }, "×") : null
              ),
              React.createElement("select", {
                className: "dgit-sel",
                value: data.author,
                onChange: (event) => scheduleLoad({ author: event.target.value }, { logOnly: true })
              },
                React.createElement("option", { value: "" }, t("user")),
                authors.map((a) => React.createElement("option", { key: a, value: a }, a))
              ),
              React.createElement("select", {
                className: "dgit-sel",
                value: data.since,
                onChange: (event) => scheduleLoad({ since: event.target.value }, { logOnly: true })
              }, sinceOptions.map((o) => React.createElement("option", { key: o.id, value: o.id }, o.label))),
              React.createElement("button", {
                type: "button",
                className: "dgit-commitbtn",
                "data-dirty": dirtyCount > 0 ? "1" : "0",
                title: t("commitHint"),
                "aria-label": t("commitTitle"),
                onClick: () => openCommit()
              },
                React.createElement(IconCommit, null),
                React.createElement("span", { className: "dgit-clabel" }, t("commitTitle")),
                dirtyCount > 0 ? React.createElement("span", { className: "dgit-commitcount" }, String(dirtyCount)) : null
              ),
              React.createElement("button", {
                type: "button",
                className: "dgit-iconbtn dgit-tip",
                "data-tip": t("cherry"),
                title: t("cherry"),
                "aria-label": t("cherry"),
                onClick: () => cherryPick()
              }, React.createElement(IconCherry, null)),
              (function () {
                const repoName = currentRepoName();
                const rebase = readPullRebase();
                const pullLabel = withChord(repoName ? t(rebase ? "pullRebaseRepo" : "pullRepo", { name: repoName }) : t(rebase ? "pullRebase" : "pull"), "git.pull");
                const pushLabel = withChord(repoName ? t("pushRepo", { name: repoName }) : t("push"), "git.push");
                return React.createElement(React.Fragment, null,
                  React.createElement("button", {
                    type: "button",
                    className: "dgit-textbtn dgit-tip",
                    "data-tip": pullLabel,
                    title: pullLabel,
                    "aria-label": pullLabel,
                    disabled: data.pulling,
                    onClick: () => pull(),
                    onContextMenu: (event) => openRemoteMenu(event, "pull")
                  }, t("pull")),
                  React.createElement("button", {
                    type: "button",
                    className: "dgit-textbtn dgit-tip",
                    "data-tip": pushLabel,
                    title: pushLabel,
                    "aria-label": pushLabel,
                    disabled: data.pushing,
                    onClick: () => push(),
                    onContextMenu: (event) => openRemoteMenu(event, "push")
                  }, t("push")),
                  React.createElement("button", {
                    type: "button",
                    className: "dgit-iconbtn dgit-tip",
                    "data-tip": t("refreshStatus"),
                    title: t("refreshStatus"),
                    "aria-label": t("refreshStatus"),
                    disabled: data.loading,
                    onClick: () => load({ quiet: true, rescan: true })
                  }, React.createElement(IconRefresh, null))
                );
              }())
            ),
            React.createElement("div", { className: "dgit-body" },
              React.createElement("div", { className: "dgit-left" },
                // Filled by the portal effect below, outside this React tree:
                // a re-render here must not touch a tree the user is pointing at.
                React.createElement("div", { className: "dgit-btree", ref: btreeHostRef })
              ),
              React.createElement("div", { className: "dgit-bsplit", onMouseDown: onBranchSplit }),
              React.createElement("div", { className: "dgit-right" },
                React.createElement("div", { className: "dgit-top" }, main, workPane),
                diffPane
              )
            )
          );
        }

        return React.createElement("div", {
          ref: hostRef,
          className: "dgit-shell",
          style: hostStyle
        },
          body,
          data.repo && data.operation && data.operation.kind !== "" ? React.createElement(OperationBar, {
            kind: data.operation.kind,
            conflicted: data.conflicted,
            busy: data.opBusy === true,
            onContinue: () => runOperation("continue"),
            onAbort: () => runOperation("abort")
          }) : null,
          ui.toast ? React.createElement("div", { className: ui.warn ? "dgit-toast dgit-warn" : "dgit-toast" }, ui.toast) : null,
          data.menu ? (createPortal || ((node) => node))(React.createElement("div", {
            className: "dgit-menu",
            style: { left: Math.min(data.menu.x, window.innerWidth - 220), top: Math.min(data.menu.y, window.innerHeight - 160) },
            onClick: (event) => event.stopPropagation(),
            onMouseDown: (event) => event.stopPropagation()
          },
            data.menu.panel === "pull" || data.menu.panel === "push" ? (function () {
              const repoName = currentRepoName();
              const multi = Array.isArray(data.repos) && data.repos.length > 1;
              if (data.menu.panel === "pull") {
                const rebase = readPullRebase();
                const currentLabel = repoName ? t("pullRepo", { name: repoName }) : t("pullMerge");
                const rebaseLabel = repoName ? t("pullRebaseRepo", { name: repoName }) : t("pullRebase");
                return React.createElement(React.Fragment, null,
                  React.createElement("button", { type: "button", "data-on": rebase ? undefined : "true", onClick: () => pull({ rebase: false }) }, currentLabel),
                  React.createElement("button", { type: "button", "data-on": rebase ? "true" : undefined, onClick: () => pull({ rebase: true }) }, rebaseLabel),
                  multi ? React.createElement("div", { className: "dgit-menurule" }) : null,
                  multi ? React.createElement("button", { type: "button", onClick: () => pull({ all: true, rebase }) }, t("pullAll") + " (" + t(rebase ? "pullRebase" : "pullMerge") + ")") : null
                );
              }
              return React.createElement(React.Fragment, null,
                React.createElement("button", { type: "button", onClick: () => push() }, repoName ? t("pushRepo", { name: repoName }) : t("push")),
                multi ? React.createElement("div", { className: "dgit-menurule" }) : null,
                multi ? React.createElement("button", { type: "button", onClick: () => push({ all: true }) }, t("pushAll")) : null
              );
            }()) : React.createElement(React.Fragment, null,
              React.createElement("button", { type: "button", onClick: () => openNewBranch(data.menu.ref, data.menu.repoPath) }, t("newBranch")),
              // Rename and the delete label key off the row's own kind rather than
              // a "/" in the name: a remote-tracking branch must not be renamed,
              // and a local `feature/x` must not be reported as a remote delete.
              data.menu.headOnly || data.menu.kind === "remote" ? null : React.createElement("button", { type: "button", onClick: () => openRenameBranch(data.menu.ref, data.menu.current, data.menu.repoPath) }, t("renameBranch")),
              data.menu.headOnly ? null : React.createElement("button", { type: "button", onClick: () => checkout(data.menu.ref, data.menu.repoPath) }, t("checkoutMenu")),
              data.menu.headOnly || data.menu.current ? null : React.createElement("button", { type: "button", onClick: () => mergeRef(data.menu.ref, data.menu.repoPath) }, t("merge") + (data.head ? " (" + data.head + ")" : "")),
              data.menu.headOnly || data.menu.current ? null : React.createElement("button", { type: "button", onClick: () => deleteBranch(data.menu.ref, data.menu.kind, data.menu.repoPath) }, data.menu.kind === "remote" ? t("deleteRemote") : t("deleteBranch"))
            )
          ), document.body) : null,
          (data.newBranch || data.rename) ? (createPortal || ((node) => node))(React.createElement(NameDialog, null), document.body) : null,
          (createPortal || ((node) => node))(React.createElement(ConfirmDialog, null), document.body)
        );
      }

      if (typeof createRoot !== "function") {
        console.error("dsh-git-manager: react-dom createRoot unavailable");
        return;
      }

      let host = null;
      let root = null;
      const tabHosts = new Set();
      const teardown = () => {
        settleConfirm(false);
        freshHost = null;
        if (root !== null) {
          try { root.unmount(); } catch {}
          root = null;
        }
        if (host !== null) {
          try { if (host.parentNode) host.parentNode.removeChild(host); } catch {}
          host = null;
        }
      };
      const sidebarOpen = () => {
        const sidebar = sidebarRightService();
        try {
          return sidebar !== undefined && typeof sidebar.isExpanded === "function" && sidebar.isExpanded() === true;
        } catch {
          return false;
        }
      };
      const activeTabHost = () => {
        let found = null;
        for (const el of tabHosts) {
          if (el !== null && el !== undefined && el.isConnected === true) found = el;
        }
        return found;
      };
      // Standalone Git is a right-sidebar tab of its own: it is visible while
      // its tab body is mounted and the column is open.
      const gitVisible = () => dockOpen() && sidebarOpen() && activeTabHost() !== null;
      const markVisible = (on) => {
        const ui = uiBus.getSnapshot();
        if (ui.visible === (on === true)) return;
        uiBus.set({ ...ui, visible: on === true });
      };

      // Panes this call created and has not seen published by the editor yet.
      // `createRoot(...).render()` only queues the work, so right after creating
      // the host `host.isConnected` is false and a retry in between would tear the
      // tree down and render another one — visible as a flash of the whole panel.
      let freshHost = null;

      const ensureDock = () => {
        if (!dockOpen()) {
          if (host !== null) teardown();
          return false;
        }
        const target = activeTabHost();
        if (target === null) {
          if (host !== null) teardown();
          return false;
        }
        if (host !== null && host.parentNode !== target && host.isConnected !== true) teardown();
        const stale = target.querySelectorAll(".dgit-host");
        for (let i = 0; i < stale.length; i++) {
          if (stale[i] === host) continue;
          try { stale[i].parentNode.removeChild(stale[i]); } catch {}
        }
        if (host !== null && root !== null && host.parentNode === target) {
          host.dataset.dock = "1";
          freshHost = null;
          return true;
        }
        if (host === null || root === null) {
          if (host !== null) teardown();
          host = document.createElement("div");
          host.className = "dgit-host";
          host.dataset.dock = "1";
          target.appendChild(host);
          freshHost = host;
          root = createRoot(host);
          root.render(React.createElement(Dock));
          return true;
        }
        host.dataset.dock = "1";
        target.appendChild(host);
        return true;
      };

      /**
       * Open or close the bottom dock.
       *
       * Closing it leaves the editor alone — only the dock goes away, which is
       * the point of not making Git a workspace of its own.
       */
      const dockOpen = () => dockBus.getSnapshot().open === true;
      const setDockOpen = (on) => {
        const value = on === true;
        writeLS(DOCK_KEY, value ? "1" : "0");
        const snap = dockBus.getSnapshot();
        if (snap.open !== value) dockBus.set({ ...snap, open: value });
      };
      // The host's tab layout persists whether the Git tab is open; the dock
      // flag follows the mounted tab body instead of a separate stored flag.

      // While the dock is opening, the editor overlay is still mounting, so the
      // pane it reserves does not exist yet. Retry until the host lands in it.
      let dockAttachTimer = 0;
      const scheduleDockAttach = () => {
        if (dockAttachTimer !== 0) window.clearInterval(dockAttachTimer);
        let tries = 0;
        dockAttachTimer = window.setInterval(() => {
          tries += 1;
          ensureDock();
          const target = activeTabHost();
          const docked = target !== null && host !== null && host.parentNode === target;
          if ((docked || tries > 50) && dockAttachTimer !== 0) {
            window.clearInterval(dockAttachTimer);
            dockAttachTimer = 0;
          }
        }, 100);
      };
      /** Show the Git panel by opening (or focusing) its right-sidebar tab. */
      const openGitPanel = () => {
        const sidebar = sidebarRightService();
        if (sidebar === undefined || sidebar === null || typeof sidebar.openTab !== "function") return false;
        try {
          if (typeof sidebar.isExpanded === "function" && !sidebar.isExpanded()) sidebar.toggleExpanded();
          sidebar.openTab(GIT_KIND);
          return true;
        } catch (err) {
          console.error("dsh-git openGitPanel:", err);
          return false;
        }
      };
      const closeGitTabs = () => {
        const sidebar = sidebarRightService();
        if (sidebar === undefined || sidebar === null || typeof sidebar.close !== "function") return;
        const tabs = [];
        try {
          const mounted = sidebar.mounted;
          const sessionId = mounted && typeof mounted.getSnapshot === "function" ? mounted.getSnapshot() : undefined;
          if (typeof sidebar.tabsIn === "function" && typeof sessionId === "string" && sessionId !== "") {
            const records = sidebar.tabsIn(sessionId);
            if (Array.isArray(records)) for (const row of records) if (row && row.kind === GIT_KIND) tabs.push(row);
          }
        } catch {}
        if (tabs.length === 0) {
          try {
            const active = typeof sidebar.active === "function" ? sidebar.active() : undefined;
            if (active && active.kind === GIT_KIND) tabs.push(active);
          } catch {}
        }
        for (const tab of tabs) {
          try { sidebar.close(tab.id); } catch {}
        }
      };
      const leaveGitPanel = () => {
        settleConfirm(false);
        closeGitTabs();
        setDockOpen(false);
        markVisible(false);
        closeCommit();
      };
      const collapseSidebar = () => {
        const sidebar = sidebarRightService();
        if (sidebar === undefined || sidebar === null || typeof sidebar.toggleExpanded !== "function") return false;
        try {
          if (typeof sidebar.isExpanded === "function" && sidebar.isExpanded() !== true) return false;
          sidebar.toggleExpanded();
          return true;
        } catch { return false; }
      };
      const toggleGitPanel = () => {
        if (gitVisible() && sidebarOpen()) {
          // A second press closes the right sidebar directly; the Git tab and
          // its dock state stay put for the next open.
          closeCommit();
          if (collapseSidebar()) return;
          leaveGitPanel();
          return;
        }
        openGitPanel();
      };
      const revealGit = () => { openGitPanel(); };
      const enterGitFullscreen = () => { openGitPanel(); };
      const toggleGitFullscreen = () => { toggleGitPanel(); };

      const gitPanelApi = {
        toggle: () => toggleGitPanel(),
        open: () => openGitPanel(),
        close: () => leaveGitPanel(),
        fullscreen: () => toggleGitFullscreen()
      };
      window.__dshGitStandalonePanel = gitPanelApi;
      try { window.dispatchEvent(new CustomEvent("dsh-git-standalone-ready")); } catch {}

      let registered = false;
      const registerTypes = () => {
        let tabs;
        let slots;
        try { tabs = ctx.get("sidebarRightTabs") || ctx.sidebarRightTabs; } catch { tabs = undefined; }
        try { slots = ctx.get("slots") || ctx.slots; } catch { slots = undefined; }
        if (registered || !tabs || typeof tabs.register !== "function" || !slots || typeof slots.inject !== "function") return false;
        registered = true;
        ctx.effect(() => tabs.register({
          id: GIT_ID,
          kind: GIT_KIND,
          priority: "extension",
          title: () => "Git"
        }), "dsh-git: git tab type");
        ctx.effect(() => slots.inject("sidebar.right.pane.tab", () => slots.register({
          name: "sidebar.right.pane.tab",
          key: GIT_ID
        }, GitTabBody)), "dsh-git: git tab body");
        ctx.effect(() => slots.inject("sidebar.right.pane.tab.title", () => slots.register({
          name: "sidebar.right.pane.tab.title",
          key: GIT_ID
        }, GitTabTitle)), "dsh-git: git tab title");
        return true;
      };
      if (!registerTypes()) {
        let regTries = 0;
        const timer = window.setInterval(() => {
          regTries += 1;
          if (registerTypes() || regTries >= 120) window.clearInterval(timer);
        }, 250);
        ctx.effect(() => () => window.clearInterval(timer));
      }

      function GitTabIcon() {
        return React.createElement("svg", {
          width: 16, height: 16, viewBox: "0 0 16 16", fill: "none",
          stroke: "currentColor", strokeWidth: 1.25, strokeLinecap: "round", strokeLinejoin: "round",
          "aria-hidden": true, style: { flex: "none" }
        },
          React.createElement("circle", { cx: "4.5", cy: "4", r: "1.75" }),
          React.createElement("circle", { cx: "4.5", cy: "12", r: "1.75" }),
          React.createElement("circle", { cx: "11.5", cy: "4", r: "1.75" }),
          React.createElement("path", { d: "M4.5 5.75v4.5" }),
          React.createElement("path", { d: "M11.5 5.75v1.5a4.75 4.75 0 0 1-4.75 4.75h-.5" })
        );
      }

      function GitTabTitle() {
        return React.createElement(React.Fragment, null, React.createElement(GitTabIcon), "Git");
      }
      function GitTabBody() {
        const bodyRef = React.useRef(null);
        React.useEffect(() => {
          const el = bodyRef.current;
          if (!el) return undefined;
          tabHosts.add(el);
          setDockOpen(true);
          ensureDock();
          return () => {
            tabHosts.delete(el);
            if (tabHosts.size === 0) setDockOpen(false);
            ensureDock();
          };
        }, []);
        return React.createElement("div", { className: "dgit-tabpage", ref: bodyRef });
      }

      const stopUi = uiBus.subscribe(() => { ensureDock(); });

      const onGitEvent = (event) => {
        const action = event && event.detail ? event.detail.action : "";
        if (action === "toggleGit") toggleGitFullscreen();
        else if (action === "gitPull") {
          revealGit();
          pull();
        } else if (action === "gitPullAll") {
          revealGit();
          pull({ all: true });
        } else if (action === "gitPush") {
          revealGit();
          push();
        } else if (action === "gitPushAll") {
          revealGit();
          push({ all: true });
        }
      };
      window.addEventListener("dsh-git-standalone", onGitEvent);
      let sawToggleDown = false;
      const onGitKey = (event) => {
        if (window.__dshShortcutCapture === true) return;
        if (event.isComposing === true || event.keyCode === 229) return;
        let action = "";
        if (toggleHeld(event)) {
          sawToggleDown = true;
          action = "toggleGit";
        } else if (!gitVisible()) return;
        else if (gitChordHeld("git.pullAll", event)) action = "gitPullAll";
        else if (gitChordHeld("git.pull", event)) action = "gitPull";
        else if (gitChordHeld("git.pushAll", event)) action = "gitPushAll";
        else if (gitChordHeld("git.push", event)) action = "gitPush";
        else return;
        const focus = event.target;
        const tag = focus && focus.tagName;
        // ⌘9 toggles the panel even from a text box. The remote chords never
        // fire while typing: they would steal the key from an input.
        const editable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT"
          || (focus && focus.isContentEditable === true);
        if (action !== "toggleGit" && editable) return;
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
        window.dispatchEvent(new CustomEvent("dsh-git-standalone", { detail: { action } }));
      };
      const onGitUp = (event) => {
        if (window.__dshShortcutCapture === true) return;
        if (event.isComposing === true || event.keyCode === 229) return;
        if (!toggleHeld(event)) return;
        if (sawToggleDown) {
          sawToggleDown = false;
          return;
        }
        window.dispatchEvent(new CustomEvent("dsh-git-standalone", { detail: { action: "toggleGit" } }));
      };
      // Capture phase on window only. A second document-phase pair made the
      // keyup fire twice: window consumed sawToggleDown, then document saw a
      // fresh toggle and dispatched again, closing the panel it just opened.
      window.addEventListener("keydown", onGitKey, true);
      window.addEventListener("keyup", onGitUp, true);
      // The first callback runs immediately. `gitWasShowing` starts false so that
      // call cannot release a fullscreen the user set while looking at files.
      let gitWasShowing = false;
      let openSyncTimer = 0;
      const scheduleOpenSync = () => {
        if (openSyncTimer !== 0) window.clearTimeout(openSyncTimer);
        openSyncTimer = window.setTimeout(() => {
          openSyncTimer = 0;
          syncSession();
        }, 40);
      };
      const syncGitChrome = () => {
        const showing = gitVisible();
        const entered = showing && !gitWasShowing;
        gitWasShowing = showing;
        markVisible(showing);
        ensureDock();
        if (entered) scheduleDockAttach();
        // Opening the dock, or switching onto it, has to load. Coalesced with
        // `openGitPanel` via `openSyncTimer` so opening does not fire twice.
        if (entered) scheduleOpenSync();
      };
      const stopDock = dockBus.subscribe(() => { syncGitChrome(); });

      ensureDock();
      // Retry briefly until the Git tab body is mounted and owns a host node.
      /**
       * Reconcile tick (15s, skipped while hidden or off-screen):
       * syncs active repo follow + session/git status in one timer instead of two.
       */
      const syncVisible = () => {
        const showing = gitVisible();
        if (uiBus.getSnapshot().visible !== showing) markVisible(showing);
        return showing;
      };
      const reconcileTimer = window.setInterval(() => {
        if (document.hidden === true) return;
        if (!syncVisible()) return;
        ensureDock();
        const snap = dataBus.getSnapshot();
        if (!snap.repoPinned && Array.isArray(snap.repos) && snap.repos.length >= 2) {
          const hit = repoForFile(snap.repos, activeFileAbs());
          if (hit && hit !== snap.repoPath) {
            load({ repoPath: hit });
            return;
          }
        }
        syncSession();
      }, 15000);
      // Coming back to the window (or the tab) should not wait out the 15s
      // poll for external commits/checkouts to show up.
      let wakeTimer = 0;
      const onWake = () => {
        if (document.hidden === true || wakeTimer !== 0) return;
        wakeTimer = window.setTimeout(() => {
          wakeTimer = 0;
          if (!syncVisible()) return;
          syncSession();
        }, 120);
      };
      window.addEventListener("focus", onWake);
      document.addEventListener("visibilitychange", onWake);
      ctx.effect(() => () => {
        try { stopUi(); } catch {}
        try { stopDock(); } catch {}
        if (dockAttachTimer !== 0) window.clearInterval(dockAttachTimer);
        window.removeEventListener("dsh-git-standalone", onGitEvent);
        window.removeEventListener("keydown", onGitKey, true);
        window.removeEventListener("keyup", onGitUp, true);
        window.removeEventListener("focus", onWake);
        document.removeEventListener("visibilitychange", onWake);
        if (wakeTimer !== 0) window.clearTimeout(wakeTimer);
        window.clearInterval(reconcileTimer);
        if (selectionTimer !== 0) window.clearTimeout(selectionTimer);
        if (openSyncTimer !== 0) window.clearTimeout(openSyncTimer);
        if (countsTimer !== 0) window.clearTimeout(countsTimer);
        if (genController !== null) { try { genController.abort(); } catch {} genController = null; }
        if (searchTimer) window.clearTimeout(searchTimer);
        if (toastTimer) window.clearTimeout(toastTimer);
        teardown();
        if (window.__dshGitStandalonePanel === gitPanelApi) {
          try { delete window.__dshGitStandalonePanel; } catch { window.__dshGitStandalonePanel = undefined; }
        }
      });
    }

    exports.apply = apply;
    exports.inject = ["slots"];
    return module.exports;
  }
});
