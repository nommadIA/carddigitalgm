/**
 * Ultra-light in-memory Stale-While-Revalidate (SWR) page data cache.
 *
 * Eliminates "Carregando..." flashes and blank screens when navigating between
 * modules by letting pages hydrate synchronously from memory on mount while
 * silently refreshing fresh data from Supabase in the background.
 */

interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

const pageCache = new Map<string, CacheEntry<unknown>>();
const MAX_CACHE_ENTRIES = 64;

export function getPageCache<T>(key: string, maxAgeMs?: number): T | undefined {
  const entry = pageCache.get(key);
  if (!entry) return undefined;
  if (typeof maxAgeMs === "number" && Date.now() - entry.updatedAt > maxAgeMs) {
    return undefined;
  }
  return entry.data as T;
}

export function setPageCache<T>(key: string, data: T): void {
  if (pageCache.size >= MAX_CACHE_ENTRIES && !pageCache.has(key)) {
    const oldestKey = pageCache.keys().next().value;
    if (oldestKey !== undefined) {
      pageCache.delete(oldestKey);
    }
  }
  pageCache.set(key, {
    data,
    updatedAt: Date.now(),
  });
}

export function invalidatePageCache(prefix?: string): void {
  if (!prefix) {
    pageCache.clear();
    return;
  }
  for (const key of Array.from(pageCache.keys())) {
    if (key.startsWith(prefix)) {
      pageCache.delete(key);
    }
  }
}
