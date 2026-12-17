import { DurableObject } from "cloudflare:workers";

export interface Env {
  ASSETS: Fetcher;
  BUDGET: DurableObjectNamespace<Budget>;
  LIMITER: RateLimit;
  BACKEND_ORIGIN: string;
  EDGE_SECRET: string; // secret
  ALLOW: string;
  /** Optional: complete answers from slow sources, keyed by path and query. */
  STORE?: KVNamespace;
  /** The daily allowance, counted only against the METERED routes. */
  DAILY_BUDGET: string;
  /** Routes that spend the daily allowance, in the allow-list's syntax: the ones that can cost money. */
  METERED: string;
  MAX_BODY_BYTES: string;
  KILL_SWITCH: string;
}

const STATUS_PATH = "/api/status";
const STATUS_TTL_SECONDS = 60;

const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
};

/** Daily request counter. One instance per app; SQLite-backed, so it runs on the Workers Free plan. */
export class Budget extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, n INTEGER NOT NULL)");
  }

  /** Counts one request for the given UTC day. Returns false once `limit` is used up. */
  take(day: string, limit: number): boolean {
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM usage WHERE day < ?", day);
    if (limit <= 0) return false;
    const rows = sql
      .exec("INSERT INTO usage (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n", day, limit)
      .toArray();
    return rows.length === 1;
  }
}

function reject(status: number, error: string, headers: Record<string, string> = {}): Response {
  console.log(JSON.stringify({ guard: error, status }));
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { ...SECURITY_HEADERS, "cache-control": "no-store", "content-type": "application/json; charset=utf-8", ...headers },
  });
}

interface Rule {
  method: string;
  path: string;
  prefix: boolean;
}

function parseAllow(allow: string): Rule[] {
  return allow
    .split(",")
    .map((entry) => entry.trim().split(/\s+/))
    .filter(([method, path]) => method && path)
    .map(([method, path]) => ({ method: method.toUpperCase(), path: path.replace(/\*$/, ""), prefix: path.endsWith("*") }));
}

const pathMatches = (rule: Rule, path: string) => (rule.prefix ? path.startsWith(rule.path) : path === rule.path);

/** Rate-limit key: the address, or the /64 for IPv6, since one visitor can rotate inside a /64. */
export function clientKey(ip: string | null): string {
  if (!ip) return "unknown";
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...front, ...Array(8 - front.length - back.length).fill("0"), ...back] : front;
  return groups.slice(0, 4).join(":");
}

function guardOrigin(request: Request, url: URL): boolean {
  const upgrade = request.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (request.method === "GET" && !upgrade) return true;
  if (request.method === "HEAD") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false;
  }
}

function proxyRequest(request: Request, url: URL, env: Env, ip: string | null): Request {
  const upstream = new Request(new URL(url.pathname + url.search, env.BACKEND_ORIGIN), request);
  upstream.headers.delete("cookie");
  upstream.headers.set("x-edge-secret", env.EDGE_SECRET);
  upstream.headers.set("x-client-ip", ip ?? "");
  return upstream;
}

function finish(upstream: Response, cacheable: boolean): Response {
  if (upstream.status === 101) return upstream; // WebSocket handshake: hand it back untouched
  const response = new Response(upstream.body, upstream);
  response.headers.delete("set-cookie");
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  response.headers.set("cache-control", cacheable ? `public, max-age=${STATUS_TTL_SECONDS}` : "no-store");
  return response;
}

async function guarded(request: Request, env: Env, url: URL): Promise<Response> {
  // 1. Kill switch.
  if (env.KILL_SWITCH === "1") return reject(503, "demo_off");

  // 2. Method and path allow-list.
  const rules = parseAllow(env.ALLOW).filter((rule) => pathMatches(rule, url.pathname));
  if (rules.length === 0) return reject(404, "not_found");
  const method = request.method === "HEAD" ? "GET" : request.method;
  if (!rules.some((rule) => rule.method === method)) {
    return reject(405, "method_not_allowed", { allow: rules.map((rule) => rule.method).join(", ") });
  }

  // 3. Origin check on anything that is not a plain GET.
  if (!guardOrigin(request, url)) return reject(403, "bad_origin");

  // 4. Per-address rate limit.
  const ip = request.headers.get("cf-connecting-ip");
  const { success } = await env.LIMITER.limit({ key: clientKey(ip) });
  if (!success) return reject(429, "rate_limited", { "retry-after": "10" });

  // 5. Body size cap. These checks are cheap, so they run before the daily budget is touched.
  const cap = Number(env.MAX_BODY_BYTES);
  if (method !== "GET") {
    const length = request.headers.get("content-length");
    if (length === null && request.body) return reject(411, "length_required");
    if (length !== null && Number(length) > cap) return reject(413, "body_too_large");
  }

  // 6. Strict daily budget for the metered routes, reset at 00:00 UTC. Reading the record is never counted, so the
  // public data stays up when the day's written answers are spent. Failing to count fails closed.
  const isStatus = url.pathname === STATUS_PATH;
  const metered = parseAllow(env.METERED ?? "").some((rule) => rule.method === method && pathMatches(rule, url.pathname));
  if (metered) {
    const day = new Date().toISOString().slice(0, 10);
    let allowed: boolean;
    try {
      allowed = await env.BUDGET.getByName("daily").take(day, Number(env.DAILY_BUDGET));
    } catch {
      return reject(503, "budget_unavailable");
    }
    if (!allowed) return reject(429, "demo_budget_reached");
  }

  // 7. A complete answer stored earlier is served at once.
  const storeKey = method === "GET" && env.STORE ? `v2:${url.pathname}${url.search}` : null;
  if (storeKey) {
    const kept = await env.STORE!.get(storeKey).catch(() => null);
    if (kept !== null) {
      const response = new Response(kept, { status: 200, headers: { "content-type": "application/json; charset=utf-8", "x-served-from": "store" } });
      return finish(response, false);
    }
  }

  // 8. Proxy. The status answer is cached at the edge for a minute.
  if (!env.EDGE_SECRET || !env.BACKEND_ORIGIN) return reject(500, "edge_misconfigured");
  const upstreamRequest = proxyRequest(request, url, env, ip);
  try {
    const upstream = isStatus
      ? await fetch(upstreamRequest, { redirect: "manual", cf: { cacheEverything: true, cacheTtl: STATUS_TTL_SECONDS } })
      : await fetch(upstreamRequest, { redirect: "manual" });
    // The backend marks a complete answer from a slow source with how long it may be kept.
    const ttl = Number(upstream.headers.get("x-store-ttl"));
    if (storeKey && upstream.status === 200 && Number.isFinite(ttl) && ttl >= 60) {
      const body = await upstream.text();
      await env.STORE!.put(storeKey, body, { expirationTtl: Math.min(ttl, 90 * 24 * 3600) }).catch(() => undefined);
      const headers = new Headers(upstream.headers);
      headers.delete("x-store-ttl");
      return finish(new Response(body, { status: 200, headers }), false);
    }
    return finish(upstream, isStatus);
  } catch {
    return reject(502, "backend_unreachable");
  }
}

/** A path that names a file: it has an extension, or it sits under the build's /assets/ folder. */
export function looksLikeFile(pathname: string): boolean {
  return pathname.startsWith("/assets/") || /\.[a-z0-9]{1,8}$/i.test(pathname.split("/").pop() ?? "");
}

/**
 * Static files, with the app's own routes falling back to its page. A missing file answers 404, never the page:
 * a browser asking for an old build file during a deploy must not cache HTML as script or style.
 */
async function assets(request: Request, env: Env, url: URL): Promise<Response> {
  let res = await env.ASSETS.fetch(request);
  if (res.status === 404) {
    if (looksLikeFile(url.pathname)) {
      return new Response("Not found\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }
    res = await env.ASSETS.fetch(new Request(new URL("/", url), request));
  }
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("text/html")) return res;
  // HTML is UTF-8. The CDN may add its Web Analytics beacon, which the page's policy allows by name.
  const out = new Response(res.body, res);
  out.headers.set("content-type", "text/html; charset=utf-8");
  return out;
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    // Paths that reach the Worker but are not part of the API fall through to the static assets.
    const isApi = url.pathname.startsWith("/api/") || parseAllow(env.ALLOW).some((rule) => pathMatches(rule, url.pathname));
    return isApi ? guarded(request, env, url) : assets(request, env, url);
  },
} satisfies ExportedHandler<Env>;
