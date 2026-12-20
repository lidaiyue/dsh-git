// Only the workspace byte cap and path fence are needed by the Git routes in
// this standalone plugin; the file-browser helpers live in the host panel.
import { isForbiddenPath } from "./secret.js";

export const MAX_BYTES = 1536 * 1024;

function forbidden(rel) {
  return isForbiddenPath(String(rel).replace(/\\/g, "/"));
}

export { forbidden };
