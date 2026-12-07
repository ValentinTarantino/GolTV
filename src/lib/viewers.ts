import type { ViewerDoc } from "./mongo";
import type { ViewerMeta } from "./viewer-meta";

const ACTIVE_WINDOW_MS = 90_000; // viewer counted if heartbeat < 90s ago
const HEARTBEAT_INTERVAL_MS = 20_000;
// Presence is memory-only: viewer docs live 60s anyway (Mongo TTL), so a
// persistent store added latency without adding history. Mongo stays only
// for callers that explicitly need it; beats used to cost ~55 writes/s on
// Atlas M0 and starve the chat inserts sharing the same connection pool.

export const SITE_PRESENCE_ID = "__site__";

// matchId:viewerId -> lastSeen
const memoryViewers = new Map<string, number>();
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

/**
 * Everyone active right now (site-wide `__site__` docs plus per-match
 * docs), most recent first. Admin panel only — never call on hot paths.
 */
export async function listActiveViewers(): Promise<ActiveViewer[]> {
  const now = Date.now();
  const cutoff = now - ACTIVE_WINDOW_MS;
  // Memory holds every active viewer on this single-instance deploy — the
  // admin list is fresher here than the 60s-TTL Mongo mirror ever was.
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
  return memoryCount(matchId);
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
  // Memory is authoritative: every beat/touch lands here instantly.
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
  return memoryCount(matchId);
}
