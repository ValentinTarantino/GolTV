/**
 * goltv-cdn — edge cache for goltv.stream.
 *
 * Two jobs:
 *  1. `/_next/static/*` and `/_next/image` — immutable build assets pointed
 *     here by Next.js `assetPrefix`.
 *  2. Whitelisted read-only GET APIs — identical JSON for every viewer, so a
 *     few seconds of edge cache collapses hundreds of polls into one origin
 *     hit. Clients reach these through a fetch wrapper (src/lib/api-cdn.ts).
 *
 * Everything else 404s so this hostname can never proxy pages, POSTs, SSE
 * streams or segment bytes.
 */

const DEFAULT_ORIGIN = "https://goltv.stream";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
};

// pathname+search prefixes → edge TTL in seconds. Kept in sync with
// API_CDN_PREFIXES in src/lib/api-cdn.ts.
const API_CACHE_RULES: { prefix: string; ttl: number }[] = [
  { prefix: "/api/matches", ttl: 4 }, // fixture lists + match detail
  { prefix: "/api/chat?", ttl: 3 }, // chat polls — "?" excludes /chat/stream (SSE)
  { prefix: "/api/lpf/matches", ttl: 4 },
  { prefix: "/api/nba/matches", ttl: 4 },
  { prefix: "/api/tennis/matches", ttl: 4 },
  { prefix: "/api/combat/matches", ttl: 4 },
  { prefix: "/api/motor/matches", ttl: 4 },
  // Live playlists. The origin already shares one playlist body per channel
  // for 4s (PLAYLIST_FRESH_TTL_MS in src/lib/hls-relay.ts) and declares
  // `s-maxage=4`, i.e. it asks shared caches for exactly this window — an edge
  // stricter than that throws away a body the origin would still serve, so
  // every player poll (hls.js repolls every ~2-4s per viewer) became an origin
  // fetch + upstream trip + parse + rewrite. Matching the origin's own 4s adds
  // no staleness the origin did not already accept, and halves those fetches:
  // one miss per window instead of one per window at half the length.
  // "?" excludes /hls/seg — segments keep the origin's immutable headers.
  { prefix: "/api/hls?", ttl: 4 },
  // LPF playlist relay: hls.js repolls every ~2-4s per viewer and this route
  // is NOT rewritten client-side by default — without edge caching it was the
  // dominant origin traffic (~300 req/s at peak). The route already serves a
  // shared playlist fresh for 4s, so a 3s edge window adds ~no extra latency.
  { prefix: "/api/lpf/stream", ttl: 3 },
  { prefix: "/api/img", ttl: 60 }, // badge/image proxy
  { prefix: "/api/presence", ttl: 5 }, // online counters
  { prefix: "/api/viewers?", ttl: 5 }, // per-match viewer counts
  { prefix: "/api/ticker", ttl: 10 }, // header scoreboard feed
];

function apiTtl(pathWithSearch: string): number | null {
  for (const rule of API_CACHE_RULES) {
    if (pathWithSearch.startsWith(rule.prefix)) return rule.ttl;
  }
  return null;
}

function passthrough(upstream: Response, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers(upstream.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  // Lets cross-origin pages time asset/API fetches for diagnostics.
  headers.set("Timing-Allow-Origin", "*");
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: { ORIGIN?: string }): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const isStatic = url.pathname.startsWith("/_next/static/");
    const isImage = url.pathname === "/_next/image";
    const ttl = apiTtl(url.pathname + url.search);

    const allowed =
      request.method === "GET" || request.method === "HEAD"
        ? isStatic || isImage || ttl !== null
        : false;

    if (!allowed) {
      return new Response("Not found", {
        status: 404,
        headers: { ...CORS_HEADERS, "Content-Type": "text/plain" },
      });
    }

    const origin = (env.ORIGIN ?? DEFAULT_ORIGIN).replace(/\/+$/, "");
    const headers: Record<string, string> = {
      // Let the origin pick the encoding; the edge cache keys on it via Vary.
      "Accept-Encoding":
        request.headers.get("Accept-Encoding") ?? "identity",
    };
    // Forward the real client IP so origin-side IP bans/rate limits still
    // see the viewer, not the worker.
    const clientIP =
      request.headers.get("cf-connecting-ip") ??
      request.headers.get("x-forwarded-for");
    if (clientIP) {
      headers["cf-connecting-ip"] = clientIP;
      headers["x-forwarded-for"] = clientIP;
    }

    const upstream = await fetch(`${origin}${url.pathname}${url.search}`, {
      method: request.method,
      headers,
      redirect: "follow",
    });

    if (!upstream.ok) return passthrough(upstream);

    if (ttl !== null) {
      // JSON APIs get a short shared-cache window; identical polls across
      // viewers collapse into a single origin hit per TTL.
      return passthrough(upstream, {
        "Cache-Control": `public, max-age=${ttl}`,
      });
    }

    if (isImage) {
      // /_next/image output is deterministic per query string but upstream
      // badge images can change, so it gets a daily TTL instead of immutable.
      return passthrough(upstream, {
        "Cache-Control": "public, max-age=86400",
      });
    }

    // /_next/static files are content-hashed and Next already marks them
    // `immutable` — the edge cache keeps them effectively forever.
    return passthrough(upstream);
  },
};
