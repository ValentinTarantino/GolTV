/**
 * Shared playlist cache.
 *
 * Every viewer of the same channel polls the same upstream playlist every
 * few seconds. Caching the rewritten body for a couple of seconds collapses
 * those fetches into one upstream request per TTL window per channel —
 * Render answers the rest from memory instead of waiting on the provider.
 *
 * Only successful playlist/manifest bodies are stored; errors are never
 * cached. The TTL stays well under the ~4s live-playlist reload interval,
 * so viewers cannot tell the difference.
 */

const PLAYLIST_CACHE_TTL_MS = 2_000;
const MAX_ENTRIES = 500;

const playlistCache = new Map<string, { body: string; storedAt: number; expiresAt: number }>();

export function getSharedPlaylist(key: string): string | null {
  const hit = playlistCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    playlistCache.delete(key);
    return null;
  }
  return hit.body;
}

/**
 * Last-good body regardless of the fresh TTL, up to `maxAgeMs` old. Used as
 * a fallback when the upstream rate-limits or 5xx's a playlist fetch: the
 * viewer keeps playing a few seconds behind instead of error-looping.
 */
export function getStaleSharedPlaylist(key: string, maxAgeMs: number): string | null {
  const hit = playlistCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.storedAt > maxAgeMs) {
    playlistCache.delete(key);
    return null;
  }
  return hit.body;
}

export function deleteSharedPlaylist(key: string): void {
  playlistCache.delete(key);
}

export function clearPlaylistCache(): void {
  playlistCache.clear();
}

export function setSharedPlaylist(key: string, body: string): void {
  if (playlistCache.size >= MAX_ENTRIES) {
    const now = Date.now();
    for (const [k, entry] of playlistCache) {
      if (entry.expiresAt <= now) playlistCache.delete(k);
    }
    if (playlistCache.size >= MAX_ENTRIES) playlistCache.clear();
  }
  const now = Date.now();
  playlistCache.set(key, { body, storedAt: now, expiresAt: now + PLAYLIST_CACHE_TTL_MS });
}
