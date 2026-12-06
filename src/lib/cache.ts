const memoryCache = new Map<string, { data: unknown; expiresAt: number }>();
const memoryLocks = new Map<string, number>();

// Expired entries are only removed lazily on re-access, so keys that are
// never requested again would accumulate forever. Once a map grows past the
// threshold, sweep out everything already expired.
const SWEEP_THRESHOLD = 2000;

function sweepExpired(now: number) {
  if (memoryCache.size >= SWEEP_THRESHOLD) {
    for (const [key, entry] of memoryCache) {
      if (now >= entry.expiresAt) memoryCache.delete(key);
    }
  }
  if (memoryLocks.size >= SWEEP_THRESHOLD) {
    for (const [key, expiresAt] of memoryLocks) {
      if (now >= expiresAt) memoryLocks.delete(key);
    }
  }
}

export async function getCache<T>(key: string): Promise<T | null> {
  const entry = memoryCache.get(key);
  if (entry && Date.now() < entry.expiresAt) {
    return entry.data as T;
  }
  if (entry) memoryCache.delete(key);
  return null;
}

export async function setCache<T>(key: string, data: T, ttlMs: number): Promise<void> {
  sweepExpired(Date.now());
  memoryCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export async function deleteCache(key: string): Promise<void> {
  memoryCache.delete(key);
}

export async function acquireLock(key: string, ttlMs: number): Promise<boolean> {
  const expiresAt = Date.now() + ttlMs;
  const existing = memoryLocks.get(key);
  if (existing && Date.now() < existing) return false;
  sweepExpired(Date.now());
  memoryLocks.set(key, expiresAt);
  return true;
}

export async function releaseLock(key: string): Promise<void> {
  memoryLocks.delete(key);
}

export async function incrementCounter(key: string, windowMs: number): Promise<number> {
  const current = await getCache<number>(`counter:${key}`);
  const count = (current ?? 0) + 1;
  await setCache(`counter:${key}`, count, windowMs);
  return count;
}

export function getMemoryCacheStats() {
  return {
    entries: memoryCache.size,
    locks: memoryLocks.size,
  };
}