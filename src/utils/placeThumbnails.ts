/**
 * Free, zero-API-key client-side thumbnail lookup using Wikimedia / Wikipedia's
 * public CORS-enabled API. Strictly accepts HTTPS URLs served from
 * upload.wikimedia.org and caches results in memory + sessionStorage so each
 * place is queried at most once per session.
 */

const CACHE_KEY = 'fb_place_thumb_cache_v1';
const memoryCache = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | null>>();

let storageLoaded = false;

function loadSessionCache(): void {
  if (storageLoaded || typeof window === 'undefined') return;
  storageLoaded = true;
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string | null>;
    for (const [k, v] of Object.entries(parsed)) {
      memoryCache.set(k, typeof v === 'string' && v.startsWith('https://') ? v : null);
    }
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

function saveSessionCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, string | null> = {};
    let count = 0;
    for (const [k, v] of memoryCache.entries()) {
      obj[k] = v;
      count += 1;
      if (count >= 120) break;
    }
    window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage errors
  }
}

function buildQueryKey(title: string, location?: string): string {
  const cleanTitle = title.replace(/[^\w\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanLoc = (location || '').replace(/[^\w\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
  return `${cleanTitle} ${cleanLoc}`.trim().toLowerCase();
}

function isSafeWikimediaThumb(url: unknown): url is string {
  if (typeof url !== 'string' || !url.startsWith('https://')) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'upload.wikimedia.org' ||
        parsed.hostname.endsWith('.wikimedia.org'))
    );
  } catch {
    return false;
  }
}

export function getCachedPlaceThumbnail(title: string, location?: string): string | null | undefined {
  loadSessionCache();
  const key = buildQueryKey(title, location);
  if (!key) return null;
  return memoryCache.has(key) ? memoryCache.get(key) : undefined;
}

async function queryWikipediaThumb(searchTerm: string): Promise<string | null> {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: searchTerm,
    gsrlimit: '3',
    prop: 'pageimages',
    pithumbsize: '180',
    pilicense: 'any',
    format: 'json',
    origin: '*',
  });
  const res = await fetch(`https://en.wikipedia.org/w/api.php?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        { index?: number; thumbnail?: { source?: string } }
      >;
    };
  };
  const pagesObj = data?.query?.pages;
  if (!pagesObj) return null;
  const sortedPages = Object.values(pagesObj).sort(
    (a, b) => (a.index ?? 99) - (b.index ?? 99),
  );
  for (const page of sortedPages) {
    const src = page?.thumbnail?.source;
    if (isSafeWikimediaThumb(src)) {
      return src;
    }
  }
  return null;
}

export async function fetchPlaceThumbnail(
  title: string,
  location?: string,
): Promise<string | null> {
  loadSessionCache();
  const key = buildQueryKey(title, location);
  if (!key) return null;

  if (memoryCache.has(key)) {
    return memoryCache.get(key) ?? null;
  }
  const existingFlight = inFlight.get(key);
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async (): Promise<string | null> => {
    try {
      const cleanTitle = title.replace(/[^\w\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
      const cleanLoc = (location || '').replace(/[^\w\s'-]/g, ' ').replace(/\s+/g, ' ').trim();

      let found: string | null = null;
      if (cleanTitle && cleanLoc) {
        found = await queryWikipediaThumb(`${cleanTitle} ${cleanLoc}`);
      }
      if (!found && cleanTitle) {
        found = await queryWikipediaThumb(cleanTitle);
      }
      if (!found && cleanLoc) {
        found = await queryWikipediaThumb(cleanLoc);
      }

      memoryCache.set(key, found);
      saveSessionCache();
      return found;
    } catch {
      memoryCache.set(key, null);
      return null;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, task);
  return task;
}
