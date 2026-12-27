import type { ViewerDoc } from "./mongo";
import { getViewersCollection } from "./mongo";
import type { ViewerMeta } from "./viewer-meta";

const ACTIVE_WINDOW_MS = 90_000; // viewer counted if heartbeat < 90s ago
const HEARTBEAT_INTERVAL_MS = 20_000;
// Counts live in MongoDB so every serverless instance reads the same
// numbers — the in-memory map below is only the no-Mongo fallback (tests,
// local dev). Ambient touches are throttled per key so chat polls and
// playlist reloads don't turn into a write per request.
const MONGO_TOUCH_THROTTLE_MS = 20_000;

export const SITE_PRESENCE_ID = "__site__";

// matchId:viewerId -> lastSeen
const memoryViewers = new Map<string, number>();
// matchId:viewerId -> last Mongo upsert (per-isolate throttle for touchViewer)
const mongoWriteAt = new Map<string, number>();
// Chat nicks learned from messages, keyed the same way
const memoryNicks = new Map<string, string>();
// Header metadata + firstSeen, keyed the same way
const memoryMeta = new Map<string, { meta: ViewerMeta; firstSeen: number }>();

export const VIEWER_HEARTBEAT_MS = HEARTBEAT_INTERVAL_MS;

export interface ActiveViewer {
  matchId: string;
  viewerId: string;
  nick: string | null;
  lastSeen: number;
  firstSeen: number | null;
  ip: string | null;
  country: string | null;
  city: string | null;
  region: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  lang: string | null;
  referrer: string | null;
}

function toActiveViewer(d: ViewerDoc): ActiveViewer {
  return {
    matchId: d.matchId,
    viewerId: d.viewerId,
    nick: d.nick ?? null,
    lastSeen: d.lastSeen,
    firstSeen: d.firstSeen ?? null,
    ip: d.ip ?? null,
    country: d.country ?? null,
    city: d.city ?? null,
    region: d.region ?? null,
    device: d.device ?? null,
    browser: d.browser ?? null,
    os: d.os ?? null,
    lang: d.lang ?? null,
    referrer: d.referrer ?? null,
  };
}

const META_FIELDS = [
  "ip", "country", "city", "region", "device", "browser", "os", "lang", "referrer",
] as const;

/** Upserts the viewer doc in Mongo (shared across all instances). */
async function upsertViewerMongo(
  matchId: string,
  viewerId: string,
  meta: ViewerMeta | undefined,
  nick: string | undefined,
  now: number,
  throttle: boolean
): Promise<void> {
  const coll = await getViewersCollection();
  if (!coll) return;
  const key = memoryKey(matchId, viewerId);
  if (throttle) {
    const last = mongoWriteAt.get(key) ?? 0;
    if (now - last < MONGO_TOUCH_THROTTLE_MS) return;
  }
  mongoWriteAt.set(key, now);
  if (mongoWriteAt.size > 20_000) mongoWriteAt.clear();

  const $set: Record<string, unknown> = { lastSeen: now };
  if (nick) $set.nick = nick;
  if (meta) {
    for (const field of META_FIELDS) {
      const value = meta[field];
      if (value) $set[field] = value;
    }
  }
  await coll.updateOne(
    { matchId, viewerId },
    { $set, $setOnInsert: { firstSeen: now } },
    { upsert: true }
  );
}

/**
 * Everyone active right now (site-wide `__site__` docs plus per-match
 * docs), most recent first. Admin panel only — never call on hot paths.
 */
export async function listActiveViewers(): Promise<ActiveViewer[]> {
  const cutoff = Date.now() - ACTIVE_WINDOW_MS;
  const coll = await getViewersCollection();
  if (coll) {
    try {
      const docs = await coll
        .find({ lastSeen: { $gte: cutoff } })
        .sort({ lastSeen: -1 })
        .limit(1000)
        .toArray();
      return docs.map(toActiveViewer);
    } catch {
      // fall through to memory
    }
  }
  return listActiveViewersMemoryFallback(cutoff);
}

function listActiveViewersMemoryFallback(cutoff: number): ActiveViewer[] {
  pruneMemory();
  const out: ActiveViewer[] = [];
  for (const [key, ts] of memoryViewers) {
    if (ts < cutoff) continue;
    const sep = key.indexOf(":");
    const meta = memoryMeta.get(key);
    const doc: ViewerDoc = {
      matchId: key.slice(0, sep),
      viewerId: key.slice(sep + 1),
      lastSeen: ts,
      nick: memoryNicks.get(key) ?? undefined,
      firstSeen: meta?.firstSeen,
      ...meta?.meta,
    };
    out.push(toActiveViewer(doc));
  }
  return out.sort((a, b) => b.lastSeen - a.lastSeen);
}

function memoryKey(matchId: string, viewerId: string): string {
  return `${matchId}:${viewerId}`;
}

function pruneMemory(): void {
  const cutoff = Date.now() - ACTIVE_WINDOW_MS;
  for (const [key, ts] of memoryViewers) {
    if (ts < cutoff) {
      memoryViewers.delete(key);
      memoryMeta.delete(key);
    }
  }
}

function memoryCount(matchId: string): number {
  pruneMemory();
  const prefix = `${matchId}:`;
  let count = 0;
  for (const key of memoryViewers.keys()) {
    if (key.startsWith(prefix)) count++;
  }
  return count;
}

/**
 * Registers/refreshes a viewer heartbeat for a match and returns the
 * current active-viewer count for that match.
 * Falls back to the in-memory map without MONGODB_URI (tests / local dev).
 */
export async function heartbeatViewer(
  matchId: string,
  viewerId: string,
  meta?: ViewerMeta
): Promise<number> {
  const now = Date.now();
  memoryViewers.set(memoryKey(matchId, viewerId), now);
  if (meta) rememberMeta(matchId, viewerId, meta, now);
  invalidateViewerCount(matchId);
  await upsertViewerMongo(matchId, viewerId, meta, undefined, now, false).catch(() => {});
  return getViewerCount(matchId);
}

/** Memory-fallback counterpart of the Mongo `$setOnInsert: firstSeen`. */
function rememberMeta(matchId: string, viewerId: string, meta: ViewerMeta, now: number): void {
  const key = memoryKey(matchId, viewerId);
  const prev = memoryMeta.get(key);
  memoryMeta.set(key, {
    meta: { ...prev?.meta, ...meta },
    firstSeen: prev?.firstSeen ?? now,
  });
}

/**
 * Registers a viewer from ambient traffic (no dedicated heartbeat). Only
 * refreshes `lastSeen` in memory — never touches Mongo. Safe to call on
 * every hot request.
 */
export async function touchViewer(
  matchId: string,
  viewerId: string,
  nick?: string,
  meta?: ViewerMeta
): Promise<void> {
  const key = `${matchId}:${viewerId}`;
  const now = Date.now();
  memoryViewers.set(memoryKey(matchId, viewerId), now);
  if (nick) memoryNicks.set(key, nick);
  if (meta) rememberMeta(matchId, viewerId, meta, now);
  invalidateViewerCount(matchId);
  // Throttled shared write: ambient traffic is frequent, so each viewer
  // lands in Mongo at most once per MONGO_TOUCH_THROTTLE_MS per isolate.
  void upsertViewerMongo(matchId, viewerId, meta, nick, now, true).catch(() => {});
}

// Count reads are cached briefly: every viewer badge polls every 15-30s and
// each poll used to be a live countDocuments. Atlas latency spikes then
// surfaced as zeroed/stuck badges; a few seconds of shared count is
// imperceptible and collapses the read load ~100x. Writes invalidate their
// scope so joins/leaves still show up on the next poll.
const COUNT_CACHE_TTL_MS = 8_000;
const COUNT_CACHE_MAX = 1_000;
const viewerCountCache = new Map<string, { count: number; expiresAt: number }>();
const countCacheEnabled = !process.env.JEST_WORKER_ID;

function invalidateViewerCount(matchId: string): void {
  viewerCountCache.delete(matchId);
}

/** Active viewers for a match without registering the caller. */
export async function getViewerCount(matchId: string): Promise<number> {
  if (countCacheEnabled) {
    const hit = viewerCountCache.get(matchId);
    if (hit && Date.now() < hit.expiresAt) return hit.count;
  }
  const count = await computeViewerCount(matchId);
  if (countCacheEnabled) {
    if (viewerCountCache.size > COUNT_CACHE_MAX) viewerCountCache.clear();
    viewerCountCache.set(matchId, { count, expiresAt: Date.now() + COUNT_CACHE_TTL_MS });
  }
  return count;
}

async function computeViewerCount(matchId: string): Promise<number> {
  // Mongo is authoritative when configured: every instance sees the same
  // count. Memory is the fallback for tests/local dev without a database.
  const coll = await getViewersCollection();
  if (coll) {
    try {
      return await coll.countDocuments({
        matchId,
        lastSeen: { $gte: Date.now() - ACTIVE_WINDOW_MS },
      });
    } catch {
      // fall through to memory
    }
  }
  return memoryCount(matchId);
}

/**
 * Removes a viewer immediately (player closed / navigated away) and returns
 * the remaining active-viewer count for that match.
 * Falls back to the in-memory map without MONGODB_URI (tests / local dev).
 */
export async function removeViewer(matchId: string, viewerId: string): Promise<number> {
  memoryViewers.delete(memoryKey(matchId, viewerId));
  memoryMeta.delete(memoryKey(matchId, viewerId));
  invalidateViewerCount(matchId);
  const coll = await getViewersCollection();
  if (coll) {
    await coll.deleteOne({ matchId, viewerId }).catch(() => {});
  }
  return getViewerCount(matchId);
}
