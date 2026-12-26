import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { doRollback, doInit, doCreateBranch, doOperation, doCommit, doStage } from "../lib/git/ops.js";
import { loadShow, loadDiff } from "../lib/git/git.js";
import { generateCommitMessage } from "../lib/git/message.js";
import { remoteAddressAllowed } from "../lib/request-trust.js";

const execFileAsync = promisify(execFile);

async function runGit(cwd, args) {
  const { stdout } = await execFileAsync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  return stdout.trim();
}

async function makeRepo(prefix = "dsh-git-test-") {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  await runGit(dir, ["init"]);
  await runGit(dir, ["config", "user.name", "Test"]);
  await runGit(dir, ["config", "user.email", "test@example.com"]);
  await writeFile(join(dir, "a.txt"), "hello\n");
  await runGit(dir, ["add", "a.txt"]);
  await runGit(dir, ["commit", "-m", "initial"]);
  return dir;
}

test("doRollback rejects '.' and cleanly rolls back newly staged files", async () => {
  const dir = await makeRepo();
  await writeFile(join(dir, "a.txt"), "changed\n");

  const dotRes = await doRollback(dir, ["."]);
  assert.equal(dotRes.ok, false);
  assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "changed\n", "'.' must not wipe tracked edits");

  await writeFile(join(dir, "newfile.txt"), "brand new\n");
  const staged = await doStage(dir, ["newfile.txt"]);
  assert.equal(staged.ok, true);

  const rolled = await doRollback(dir, ["newfile.txt"]);
  assert.equal(rolled.ok, true);
  assert.deepEqual(rolled.rolledBack, ["newfile.txt"]);
});

test("doInit creates repo even when nested inside a parent git repo", async () => {
  const parent = await makeRepo();
  const child = join(parent, "sub-workspace");
  await mkdir(child, { recursive: true });

  const res = await doInit(child);
  assert.equal(res.ok, true);
  assert.equal(res.created, true);

  const second = await doInit(child);
  assert.equal(second.ok, true);
  assert.equal(second.created, false);
});

test("loadShow lists files for initial root commit", async () => {
  const dir = await makeRepo();
  const hash = await runGit(dir, ["rev-parse", "HEAD"]);
  const shown = await loadShow(dir, hash);
  assert.equal(shown.ok, true);
  assert.equal(shown.files.length, 1);
  assert.equal(shown.files[0].path, "a.txt");
});

test("loadDiff does not return unmodified/gitignored files as added diffs", async () => {
  const dir = await makeRepo();
  await writeFile(join(dir, ".gitignore"), "ignored.txt\n");
  await writeFile(join(dir, "ignored.txt"), "secret-ignored\n");
  await writeFile(join(dir, "untracked.txt"), "hello-untracked\n");

  const unmodified = await loadDiff(dir, "WORKING", "a.txt");
  assert.equal(unmodified.ok, true);
  assert.equal(unmodified.diff, "");

  const ignored = await loadDiff(dir, "WORKING", "ignored.txt");
  assert.equal(ignored.ok, true);
  assert.equal(ignored.diff, "");

  const untracked = await loadDiff(dir, "WORKING", "untracked.txt");
  assert.equal(untracked.ok, true);
  assert.ok(untracked.diff.includes("+hello-untracked"));
});

test("doCreateBranch rejects invalid startPoint and doOperation rejects invalid action", async () => {
  const dir = await makeRepo();
  const br = await doCreateBranch(dir, "feat-x", "-f");
  assert.equal(br.ok, false);
  assert.equal(br.error, "ref-invalid");

  const op = await doOperation(dir, "bogus");
  assert.equal(op.ok, false);
  assert.ok(op.error === "no-operation" || op.error === "action-invalid");
});

test("doCommit stages and commits broken symlinks via lstat", async () => {
  const dir = await makeRepo();
  await symlink("nonexistent-target", join(dir, "broken-link"));
  const res = await doCommit(dir, "add broken link", ["broken-link"]);
  assert.equal(res.ok, true);
});

test("generateCommitMessage excludes secret files (.env, connection.json) from change set", async () => {
  const dir = await makeRepo();
  await writeFile(join(dir, ".env"), "API_KEY=super-secret\n");
  await mkdir(join(dir, "db"), { recursive: true });
  await writeFile(join(dir, "db", "connection.json"), "{\"password\":\"pw\"}\n");
  await runGit(dir, ["add", ".env", "db/connection.json"]);

  // Only secret files changed -> changeSet should be empty -> returns no-changes before touching LLM.
  const dummyLlm = { stream() { throw new Error("should-not-call-llm"); } };
  const res = await generateCommitMessage(dummyLlm, dir, {}, null);
  assert.equal(res.ok, false);
  assert.equal(res.error, "no-changes");
});

test("request-trust fails closed on missing remoteAddress when socket is present", () => {
  assert.equal(remoteAddressAllowed({ socket: { remoteAddress: undefined } }), false);
  assert.equal(remoteAddressAllowed({ socket: { remoteAddress: "127.0.0.1" } }), true);
});

test("doRollback handles porcelain v2 A. and C. and verifies disk and git status", async () => {
  const dir = await makeRepo();
  try {
    // Staged new file ("A.")
    await writeFile(join(dir, "added.txt"), "brand new\n");
    await runGit(dir, ["add", "added.txt"]);
    const statusA = await runGit(dir, ["status", "--porcelain=v2"]);
    assert.match(statusA, /^1 A\./m);

    const rolledA = await doRollback(dir, ["added.txt"]);
    assert.equal(rolledA.ok, true);
    assert.deepEqual(rolledA.rolledBack, ["added.txt"]);
    await assert.rejects(stat(join(dir, "added.txt")));
    assert.equal(await runGit(dir, ["status", "--porcelain=v2"]), "");

    // Staged copy ("C.") when copy detection is enabled (orig.txt must also be
    // modified & staged for git status to report a copy entry without -C/-C).
    await runGit(dir, ["config", "status.renames", "copies"]);
    await runGit(dir, ["config", "diff.renames", "copies"]);
    const baseBody = "line 1\nline 2\nline 3\nline 4\nline 5\n";
    await writeFile(join(dir, "orig.txt"), baseBody);
    await runGit(dir, ["add", "orig.txt"]);
    await runGit(dir, ["commit", "-m", "add orig"]);

    const updatedOrig = baseBody + "orig tweak\n";
    await writeFile(join(dir, "orig.txt"), updatedOrig);
    await writeFile(join(dir, "copy.txt"), baseBody);
    await runGit(dir, ["add", "orig.txt", "copy.txt"]);
    const statusC = await runGit(dir, ["status", "--porcelain=v2"]);
    assert.match(statusC, /^2 C\./m);

    const rolledC = await doRollback(dir, ["copy.txt"]);
    assert.equal(rolledC.ok, true);
    assert.deepEqual(rolledC.rolledBack, ["copy.txt"]);
    await assert.rejects(stat(join(dir, "copy.txt")));
    assert.equal(await readFile(join(dir, "orig.txt"), "utf8"), updatedOrig, "copy origin must stay intact");
    assert.match(await runGit(dir, ["status", "--porcelain=v2"]), /^1 M\. .* orig\.txt$/m);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("doCommit includes rename orig pathspec when committing only the new path", async () => {
  const dir = await makeRepo();
  try {
    await runGit(dir, ["mv", "a.txt", "renamed.txt"]);
    const res = await doCommit(dir, "rename a to renamed", ["renamed.txt"]);
    assert.equal(res.ok, true);
    assert.equal(await runGit(dir, ["status", "--porcelain=v2"]), "");
    const files = await runGit(dir, ["ls-tree", "--name-only", "HEAD"]);
    assert.equal(files, "renamed.txt");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("doCommit via pathspec-from-file commits only literal glob-like filename", async () => {
  const dir = await makeRepo();
  try {
    await writeFile(join(dir, "report[1].txt"), "pick me\n");
    await writeFile(join(dir, "report1.txt"), "leave me\n");
    const res = await doCommit(dir, "add report[1]", ["report[1].txt"]);
    assert.equal(res.ok, true);
    const files = await runGit(dir, ["ls-tree", "--name-only", "HEAD"]);
    assert.deepEqual(files.split("\n").sort(), ["a.txt", "report[1].txt"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("doInit initializes repository through symlinked cwd", async () => {
  const base = await mkdtemp(join(tmpdir(), "dsh-git-symlink-init-"));
  try {
    const realDir = join(base, "real");
    const linkDir = join(base, "link");
    await mkdir(realDir, { recursive: true });
    await symlink(realDir, linkDir);

    const first = await doInit(linkDir);
    assert.equal(first.ok, true);
    assert.equal(first.created, true);
    const second = await doInit(realDir);
    assert.equal(second.ok, true);
    assert.equal(second.created, false);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("loadShow parses merge commits with -m --first-parent and NUL-delimited special names", async () => {
  const dir = await makeRepo();
  try {
    const special = "tab\tquote\"back\\space.txt";
    await runGit(dir, ["checkout", "-b", "feat"]);
    await writeFile(join(dir, special), "from branch\n");
    await runGit(dir, ["add", special]);
    await runGit(dir, ["commit", "-m", "add special"]);
    await runGit(dir, ["checkout", "-"]);
    await writeFile(join(dir, "main.txt"), "from main\n");
    await runGit(dir, ["add", "main.txt"]);
    await runGit(dir, ["commit", "-m", "main change"]);
    await runGit(dir, ["merge", "--no-ff", "feat", "-m", "merge feat"]);

    const mergeHash = await runGit(dir, ["rev-parse", "HEAD"]);
    const shown = await loadShow(dir, mergeHash);
    assert.equal(shown.ok, true);
    assert.ok(shown.files.some((f) => f.path === special), "merge show should include special filename");

    const bad = await loadShow(dir, "deadbeef");
    assert.equal(bad.ok, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
