import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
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
