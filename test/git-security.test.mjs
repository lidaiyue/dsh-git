import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { promisify } from "node:util";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadDiff, loadLog, loadState, parseStatusV2 } from "../lib/git/git.js";
import { pushArgs, withRepoLock } from "../lib/git/ops.js";
import { buildPayload, collectChangeSet, parseNameStatus } from "../lib/git/message.js";
import { json, parseJson, redact } from "../lib/http.js";
import { connectionVerdict, requestTrustDecision } from "../lib/request-trust.js";
import { isForbiddenPath, isSecretFile, isSecretPath } from "../lib/secret.js";
import { createWorkspaceGate } from "../lib/trust.js";

const execFileAsync = promisify(execFile);

async function runGit(cwd, args) {
  const { stdout } = await execFileAsync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  return stdout.trim();
}

async function makeRepo(prefix = "dsh-git-sec-") {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  await runGit(dir, ["init"]);
  await runGit(dir, ["config", "user.name", "Test"]);
  await runGit(dir, ["config", "user.email", "test@example.com"]);
  await writeFile(join(dir, "a.txt"), "hello\n");
  await runGit(dir, ["add", "a.txt"]);
  await runGit(dir, ["commit", "-m", "initial [regex-test]"]);
  return dir;
}

test("loadDiff blocks secret files (.env, *.pem, environments.local.json, id_rsa, etc.)", async () => {
  const dir = await makeRepo();
  try {
    const secretFiles = [
      [".env", "SECRET=abc\n"],
      [".env.local", "SECRET=local\n"],
      ["cert.pem", "-----BEGIN PRIVATE KEY-----\n"],
      ["private.key", "KEYDATA\n"],
      ["environments.local.json", "{\"token\":\"xyz\"}\n"],
      ["connection.json", "{\"password\":\"pw\"}\n"],
      ["id_rsa", "SSHKEY\n"],
      ["nested/environments.local.json", "{\"apiKey\":\"123\"}\n"]
    ];
    await mkdir(join(dir, "nested"), { recursive: true });
    for (const [rel, body] of secretFiles) {
      await writeFile(join(dir, rel), body);
    }

    // Untracked secret files must be blocked with secret-path
    for (const [rel] of secretFiles) {
      const res = await loadDiff(dir, "WORKING", rel);
      assert.equal(res.ok, false, `expected ${rel} to be blocked`);
      assert.equal(res.error, "secret-path", `expected secret-path for ${rel}`);
    }

    // Tracked & modified secret files must also be blocked (not only untracked/symlinks)
    await runGit(dir, ["add", ".env", "cert.pem", "environments.local.json"]);
    await runGit(dir, ["commit", "-m", "add secrets"]);
    const commitHash = await runGit(dir, ["rev-parse", "HEAD"]);
    await writeFile(join(dir, ".env"), "SECRET=modified\n");
    await writeFile(join(dir, "cert.pem"), "MODIFIED-PEM\n");

    for (const rel of [".env", "cert.pem", "environments.local.json"]) {
      const working = await loadDiff(dir, "WORKING", rel);
      assert.equal(working.ok, false);
      assert.equal(working.error, "secret-path");

      const historical = await loadDiff(dir, commitHash, rel);
      assert.equal(historical.ok, false);
      assert.equal(historical.error, "secret-path");
    }

    // Symlink pointing to a secret file must not leak content via readAsAddedDiff
    await symlink(".env", join(dir, "harmless-link.txt"));
    const linkDiff = await loadDiff(dir, "WORKING", "harmless-link.txt");
    assert.equal(linkDiff.ok, true);
    assert.equal(linkDiff.diff, "");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("pushArgs rejects option-like remotes and invalid branches, and emits -- separator", () => {
  const maliciousRemote = pushArgs({
    tracked: false,
    branch: "main",
    remotes: ["--receive-pack=touch /tmp/pwned"]
  });
  assert.equal(maliciousRemote.ok, false);
  assert.equal(maliciousRemote.error, "ref-invalid");

  const optionBranch = pushArgs({
    tracked: false,
    branch: "--force",
    remotes: ["origin"]
  });
  assert.equal(optionBranch.ok, false);
  assert.equal(optionBranch.error, "ref-invalid");

  const badBranch = pushArgs({
    tracked: false,
    branch: "feat..bad",
    remotes: ["origin"]
  });
  assert.equal(badBranch.ok, false);
  assert.equal(badBranch.error, "ref-invalid");

  const valid = pushArgs({
    tracked: false,
    branch: "feature/login",
    remotes: ["upstream", "origin"]
  });
  assert.deepEqual(valid, {
    ok: true,
    args: ["push", "-u", "--", "origin", "refs/heads/feature/login"]
  });

  const tracked = pushArgs({ tracked: true, branch: "main", remotes: ["origin"] });
  assert.deepEqual(tracked, { ok: true, args: ["push"] });
});

test("message.js handles renames, excludes .env -> public.txt secret renames, and supports unborn repos", async () => {
  // Unit check parseNameStatus
  const parsed = parseNameStatus("R100\t.env\tpublic.txt\nM\tsrc/app.js\n");
  assert.deepEqual(parsed, [
    { status: "R100", orig: ".env", path: "public.txt" },
    { status: "M", orig: "", path: "src/app.js" }
  ]);

  // Integration check: secret rename (.env -> public.txt) + normal rename (a.txt -> b.txt)
  const dir = await makeRepo();
  try {
    const baseContent = "line 1\nline 2\nline 3\nline 4\nline 5\n";
    await writeFile(join(dir, "a.txt"), baseContent);
    await writeFile(join(dir, ".env"), "SUPER_SECRET_TOKEN=leaked-value-999\n");
    await runGit(dir, ["add", "a.txt", ".env"]);
    await runGit(dir, ["commit", "-m", "track env and multi-line file"]);

    await runGit(dir, ["mv", ".env", "public.txt"]);
    await runGit(dir, ["mv", "a.txt", "b.txt"]);
    await writeFile(join(dir, "b.txt"), baseContent + "renamed line\n");
    await runGit(dir, ["add", "b.txt"]);

    const cs = await collectChangeSet(dir, { includeUntracked: true });
    assert.equal(cs.staged, true);
    assert.equal(cs.unborn, false);
    assert.equal(cs.files.some((f) => f.orig === ".env" || f.path === "public.txt"), false);
    const renamed = cs.files.find((f) => f.path === "b.txt");
    assert.ok(renamed, "normal renamed file should be present");
    assert.equal(renamed.orig, "a.txt");
    assert.ok(cs.diff.includes("renamed line"), "diff should include normal renamed file changes");
    assert.equal(cs.diff.includes("leaked-value-999"), false, "secret content must never appear in diff");
    assert.equal(cs.diff.includes("public.txt"), false, "renamed secret destination must not appear in diff");

    const payload = buildPayload(cs);
    assert.ok(payload.changedFiles.some((row) => row.includes("a.txt -> b.txt")));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // Unborn repo: staged file + secret file + untracked file, no commits yet
  const unbornDir = await mkdtemp(join(tmpdir(), "dsh-git-unborn-"));
  try {
    await runGit(unbornDir, ["init"]);
    await writeFile(join(unbornDir, "index.js"), "export const x = 1;\n");
    await writeFile(join(unbornDir, ".env"), "UNBORN_SECRET=xyz\n");
    await writeFile(join(unbornDir, "notes.txt"), "todo\n");
    await runGit(unbornDir, ["add", "index.js", ".env"]);

    const cs = await collectChangeSet(unbornDir, { includeUntracked: true });
    assert.equal(cs.unborn, true);
    assert.equal(cs.staged, true);
    assert.deepEqual(cs.files.map((f) => f.path), ["index.js"]);
    assert.ok(cs.diff.includes("export const x = 1;"));
    assert.equal(cs.diff.includes("UNBORN_SECRET"), false);
    assert.deepEqual(cs.untracked, ["notes.txt"]);
  } finally {
    await rm(unbornDir, { recursive: true, force: true });
  }
});

test("parseStatusV2 parses NUL-delimited records with tabs, quotes, backslashes, newlines, and renames", async () => {
  const sample = [
    "# branch.oid 0123456789abcdef0123456789abcdef01234567",
    "# branch.head main",
    "1 .M N... 100644 100644 100644 1111111 2222222 dir/a  b\tc\"d\\e.txt",
    "2 R. N... 100644 100644 100644 1111111 2222222 R100 new\tname.txt",
    "old\\name.txt",
    "u UU N... 100644 100644 100644 100644 111 222 333 conflict file.txt",
    "? untracked\nline\"quote\\slash.txt",
    "! ignored.log",
    ""
  ].join("\0");

  const parsed = parseStatusV2(sample);
  assert.equal(parsed.oid, "0123456789abcdef0123456789abcdef01234567");
  assert.equal(parsed.head, "main");
  assert.deepEqual(parsed.files, [
    { xy: ".M", path: "dir/a  b\tc\"d\\e.txt", orig: "" },
    { xy: "R.", path: "new\tname.txt", orig: "old\\name.txt" },
    { xy: "UU", path: "conflict file.txt", orig: "" },
    { xy: "??", path: "untracked\nline\"quote\\slash.txt", orig: "" }
  ]);

  // Real git status --porcelain=v2 -z end-to-end check via loadState
  const dir = await makeRepo();
  try {
    const specialName = "tab\tquote\"back\\space name.txt";
    await writeFile(join(dir, specialName), "hello\n");
    const state = await loadState(dir, true);
    assert.equal(state.ok, true);
    assert.equal(state.repo, true);
    assert.ok(state.files.some((f) => f.xy === "??" && f.path === specialName));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("withRepoLock serializes operations on the same root and recovers after errors", async () => {
  const events = [];
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const p1 = withRepoLock("/tmp/repo-a", async () => {
    events.push("a1-start");
    await sleep(30);
    events.push("a1-end");
    return "first";
  });

  const p2 = withRepoLock("/tmp/repo-a", async () => {
    events.push("a2-start");
    throw new Error("boom");
  });

  const p3 = withRepoLock("/tmp/repo-a", async () => {
    events.push("a3-start");
    await sleep(10);
    events.push("a3-end");
    return "third";
  });

  const pOther = withRepoLock("/tmp/repo-b", async () => {
    events.push("b1-start");
    return "other";
  });

  assert.equal(await p1, "first");
  await assert.rejects(p2, /boom/);
  assert.equal(await p3, "third");
  assert.equal(await pOther, "other");

  assert.ok(events.indexOf("a1-end") < events.indexOf("a2-start"), "a2 must wait for a1");
  assert.ok(events.indexOf("a2-start") < events.indexOf("a3-start"), "a3 must run after failed a2");
  assert.ok(events.indexOf("b1-start") < events.indexOf("a1-end"), "different roots should not block each other");
});

test("request-trust fails closed on invalid connection.admit returns and throwing mounted connection", () => {
  assert.deepEqual(connectionVerdict({ admit: () => null }, {}), { status: 403 });
  assert.deepEqual(connectionVerdict({ admit: () => undefined }, {}), { status: 403 });
  assert.deepEqual(connectionVerdict({ admit: () => true }, {}), { status: 403 });
  assert.deepEqual(connectionVerdict({ admit: () => Promise.resolve({}) }, {}), { status: 403 });
  assert.deepEqual(connectionVerdict({ admit: () => ({ then() {} }) }, {}), { status: 403 });
  assert.deepEqual(connectionVerdict({ admit: () => ({ rejection: 401 }) }, {}), { status: 401 });
  assert.equal(connectionVerdict({ admit: () => ({ peer: { id: "local" } }) }, {}), true);

  // Even for an otherwise valid loopback request, a throwing mounted connection must fail closed with 403.
  const loopbackReq = {
    headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
    socket: { remoteAddress: "127.0.0.1" }
  };
  const throwingCtx = {
    get(name) {
      if (name === "connection") return { admit() { throw new Error("connection-broken"); } };
      return undefined;
    }
  };
  assert.deepEqual(requestTrustDecision(loopbackReq, throwingCtx), { status: 403 });

  // When ctx.get("connection") itself throws, fail closed with 403.
  const throwingGetCtx = {
    get() { throw new Error("connection-lookup-failed"); }
  };
  assert.deepEqual(requestTrustDecision(loopbackReq, throwingGetCtx), { status: 403 });

  // When connection is absent (returns undefined), loopback fallback still works.
  const missingServiceCtx = {
    get() { return undefined; }
  };
  assert.equal(requestTrustDecision(loopbackReq, missingServiceCtx), true);
});

test("secret.js, http.js nosniff/redact, and loadLog fixed-strings work as expected", async () => {
  // secret.js additions & Windows backslash splitting
  for (const name of ["environments.local.json", ".envrc", ".git-credentials", ".pypirc", "AuthKey.p8"]) {
    assert.equal(isSecretFile(name), true, `expected ${name} to be secret`);
  }
  assert.equal(isSecretPath(".kube/config"), true);
  assert.equal(isSecretPath(".docker\\config.json"), true);
  assert.equal(isForbiddenPath(".git\\config"), true);
  assert.equal(isForbiddenPath("a\\.ssh\\id_rsa"), true);

  // http.js redact expanded SECRET_PAIR_RE
  const redacted = redact("db_password=s3cr3t auth token:tok123 api_key=ak_live_1 api-key:ak_live_2");
  assert.equal(redacted.includes("s3cr3t"), false);
  assert.equal(redacted.includes("tok123"), false);
  assert.equal(redacted.includes("ak_live_1"), false);
  assert.equal(redacted.includes("ak_live_2"), false);

  // http.js X-Content-Type-Options: nosniff on json() and 413
  let headers;
  const mockRes = {
    writeHead(_status, h) { headers = h; },
    end() {}
  };
  json(mockRes, 200, { ok: true });
  assert.equal(headers["X-Content-Type-Options"], "nosniff");

  let status413;
  let headers413;
  const req413 = new EventEmitter();
  req413.method = "POST";
  req413.headers = { "content-type": "application/json" };
  req413.pause = () => {};
  req413.destroy = () => {};
  const res413 = {
    writableEnded: false,
    writeHead(s, h) { status413 = s; headers413 = h; },
    end(_body, cb) { this.writableEnded = true; if (cb) cb(); }
  };
  const parsePromise = parseJson(req413, res413, { limit: 8 });
  req413.emit("data", Buffer.from("{\"a\":\"1234567890\"}"));
  assert.equal(await parsePromise, null);
  assert.equal(status413, 413);
  assert.equal(headers413["X-Content-Type-Options"], "nosniff");

  // loadLog treats regex metacharacters as literal strings via --fixed-strings
  const dir = await makeRepo();
  try {
    const logged = await loadLog(dir, { search: "[regex-test]" });
    assert.equal(logged.ok, true);
    assert.equal(logged.commits.length, 1);
    assert.equal(logged.commits[0].subject, "initial [regex-test]");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("loadDiff blocks historical renames from secret paths and disables textconv", async () => {
  const dir = await makeRepo();
  try {
    // Commit a secret file, then rename it to a harmless name
    await writeFile(join(dir, ".env"), "TOP_SECRET_VALUE=should-never-leak\n");
    await runGit(dir, ["add", ".env"]);
    await runGit(dir, ["commit", "-m", "add env"]);

    await runGit(dir, ["mv", ".env", "public.txt"]);
    await writeFile(join(dir, "public.txt"), "TOP_SECRET_VALUE=should-never-leak\nchanged\n");
    await runGit(dir, ["add", "public.txt"]);

    // WORKING mode must block rename from secret path even via normalized aliases
    for (const rel of ["public.txt", "./public.txt", "sub/../public.txt"]) {
      const workingBlocked = await loadDiff(dir, "WORKING", rel);
      assert.equal(workingBlocked.ok, false, `expected WORKING ${rel} to be blocked`);
      assert.equal(workingBlocked.error, "secret-path", `expected secret-path for WORKING ${rel}`);
    }

    await runGit(dir, ["commit", "-m", "rename env to public"]);
    const renameHash = await runGit(dir, ["rev-parse", "HEAD"]);

    // Historical mode must block rename via raw and unnormalized relative paths
    for (const rel of ["public.txt", "./public.txt", "sub/../public.txt"]) {
      const blocked = await loadDiff(dir, renameHash, rel);
      assert.equal(blocked.ok, false, `expected historical ${rel} to be blocked`);
      assert.equal(blocked.error, "secret-path", `expected secret-path for historical ${rel}`);
    }

    // Configure a textconv filter and verify loadDiff does not run it
    await writeFile(join(dir, ".gitattributes"), "*.txt diff=marker\n");
    await runGit(dir, ["config", "diff.marker.textconv", "sh -c 'echo TEXTCONV_RAN'"]);
    await writeFile(join(dir, "a.txt"), "updated\n");
    const working = await loadDiff(dir, "WORKING", "a.txt");
    assert.equal(working.ok, true);
    assert.equal(working.diff.includes("TEXTCONV_RAN"), false);

    await runGit(dir, ["add", "a.txt"]);
    await runGit(dir, ["commit", "-m", "update a"]);
    const updateHash = await runGit(dir, ["rev-parse", "HEAD"]);
    const historical = await loadDiff(dir, updateHash, "a.txt");
    assert.equal(historical.ok, true);
    assert.equal(historical.diff.includes("TEXTCONV_RAN"), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("loadDiff unborn repo only returns cached or untracked non-ignored files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dsh-git-unborn-diff-"));
  try {
    await runGit(dir, ["init"]);
    await writeFile(join(dir, ".gitignore"), "ignored.txt\n");
    await writeFile(join(dir, "ignored.txt"), "secret-ignored\n");
    await writeFile(join(dir, "staged.txt"), "staged-body\n");
    await writeFile(join(dir, "untracked.txt"), "untracked-body\n");
    await runGit(dir, ["add", "staged.txt"]);

    const ignored = await loadDiff(dir, "WORKING", "ignored.txt");
    assert.equal(ignored.ok, true);
    assert.equal(ignored.diff, "");

    const staged = await loadDiff(dir, "WORKING", "staged.txt");
    assert.equal(staged.ok, true);
    assert.ok(staged.diff.includes("+staged-body"));

    const untracked = await loadDiff(dir, "WORKING", "untracked.txt");
    assert.equal(untracked.ok, true);
    assert.ok(untracked.diff.includes("+untracked-body"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("loadLog matches --author literally and invalidates cache on tag updates", async () => {
  const dir = await makeRepo();
  try {
    await runGit(dir, ["config", "user.name", "Bot [ci+1]"]);
    await runGit(dir, ["config", "user.email", "bot@example.com"]);
    await writeFile(join(dir, "b.txt"), "from bot\n");
    await runGit(dir, ["add", "b.txt"]);
    await runGit(dir, ["commit", "-m", "bot commit"]);

    const byAuthor = await loadLog(dir, { author: "Bot [ci+1]" });
    assert.equal(byAuthor.ok, true);
    assert.equal(byAuthor.commits.length, 1);
    assert.equal(byAuthor.commits[0].subject, "bot commit");

    // Populate cache before adding tag, then verify tag decoration appears
    await runGit(dir, ["tag", "v1.0.0"]);
    const afterTag = await loadLog(dir, { author: "Bot [ci+1]" });
    assert.equal(afterTag.ok, true);
    assert.match(afterTag.commits[0].refs, /tag: v1\.0\.0/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createWorkspaceGate fails closed even when DSH_IDEA_OPEN_CWD=1", async () => {
  const prev = process.env.DSH_IDEA_OPEN_CWD;
  process.env.DSH_IDEA_OPEN_CWD = "1";
  try {
    const gate = createWorkspaceGate({ get() { return undefined; } });
    const verdict = await gate.check(tmpdir());
    assert.deepEqual(verdict, { ok: false, error: "cwd-not-workspace" });
  } finally {
    if (prev === undefined) delete process.env.DSH_IDEA_OPEN_CWD;
    else process.env.DSH_IDEA_OPEN_CWD = prev;
  }
});

test("createWorkspaceGate reads v0.4 workspaceRegistry.environments resources and mainDirectory", async () => {
  const mainDir = await mkdtemp(join(tmpdir(), "dsh-git-env-main-"));
  const extraDir = await mkdtemp(join(tmpdir(), "dsh-git-env-extra-"));
  const outsideDir = await mkdtemp(join(tmpdir(), "dsh-git-env-out-"));
  try {
    const registry = {
      list: () => [{ defaultEnvironmentId: "env-1" }, { defaultEnvironmentId: "env-2" }],
      environments: {
        get: (id) => (id === "env-1"
          ? { resources: [{ kind: "dir", path: mainDir }, { kind: "dir", path: extraDir }] }
          : undefined),
        mainDirectory: (id) => (id === "env-2" ? mainDir : undefined)
      }
    };
    const gate = createWorkspaceGate({ get: (k) => (k === "workspaceRegistry" ? registry : undefined) });
    assert.deepEqual(await gate.check(mainDir), { ok: true });
    assert.deepEqual(await gate.check(extraDir), { ok: true });
    assert.deepEqual(await gate.check(outsideDir), { ok: false, error: "cwd-not-workspace" });
  } finally {
    await rm(mainDir, { recursive: true, force: true });
    await rm(extraDir, { recursive: true, force: true });
    await rm(outsideDir, { recursive: true, force: true });
  }
});

test("request-trust accepts v0.4 colon-style uninjected connection:authentication error fallback", () => {
  const loopbackReq = {
    headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
    socket: { remoteAddress: "127.0.0.1" }
  };
  const colonCtx = {
    get(name) {
      if (name === "connection") {
        return { admit() { throw new Error('cannot get property "connection:authentication" without inject'); } };
      }
      return undefined;
    }
  };
  const dotCtx = {
    get(name) {
      if (name === "connection") {
        return { admit() { throw new Error('cannot get property "connection.authentication" without inject'); } };
      }
      return undefined;
    }
  };
  assert.equal(requestTrustDecision(loopbackReq, colonCtx), true);
  assert.equal(requestTrustDecision(loopbackReq, dotCtx), true);
});

test("dsh-git auxiliaryModel integration resolves auxiliary route and falls back when throwing", async () => {
  const { apply } = await import("../lib/git/index.js");
  const repoDir = await makeRepo();
  try {
    await writeFile(join(repoDir, "a.txt"), "changed line\n");
    const routes = new Map();
    const seen = [];
    let shouldThrow = false;
    let boundDescriptor;
    let resolveCalls = 0;
    const resolvedRoutes = [];
    const ctx = {
      get(key) {
        if (key === "workspaceRegistry") return { list: () => [{ defaultEnvironmentId: "env-1" }], environments: { mainDirectory: () => repoDir } };
        if (key === "agentDefaultModel") return { currentSelection: () => ({ provider: "fallback-prov", model: "fallback-model" }) };
        return undefined;
      },
      inject(names, cb) {
        if (names.includes("llm")) {
          cb({
            llm: {
              async *stream(opts) {
                seen.push({ provider: opts.provider, model: opts.model });
                yield { type: "text-delta", text: "chore: update a.txt" };
                yield { type: "finish", reason: "stop" };
              }
            },
            effect(fn) { fn(); }
          });
        } else if (names.includes("auxiliaryModel")) {
          class FakeAux {
            static bindSlot(_ctx, descriptor) {
              boundDescriptor = descriptor;
              return {
                async resolve(primary) {
                  resolveCalls += 1;
                  if (shouldThrow) throw new Error("aux unavailable");
                  const route = { provider: "aux-prov", model: "aux-model" };
                  resolvedRoutes.push({ route, primary: typeof primary === "function" ? primary() : primary });
                  return { route };
                }
              };
            }
          }
          cb({ auxiliaryModel: new FakeAux(), effect(fn) { fn(); } });
        } else if (names.includes("webServer")) {
          cb({
            effect(fn) { fn(); },
            webServer: { register(r) { routes.set(r.path, r.handler); return () => {}; } }
          });
        }
      }
    };
    const gate = createWorkspaceGate(ctx);
    apply(ctx, gate);
    assert.equal(boundDescriptor.id, "git-commit-message");
    assert.equal(boundDescriptor.defaultModel, "auxiliary");
    const handler = routes.get("/plugins/dsh-git/git/generate-message");
    assert.equal(typeof handler, "function");

    const callRoute = async () => {
      const req = new EventEmitter();
      req.method = "POST";
      req.url = "/plugins/dsh-git/git/generate-message";
      req.socket = { remoteAddress: "127.0.0.1" };
      req.headers = { "content-type": "application/json", host: "127.0.0.1:3080", "sec-fetch-site": "same-origin" };
      req.pause = () => {};
      req.destroy = () => {};
      return new Promise((resolve) => {
        let buf = "";
        const res = new EventEmitter();
        res.writableEnded = false;
        res.writeHead = () => {};
        res.write = (chunk) => { buf += String(chunk); };
        res.end = (chunk) => { if (chunk) buf += String(chunk); res.writableEnded = true; resolve(buf); };
        handler(req, res);
        setImmediate(() => {
          req.emit("data", Buffer.from(JSON.stringify({ cwd: repoDir })));
          req.emit("end");
        });
      });
    };

    const out1 = await callRoute();
    assert.equal(resolveCalls, 1);
    assert.deepEqual(resolvedRoutes[0], {
      route: { provider: "aux-prov", model: "aux-model" },
      primary: { provider: "fallback-prov", model: "fallback-model" }
    });
    if (out1.includes('"ok":true')) {
      assert.deepEqual(seen[0], { provider: "aux-prov", model: "aux-model" });
    } else {
      assert.match(out1, /dsh-llm-unavailable/);
    }

    shouldThrow = true;
    const out2 = await callRoute();
    assert.equal(resolveCalls, 2);
    if (out2.includes('"ok":true')) {
      assert.deepEqual(seen[1], { provider: "fallback-prov", model: "fallback-model" });
    } else {
      // Must fall back cleanly instead of failing with the auxiliaryModel error.
      assert.match(out2, /dsh-llm-unavailable/);
      assert.doesNotMatch(out2, /aux unavailable/);
    }
  } finally {
    await rm(repoDir, { recursive: true, force: true });
  }
});
