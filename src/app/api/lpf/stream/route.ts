import { isLpfStreamHost, openLpfUrl, rewriteLpfPlaylist } from "@/lib/lpf-play";
import { getHomeRelayUrl } from "@/lib/lpf-home-relay";
import {
  resolveDeferredSegmentUrls,
  settleSegmentPopulates,
  type DeferredSegmentUrl,
} from "@/lib/r2-segments";
import { getSharedPlaylist, getStaleSharedPlaylist, setSharedPlaylist } from "@/lib/playlist-cache";
import { isIPBanned } from "@/lib/chat";
import { touchRequestPresence } from "@/lib/presence";
import { BANNED_HEADER } from "@/lib/viewer-id";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Anonymous relay for LPF Play.
 *
 * The URL arrives sealed inside `?t=`. Playlists are rewritten so every
 * segment and key reference comes back through here as another sealed token,
 * which keeps the provider host out of the browser entirely.
 */

const UPSTREAM_TIMEOUT_MS = 30_000;
// Playlists are tiny; a live playlist older than a few seconds is useless.
// 30s let a hung upstream node stall every viewer's poll for half a minute —
// the player burns its buffer and freezes at the live edge. 12s fails fast
// enough for the stale-playlist fallback to take over. Segments keep the
// full timeout since they are larger and may legitimately take longer.
const PLAYLIST_TIMEOUT_MS = 12_000;
// Same stale-playlist fallback as /api/hls: providers rate-limit playlist
// polls in bursts, so a last-good body (up to 60s) beats an error loop.
const PLAYLIST_STALE_MAX_AGE_MS = 60_000;
const PLAYLIST_FRESH_TTL_MS = 4_000;

/**
 * CDN hosts that only answer residential IPs. When the direct fetch fails
 * (datacenter block), the request is retried through the home relay — the
 * owner's machine exposed by a Cloudflare tunnel.
 */
const HOME_RELAY_HOSTS = (process.env.LPF_HOME_HOSTS || "sportvideodata.com")
  .split(",")
  .map((host) => host.trim().toLowerCase())
  .filter(Boolean);

function needsHomeRelay(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return HOME_RELAY_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

const PASSTHROUGH_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "etag",
  "last-modified",
];

const PLAYLIST_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Content-Type": "application/vnd.apple.mpegurl",
  // Edge-cacheable for 4s via the zone cache rule; browsers revalidate.
  "Cache-Control": "public, max-age=0, s-maxage=4",
};

function getClientIP(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("cf-connecting-ip") ??
    "unknown"
  );
}

/**
 * Residential fallback: the provider only answers home IPs for some hosts,
 * so the owner's machine (Cloudflare tunnel) fetches on our behalf.
 */
async function fetchViaHomeRelay(
  upstream: URL,
  headers: Record<string, string>,
  timeoutMs = UPSTREAM_TIMEOUT_MS
): Promise<Response | null> {
  if (!needsHomeRelay(upstream.hostname)) return null;
  const relay = await getHomeRelayUrl();
  const secret = process.env.LPF_HOME_SECRET?.trim() ?? "";
  if (!relay || !secret) return null;
  try {
    const res = await fetch(
      `${relay}/fetch?u=${encodeURIComponent(upstream.toString())}&key=${encodeURIComponent(secret)}`,
      {
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      }
    );
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

/**
 * Segment relay via worker: fetches from /api/hls/seg which does
 * populate-on-miss to R2. This avoids Render->worker Bot Fight issues
 * while keeping R2 populated automatically.
 */
async function fetchViaWorkerSeg(
  token: string,
  headers: Record<string, string>,
  timeoutMs = UPSTREAM_TIMEOUT_MS
): Promise<Response | null> {
  const populateUrl = (process.env.SEG_POPULATE_URL ?? "").trim();
  if (!populateUrl) return null;
  try {
    const origin = new URL(populateUrl).origin;
    const res = await fetch(`${origin}/api/hls/seg?t=${encodeURIComponent(token)}`, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

export async function GET(request: Request): Promise<Response> {
  if (await isIPBanned(getClientIP(request))) {
    return new Response("Access denied", {
      status: 403,
      headers: { [BANNED_HEADER]: "1" },
    });
  }

  const params = new URL(request.url).searchParams;
  touchRequestPresence(request, params.get("m"));

  const token = params.get("t") ?? "";
  const target = openLpfUrl(token);
  if (!target) return new Response("Invalid stream reference", { status: 400 });

  const upstream = new URL(target);
  if (!isLpfStreamHost(upstream)) {
    console.warn(`[lpf] stream host rejected: ${upstream.hostname}`);
    return new Response("Stream host not allowed", { status: 403 });
  }

  // .m3u8 requests are playlists: repeat viewers of the same channel share
  // one upstream fetch per 2s window via the shared playlist cache.
  const maybePlaylist = upstream.pathname.toLowerCase().endsWith(".m3u8");
  if (maybePlaylist && !request.headers.get("range")) {
    const cached = getSharedPlaylist(upstream.href);
    if (cached !== null) {
      return new Response(cached, { status: 200, headers: PLAYLIST_HEADERS });
    }
  }

  try {
    const headers: Record<string, string> = { Accept: "*/*" };
    const range = request.headers.get("range");
    if (range) headers.Range = range;

    // For segments (not playlists), use worker by default when configured:
    // it does populate-on-miss to R2 and avoids Bot Fight issues.
    const isSegment = !upstream.pathname.toLowerCase().endsWith(".m3u8");
    const workerOnly = isSegment && process.env.SEG_POPULATE_URL;

    let upstreamRes: Response | null = null;
    let viaFallback = false;

    if (workerOnly) {
      // Always use worker for segments when configured
      upstreamRes = await fetchViaWorkerSeg(token, headers);
      if (upstreamRes) viaFallback = true;
    } else {
      // Playlist or worker disabled: direct fetch with fallback chain.
      // These CDN nodes flap (intermittent 404/504 between healthy 200s), so
      // a single failed attempt must not kill the poll — retry the whole
      // chain a few times before declaring the stream unavailable.
      const attempts = maybePlaylist ? 3 : 1;
      for (let attempt = 0; attempt < attempts && !upstreamRes?.ok; attempt++) {
        if (attempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        try {
          upstreamRes = await fetch(upstream, {
            headers,
            redirect: "follow",
            signal: AbortSignal.timeout(maybePlaylist ? PLAYLIST_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS),
            cache: "no-store",
          });
        } catch {
          upstreamRes = null;
        }

        if (!upstreamRes?.ok) {
          const fallback =
            (await fetchViaHomeRelay(upstream, headers, maybePlaylist ? PLAYLIST_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS)) ??
            (await fetchViaWorkerSeg(token, headers, maybePlaylist ? PLAYLIST_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS));
          if (fallback) {
            upstreamRes = fallback;
            viaFallback = true;
          }
        }
      }
    }

    if (!upstreamRes?.ok) {
      const status = upstreamRes && upstreamRes.status === 404 ? 503 : upstreamRes?.status ?? 502;
      if (maybePlaylist && (status === 429 || status >= 500)) {
        const stale = getStaleSharedPlaylist(upstream.href, PLAYLIST_STALE_MAX_AGE_MS);
        if (stale !== null) {
          return new Response(stale, { status: 200, headers: PLAYLIST_HEADERS });
        }
      }
      return new Response("Stream unavailable", { status });
    }

    const contentType = upstreamRes.headers.get("content-type") ?? "";
    const isPlaylist =
      upstream.pathname.toLowerCase().endsWith(".m3u8") || contentType.includes("mpegurl");

    if (isPlaylist) {
      const body = await upstreamRes.text();
      // Through a fallback relay the response URL is the tunnel's/worker's,
      // so relative URIs must resolve against the original CDN URL instead.
      const finalUrl = !viaFallback && upstreamRes.url ? new URL(upstreamRes.url) : upstream;
      const deferred: DeferredSegmentUrl[] = [];
      const rewritten = rewriteLpfPlaylist(body, finalUrl, deferred);
      // Wait for the populates of the segments just referenced so viewers
      // never hit an R2 object that is not stored yet; failed populates
      // resolve to this relay, which serves the segment via the worker.
      await settleSegmentPopulates();
      const resolved = resolveDeferredSegmentUrls(rewritten, deferred);
      if (maybePlaylist && !range) setSharedPlaylist(upstream.href, resolved, PLAYLIST_FRESH_TTL_MS);
      return new Response(resolved, {
        status: 200,
        headers: PLAYLIST_HEADERS,
      });
    }

    const outHeaders: Record<string, string> = {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    };
    for (const name of PASSTHROUGH_HEADERS) {
      const value = upstreamRes.headers.get(name);
      if (value) outHeaders[name] = value;
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: outHeaders,
    });
  } catch (error) {
    console.warn("[lpf] relay failed:", error);
    return new Response("Stream unavailable", { status: 502 });
  }
}
