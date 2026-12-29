/**
 * Request-trust checks for this plugin's HTTP routes.
 *
 * There is no shared package between DSH plugins, so this file is copied
 * verbatim into each HTTP plugin and must stay behaviourally identical.
 *
 * Prefer the host `connection.requestRejection` (0.2) or `connection.admit` (0.3)
 * fence when mounted. Otherwise require a loopback Host, a loopback peer address,
 * and either a matching loopback Origin or an explicit browser `Sec-Fetch-Site`
 * of `same-origin` / `none`. Missing both Origin and `Sec-Fetch-Site` is refused.
 *
 * IPv6 loopback is compared in canonical form (`::1`), so a Host of
 * `[::1]:port` matches an Origin of `http://[::1]:port` whether the runtime
 * reports `URL.hostname` as `::1` or `[::1]`.
 */

export const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "::1"]);
export const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
export const TRUSTED_FETCH_SITES = new Set(["same-origin", "none"]);

export function canonicalizeHostname(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw.startsWith("[") && raw.endsWith("]")) return raw.slice(1, -1);
  return raw;
}

function parseHost(host) {
  const raw = String(host || "").trim().toLowerCase();
  if (raw === "" || raw.includes("@") || raw.includes("/") || raw.includes("?") || raw.includes("#")) {
    return { hostname: "", port: "" };
  }
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    if (end === -1) return { hostname: "", port: "" };
    const rest = raw.slice(end + 1);
    if (rest !== "" && !/^:\d+$/.test(rest)) return { hostname: "", port: "" };
    return { hostname: raw.slice(0, end + 1), port: rest === "" ? "" : rest.slice(1) };
  }
  const colon = raw.lastIndexOf(":");
  if (colon === -1) return { hostname: raw, port: "" };
  const port = raw.slice(colon + 1);
  if (!/^\d+$/.test(port)) return { hostname: "", port: "" };
  return { hostname: raw.slice(0, colon), port };
}

export function hostnameOfHost(host) {
  return parseHost(host).hostname;
}

export function portOfHost(host) {
  return parseHost(host).port;
}

export function hostIsLoopback(host) {
  const name = canonicalizeHostname(hostnameOfHost(host));
  return name !== "" && LOOPBACK_HOSTNAMES.has(name);
}

/**
 * What a browser puts in `Origin`, and nothing else. `null` is the opaque
 * origin a sandboxed iframe or `data:` URL sends — it is a *value*, not a
 * missing header, and a page that can produce it is not this page.
 *
 * The host must also equal the `Host` header's host, not merely be *some*
 * loopback spelling. Without that, an Origin naming `[::1]` satisfied a
 * `127.0.0.1` Host purely because both are loopback.
 */
export function originMatchesHost(origin, hostHeader) {
  const raw = typeof origin === "string" ? origin.trim() : "";
  if (raw === "") return false;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const originHost = canonicalizeHostname(parsed.hostname);
  if (!LOOPBACK_HOSTNAMES.has(originHost)) return false;
  const hostName = canonicalizeHostname(hostnameOfHost(hostHeader));
  if (hostName === "" || hostName !== originHost) return false;
  const defaultPort = parsed.protocol === "https:" ? "443" : "80";
  const originPort = parsed.port || defaultPort;
  const hostPort = portOfHost(hostHeader) || defaultPort;
  return originPort === hostPort;
}

export const originIsLoopback = originMatchesHost;

/**
 * A missing `Sec-Fetch-Site` is not a trust signal — Origin/Host still have
 * to pass. An explicit `same-site` or `cross-site` label is rejected:
 * loopback ports are not same-origin, and a page cannot set these headers.
 */
export function fetchSiteAllowed(value) {
  if (value === undefined || String(value).trim() === "") return true;
  const parts = String(value).toLowerCase().split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return false;
  if (parts.some((part) => part === "cross-site" || part === "same-site")) return false;
  return parts.every((part) => TRUSTED_FETCH_SITES.has(part));
}

export function remoteAddressAllowed(req) {
  const socket = req && req.socket;
  if (!socket) return false;
  const address = socket.remoteAddress;
  if (typeof address !== "string" || address.trim() === "") return false;
  return LOOPBACK_ADDRESSES.has(address.trim().toLowerCase());
}

export function loopbackRequest(req) {
  const headers = (req && req.headers) || {};
  const host = headers.host || headers.Host;
  const origin = headers.origin || headers.Origin;
  const fetchSite = headers["sec-fetch-site"] || headers["Sec-Fetch-Site"];
  if (!hostIsLoopback(host) || !remoteAddressAllowed(req) || !fetchSiteAllowed(fetchSite)) return false;
  if (origin !== undefined && String(origin).trim() !== "") return originMatchesHost(origin, host);
  // A same-origin `fetch()` omits Origin, so requiring it refused every request
  // this plugin's own page makes once DSH 0.3 stopped answering through
  // `connection.requestRejection`. `Sec-Fetch-Site` is set by the browser and
  // cannot be forged by page script, and a cross-site page always sends Origin,
  // so an explicit same-origin/none label stands in for the missing header.
  // Without either header the request is still refused: a non-browser client
  // must state its Origin.
  const site = String(fetchSite ?? "").trim().toLowerCase();
  return site !== "";
}

/** Alias kept so existing tests and call sites keep their names. */
export const isLoopbackRequest = loopbackRequest;

/**
 * Resolve one request against the mounted Connection service.
 *
 * DSH 0.2 answered trust through `connection.requestRejection(request)`;
 * 0.3 removed that method and answers through `connection.admit(request)`,
 * which returns a Peer admission or a `{ rejection }` status. Both forms are
 * tried so one plugin copy serves either runtime; without either method the
 * caller falls back to the loopback rule.
 *
 * @returns {true|{status:number}|undefined} `true`, `{ status }` for a
 * rejection, or `undefined` when the service exposes neither method.
 */
function normalizeRejectionStatus(value) {
  return Number.isInteger(value) && value >= 400 && value <= 599 ? value : 403;
}

export function connectionVerdict(connection, request) {
  if (connection === undefined || connection === null) return undefined;
  if (typeof connection.requestRejection === "function") {
    const rejection = connection.requestRejection(request);
    if (rejection === undefined) return true;
    return { status: normalizeRejectionStatus(rejection) };
  }
  if (typeof connection.admit === "function") {
    const admission = connection.admit(request);
    if (admission === null || typeof admission !== "object" || typeof admission.then === "function") {
      return { status: 403 };
    }
    if (admission.rejection !== undefined) {
      return { status: normalizeRejectionStatus(admission.rejection) };
    }
    return true;
  }
  return undefined;
}

function isCordisUninjectedAuthError(error) {
  return error instanceof Error
    && /^cannot get property "connection[.:]authentication" without inject$/.test(error.message);
}

/**
 * Whether `peer` is a live PeerScope passed by DSH 0.3+ WebServer after it
 * already enforced `webserver/authorize` (source policy + authentication).
 */
export function isLivePeer(peer) {
  return peer !== null && peer !== undefined && typeof peer === "object"
    && typeof peer.id === "string" && peer.id !== ""
    && peer.signal !== null && peer.signal !== undefined && peer.signal.aborted === false;
}

/**
 * Whether this request is trusted.
 *
 * `connection.requestRejection` / `connection.admit` wins when the service is
 * mounted; otherwise the tight loopback rule applies. When a mounted
 * `connection` throws, fail closed instead of falling back to loopback — except
 * for Cordis's undeclared-inject proxy error on `connection:authentication`
 * (DSH 0.3+ throws this whenever a plugin without `inject: ["connection:authentication"]`
 * calls `ctx.get("connection").admit(req)` without passing the WebServer `peer`).
 *
 * @returns {true|{status:number}|false}
 */
export function requestTrustDecision(req, ctx) {
  if (ctx && typeof ctx.get === "function") {
    let connection;
    try {
      connection = ctx.get("connection");
    } catch {
      return { status: 403 };
    }
    if (connection !== undefined && connection !== null) {
      try {
        const verdict = connectionVerdict(connection, req);
        if (verdict !== undefined) return verdict;
      } catch (error) {
        if (isCordisUninjectedAuthError(error)) return loopbackRequest(req);
        return { status: 403 };
      }
    }
  }
  return loopbackRequest(req);
}

export function isRequestTrusted(req, ctx) {
  return requestTrustDecision(req, ctx) === true;
}

/**
 * Write the HTTP rejection and return false, or return true when trusted.
 * `json` is the plugin's JSON helper: `(res, status, body) => void`.
 * When DSH 0.3+ WebServer passes a live `peer` as the 3rd handler arg, trust
 * was already enforced by `webserver/authorize`.
 */
export function applyTrustDecision(req, res, ctx, json, peer) {
  if (isLivePeer(peer)) return true;
  const decision = requestTrustDecision(req, ctx);
  if (decision === true) return true;
  if (decision && typeof decision.status === "number") {
    const status = normalizeRejectionStatus(decision.status);
    const headers = {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    };
    res.writeHead(status, headers);
    res.end(status === 401 ? "unauthorized" : "forbidden");
    return false;
  }
  json(res, 403, { error: "request-not-trusted" });
  return false;
}
