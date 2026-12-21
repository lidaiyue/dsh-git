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

export function hostnameOfHost(host) {
  const raw = String(host || "").trim().toLowerCase();
  if (raw === "") return "";
  if (raw.includes("@") || raw.includes("/") || raw.includes("?") || raw.includes("#")) return "";
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    if (end === -1) return "";
    const rest = raw.slice(end + 1);
    if (rest !== "" && !/^:\d+$/.test(rest)) return "";
    return raw.slice(0, end + 1);
  }
  const colon = raw.lastIndexOf(":");
  if (colon === -1) return raw;
  if (!/^\d+$/.test(raw.slice(colon + 1))) return "";
  return raw.slice(0, colon);
}

export function portOfHost(host) {
  const raw = String(host || "").trim().toLowerCase();
  if (raw === "" || raw.includes("@") || raw.includes("/") || raw.includes("?") || raw.includes("#")) return "";
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    if (end === -1) return "";
    const rest = raw.slice(end + 1);
    return /^:\d+$/.test(rest) ? rest.slice(1) : "";
  }
  const colon = raw.lastIndexOf(":");
  if (colon === -1) return "";
  return /^\d+$/.test(raw.slice(colon + 1)) ? raw.slice(colon + 1) : "";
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
  if (!socket) return true;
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
export function connectionVerdict(connection, request) {
  if (connection === undefined || connection === null) return undefined;
  if (typeof connection.requestRejection === "function") {
    const rejection = connection.requestRejection(request);
    return rejection === undefined ? true : { status: rejection };
  }
  if (typeof connection.admit === "function") {
    const admission = connection.admit(request);
    if (admission !== null && typeof admission === "object" && admission.rejection !== undefined) {
      return { status: admission.rejection };
    }
    return true;
  }
  return undefined;
}

/**
 * Whether this request is trusted.
 *
 * `connection.requestRejection` / `connection.admit` wins when the service is
 * mounted; otherwise the tight loopback rule applies.
 *
 * @returns {true|{status:number}|false}
 */
export function requestTrustDecision(req, ctx) {
  if (ctx && typeof ctx.get === "function") {
    try {
      const connection = ctx.get("connection");
      const verdict = connectionVerdict(connection, req);
      if (verdict !== undefined) return verdict;
    } catch {
      // Fall through to the loopback rule.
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
 */
export function applyTrustDecision(req, res, ctx, json) {
  const decision = requestTrustDecision(req, ctx);
  if (decision === true) return true;
  if (decision && typeof decision.status === "number") {
    res.writeHead(decision.status);
    res.end(decision.status === 401 ? "unauthorized" : "forbidden");
    return false;
  }
  json(res, 403, { error: "request-not-trusted" });
  return false;
}
