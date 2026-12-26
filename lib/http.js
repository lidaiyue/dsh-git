import { Buffer } from "node:buffer";
import { applyTrustDecision } from "./request-trust.js";

const MAX_BODY = 4 * 1024 * 1024;
const USERINFO_RE = /([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi;
const SECRET_PAIR_RE = /\b([A-Za-z0-9_.-]*(?:password|passwd|pwd|auth\s*token|token|secret|api[_-]?key|authorization))\s*[=:]\s*\S+/gi;

export function redact(text) {
  return String(text)
    .replace(USERINFO_RE, "$1[redacted]@")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(SECRET_PAIR_RE, "$1=[redacted]");
}

/** Whether `path` looks like an absolute POSIX or Windows path. */
export function isAbs(path) {
  return typeof path === "string" && (path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path));
}

export function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(payload);
}

/**
 * Standard request fence: prefer `connection.requestRejection`, otherwise
 * the tight loopback rule (required Origin matching Host host+port).
 * Writes the HTTP rejection response and returns `false` when untrusted.
 */
export function makeFence(ctx) {
  return (req, res, peer) => applyTrustDecision(req, res, ctx, json, peer);
}

/** Raw request body, capped at `limit` bytes. Rejects with "too-large" past it. */
function readBodyBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    req.on("data", (chunk) => {
      if (settled) return;
      n += chunk.length;
      if (n > limit) {
        done(reject, new Error("too-large"));
        try { if (typeof req.pause === "function") req.pause(); } catch {}
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => done(resolve, Buffer.concat(chunks)));
    req.on("error", (err) => done(reject, err));
    req.on("close", () => done(reject, new Error("aborted")));
  });
}

function readBody(req, limit) {
  return readBodyBuffer(req, limit).then((buf) => buf.toString("utf8"));
}

/**
 * Parse a JSON POST body. Returns `null` when a response was already sent.
 * `limitOrOpts` may be a byte limit number or `{ limit, fence, contentTypeError }`.
 */
export async function parseJson(req, res, limitOrOpts) {
  const opts = typeof limitOrOpts === "number" ? { limit: limitOrOpts } : (limitOrOpts || {});
  if (req.method !== "POST") {
    json(res, 405, { error: "method not allowed" });
    return null;
  }
  if (typeof opts.fence === "function" && !opts.fence(req, res)) return null;
  const mediaType = String(req.headers["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    json(res, 415, { error: opts.contentTypeError || "unsupported-media-type" });
    return null;
  }
  const limit = typeof opts.limit === "number" && opts.limit > 0 ? opts.limit : MAX_BODY;
  let raw;
  try { raw = await readBody(req, limit); } catch (err) {
    if (err && err.message === "too-large") {
      const payload = JSON.stringify({ error: "too-large" });
      res.writeHead(413, {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Connection": "close",
      });
      res.end(payload, () => { try { req.destroy(); } catch {} });
    }
    else if (!res.writableEnded) json(res, 400, { error: "request-aborted" });
    return null;
  }
  try {
    const data = JSON.parse(raw || "{}");
    if (data === null || typeof data !== "object" || Array.isArray(data)) throw new Error("bad");
    return data;
  } catch {
    json(res, 400, { error: "invalid-json" });
    return null;
  }
}
