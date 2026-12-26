/**
 * Live-edge delay measurement for HLS players.
 *
 * Live playlists carry EXT-X-PROGRAM-DATE-TIME on every segment: the wall
 * clock at which that segment's content was captured upstream. Comparing the
 * newest segment's PDT (+ its duration) against Date.now() yields how stale
 * the freshest available picture is — glass-to-glass delay including every
 * cache layer between the encoder and the viewer.
 *
 * The relays rewrite segment URIs but pass `#` tags through untouched, so
 * the playlists the browser already loads keep their PDT wall times.
 */

/** Epoch ms of the end of the newest segment, or null when unknown. */
export function liveEdgeWallMs(body: string): number | null {
  if (!body.includes("#EXTM3U") || body.includes("#EXT-X-STREAM-INF")) return null;
  const pdtMatches = [...body.matchAll(/#EXT-X-PROGRAM-DATE-TIME:(\S+)/g)];
  const lastPdt = pdtMatches.length
    ? Date.parse(pdtMatches[pdtMatches.length - 1][1])
    : NaN;
  if (!Number.isFinite(lastPdt)) return null;
  const infMatches = [...body.matchAll(/#EXTINF:([0-9.]+)/g)];
  const lastDuration = infMatches.length ? parseFloat(infMatches[infMatches.length - 1][1]) : 0;
  return lastPdt + (Number.isFinite(lastDuration) ? lastDuration * 1000 : 0);
}

/**
 * Fetches a playlist URL and returns the live-edge wall clock. Master
 * playlists are resolved one level down to their first media playlist —
 * every URI the relays emit is absolute, so relative resolution is only a
 * fallback for unrewritten upstreams.
 */
export async function fetchLiveEdgeWall(url: string, depth = 0): Promise<number | null> {
  if (depth > 2) return null;
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const body = await res.text();
    if (body.includes("#EXT-X-STREAM-INF")) {
      const variant = body
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line !== "" && !line.startsWith("#"));
      if (!variant) return null;
      return fetchLiveEdgeWall(new URL(variant, url).toString(), depth + 1);
    }
    return liveEdgeWallMs(body);
  } catch {
    return null;
  }
}
