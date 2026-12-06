/**
 * goltv-cdn — edge cache for goltv.stream static assets.
 *
 * Next.js `assetPrefix` points `/_next/static/*` (and `/_next/image`) at this
 * worker's workers.dev hostname. The worker proxies to the origin and lets
 * the Workers Cache (`[cache] enabled`) serve repeat hits from the edge.
 *
 * Only `/_next/` paths are allowed — anything else 404s so this hostname can
 * never be used as an open proxy for pages or APIs.
 */

const DEFAULT_ORIGIN = "https://goltv.stream";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
};

function passthrough(upstream: Response): Response {
  const headers = new Headers(upstream.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  // Lets cross-origin pages time asset fetches for diagnostics.
  headers.set("Timing-Allow-Origin", "*");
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

    if (
      (!isStatic && !isImage) ||
      (request.method !== "GET" && request.method !== "HEAD")
    ) {
      return new Response("Not found", {
        status: 404,
        headers: { ...CORS_HEADERS, "Content-Type": "text/plain" },
      });
    }

    const origin = (env.ORIGIN ?? DEFAULT_ORIGIN).replace(/\/+$/, "");
    const upstream = await fetch(`${origin}${url.pathname}${url.search}`, {
      method: request.method,
      headers: {
        // Let the origin pick the encoding; the edge cache keys on it via Vary.
        "Accept-Encoding":
          request.headers.get("Accept-Encoding") ?? "identity",
      },
      redirect: "follow",
    });

    if (!upstream.ok) return passthrough(upstream);

    // /_next/static files are content-hashed and Next already marks them
    // `immutable` — the edge cache keeps them effectively forever.
    // /_next/image output is deterministic per query string but upstream badge
    // images can change, so it gets a daily TTL instead of immutable.
    if (isImage) {
      const headers = new Headers(upstream.headers);
      headers.set("Access-Control-Allow-Origin", "*");
      headers.set("Timing-Allow-Origin", "*");
      headers.set("Cache-Control", "public, max-age=86400");
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers,
      });
    }

    return passthrough(upstream);
  },
};
