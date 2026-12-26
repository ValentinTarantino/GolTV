/**
 * Shared playlist cache.
 *
 * Every viewer of the same channel polls the same upstream playlist every
 * few seconds. Caching the rewritten body for a couple of seconds collapses
 * those fetches into one upstream request per TTL window per channel —
 * Render answers the rest from memory instead of waiting on the provider.
 *
 * Only successful playlist/manifest bodies are stored; errors are never
 * cached. Entries keep a `storedAt` timestamp so a caller can also read a
 * stale body as a fallback when the upstream rate-limits: the entry is NOT
 * deleted when its fresh TTL lapses, it just stops being "fresh". A hard
 * retention cap keeps the map bounded.
 */

const PLAYLIST_CACHE_TTL_MS = 2_000;
const MAX_ENTRIES = 500;
/** Hard cap on how long any entry may live, fresh or stale. */
const ENTRY_RETENTION_MS = 120_000;

const playlistCache = new Map<string, { body: string; storedAt: number; freshMs: number }>();

export function getSharedPlaylist(key: string): string | null {
  const hit = playlistCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.storedAt >= hit.freshMs) return null;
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

export function setSharedPlaylist(key: string, body: string, ttlMs: number = PLAYLIST_CACHE_TTL_MS): void {
  const now = Date.now();
  if (playlistCache.size >= MAX_ENTRIES) {
    for (const [k, entry] of playlistCache) {
      if (now - entry.storedAt > ENTRY_RETENTION_MS) playlistCache.delete(k);
    }
    if (playlistCache.size >= MAX_ENTRIES) playlistCache.clear();
  }
  playlistCache.set(key, { body, storedAt: now, freshMs: ttlMs });
}
