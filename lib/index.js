import { apply as applyGit } from "./git/index.js";
import { createWorkspaceGate } from "./trust.js";

const name = "dsh-git";

function apply(ctx) {
  // One gate per instance: every route that takes a `cwd` from the request body
  // asks it first, so a caller cannot name a directory this host never opened.
  const gate = createWorkspaceGate(ctx, (message) => {
    try { ctx.logger?.warn?.(`dsh-git: ${message}`); } catch {}
  });
  applyGit(ctx, gate);
}

export { apply, name };
