import { storage } from './storage';
import {
  buildAniListGenreRowsQuery,
  mapAniListMedia,
  mapJikanAnime,
  fillSimilar,
  CatalogCache,
  GENRES,
  normalizeTitle,
  CatalogItem,
} from '../../shared/catalog';

const cache = new CatalogCache(storage, 6 * 3600 * 1000, 60000);

function showAdult(): boolean {
  try { return storage.getSettings().showAdultTitles !== false; } catch { return true; }
}

const FIELDS = 'id idMal title { romaji english } coverImage { large } bannerImage genres averageScore seasonYear format episodes';

function anilistQueryWrap(inner: string): string {
  return `query { ${inner} }`;
}

async function anilistRequest(query: string): Promise<any> {
  if (cache.isBackoff()) throw new Error('backoff');
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
      signal: controller.signal,
    });
    if (res.status === 429) { cache.mark429(); throw new Error('429'); }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json: any = await res.json();
    if (json?.errors) throw new Error('graphql errors');
    return json?.data;
  } finally {
    clearTimeout(t);
  }
}

// ---- Jikan queue ----
let jikanChain: Promise<any> = Promise.resolve();
let lastJikan = 0;
async function jikanRequest(path: string): Promise<any> {
  return new Promise((resolve, reject) => {
    jikanChain = jikanChain.then(async () => {
      const now = Date.now();
      const wait = Math.max(0, 400 - (now - lastJikan));
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastJikan = Date.now();
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch('https://api.jikan.moe/v4' + path, { signal: controller.signal });
        if (res.status === 429) { cache.mark429(); throw new Error('429'); }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json: any = await res.json();
        resolve(json);
      } catch (e) {
        reject(e);
      } finally {
        clearTimeout(t);
      }
    });
  });
}

// ---- Jikan genre ids (cached 7 days) ----
const SEVEN_DAYS = 7 * 24 * 3600 * 1000;
async function getJikanGenreIds(): Promise<Record<string, number>> {
  const now = Date.now();
  const mem = storage.get('jikanGenreIds') as any;
  if (mem && typeof mem.fetchedAt === 'number' && now - mem.fetchedAt < SEVEN_DAYS) {
    return mem.map || {};
  }
  const json: any = await jikanRequest('/genres/anime');
  const list = Array.isArray(json?.data) ? json.data : [];
  const map: Record<string, number> = {};
  list.forEach((g: any) => {
    if (g?.name) map[String(g.name).toLowerCase()] = g?.mal_id;
  });
  storage.set('jikanGenreIds', { map, fetchedAt: now });
  return map;
}

function adultClause(show: boolean): string {
  return show ? '' : ' isAdult: false';
}

function mapSortToJikan(sort: string): string {
  const s = String(sort || '').toUpperCase();
  if (s.includes('SCORE')) return 'score';
  return 'popularity';
}

export async function genreRows(genres: string[]): Promise<{ genre: string; items: CatalogItem[] }[]> {
  const sa = showAdult();
  const cacheKey = `genreRows:${sa}:${genres.join(',')}`;
  const fresh = cache.getFresh(cacheKey);
  if (fresh) return fresh;
  const q = buildAniListGenreRowsQuery(genres, sa);
  try {
    const data = await anilistRequest(q);
    const out = genres.map((g, i) => {
      const page = data?.[`g${i}`];
      const media = page?.media || [];
      return { genre: g, items: media.map(mapAniListMedia) };
    });
    cache.set(cacheKey, out);
    return out;
  } catch {
    // fallback Jikan
    try {
      const ids = await getJikanGenreIds();
      const out: { genre: string; items: CatalogItem[] }[] = [];
      for (const g of genres) {
        const id = ids[g.toLowerCase()];
        let items: CatalogItem[] = [];
        if (id) {
          const params = new URLSearchParams({ genres: String(id), order_by: 'popularity', sort: 'asc', page: '1', limit: '20' });
          if (!sa) params.set('sfw', 'true');
          const json: any = await jikanRequest(`/anime?${params.toString()}`);
          items = (json?.data || []).map(mapJikanAnime);
        }
        out.push({ genre: g, items });
      }
      cache.set(cacheKey, out);
      return out;
    } catch {
      const stale = cache.getStale(cacheKey);
      if (stale) return stale;
      return genres.map((g) => ({ genre: g, items: [] }));
    }
  }
}

export async function genrePage(genre: string, page: number, sort: string): Promise<CatalogItem[]> {
  const sa = showAdult();
  const cacheKey = `genrePage:${sa}:${genre}:${page}:${sort}`;
  const fresh = cache.getFresh(cacheKey);
  if (fresh) return fresh;
  const adult = adultClause(sa);
  const query = `query { Page(page: ${page}, perPage: 20) { media(type: ANIME, genre: "${String(genre).replace(/"/g, '\\"')}", sort: ${sort}${adult}) { ${FIELDS} } } }`;
  try {
    const data = await anilistRequest(query);
    const items = (data?.Page?.media || []).map(mapAniListMedia);
    cache.set(cacheKey, items);
    return items;
  } catch {
    try {
      const ids = await getJikanGenreIds();
      const id = ids[String(genre).toLowerCase()];
      if (id) {
        const params = new URLSearchParams({
          genres: String(id),
          order_by: mapSortToJikan(sort),
          sort: 'asc',
          page: String(page),
          limit: '20',
        });
        if (!sa) params.set('sfw', 'true');
        const json: any = await jikanRequest(`/anime?${params.toString()}`);
        const items = (json?.data || []).map(mapJikanAnime);
        cache.set(cacheKey, items);
        return items;
      }
      return [];
    } catch {
      const stale = cache.getStale(cacheKey);
      return stale || [];
    }
  }
}

export async function top(sort: string, page = 1): Promise<CatalogItem[]> {
  const sa = showAdult();
  const cacheKey = `top:${sa}:${sort}:${page}`;
  const fresh = cache.getFresh(cacheKey);
  if (fresh) return fresh;
  const adult = adultClause(sa);
  const query = `query { Page(page: ${page}, perPage: 10) { media(type: ANIME, sort: ${sort}${adult}) { ${FIELDS} } } }`;
  try {
    const data = await anilistRequest(query);
    const items = (data?.Page?.media || []).map(mapAniListMedia);
    cache.set(cacheKey, items);
    return items;
  } catch {
    try {
      const params = new URLSearchParams({ limit: '10' });
      if (!sa) params.set('sfw', 'true');
      const json: any = await jikanRequest(`/top/anime?${params.toString()}`);
      const items = (json?.data || []).map(mapJikanAnime);
      cache.set(cacheKey, items);
      return items;
    } catch {
      const stale = cache.getStale(cacheKey);
      return stale || [];
    }
  }
}

export async function similar(ref: { anilistId?: number; malId?: number; title?: string }): Promise<CatalogItem[]> {
  const sa = showAdult();
  const cacheKey = `similar:${sa}:${ref?.anilistId || ''}:${ref?.malId || ''}:${ref?.title || ''}`;
  const fresh = cache.getFresh(cacheKey);
  if (fresh) return fresh;
  const adult = adultClause(sa);
  const esc = (s: any) => String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  // AniList path
  try {
    let media: any = null;
    if (ref?.anilistId) {
      const q = `query { Media(id: ${ref.anilistId}, type: ANIME) { id idMal title { romaji english } coverImage { large } bannerImage genres averageScore seasonYear format episodes recommendations(sort: RATING_DESC, perPage: 14) { nodes { mediaRecommendation { ${FIELDS} } } } } }`;
      const data = await anilistRequest(q);
      media = data?.Media;
    } else if (ref?.title) {
      const q = `query { Media(search: "${esc(ref.title)}", type: ANIME) { id idMal title { romaji english } coverImage { large } bannerImage genres averageScore seasonYear format episodes recommendations(sort: RATING_DESC, perPage: 14) { nodes { mediaRecommendation { ${FIELDS} } } } } }`;
      const data = await anilistRequest(q);
      media = data?.Media;
    }
    if (media) {
      const selfTitle = media?.title?.english || media?.title?.romaji || ref?.title || '';
      const selfGenres = Array.isArray(media?.genres) ? media.genres : [];
      let recs: CatalogItem[] = (media?.recommendations?.nodes || [])
        .map((n: any) => (n?.mediaRecommendation ? mapAniListMedia(n.mediaRecommendation) : null))
        .filter(Boolean);
      recs = recs.filter((r) => normalizeTitle(r.title) !== normalizeTitle(selfTitle));
      if (recs.length < 6) {
        try {
          const candQuery = `query { Page(page: 1, perPage: 50) { media(type: ANIME, sort: POPULARITY_DESC${adult}) { ${FIELDS} } } }`;
          const candData = await anilistRequest(candQuery);
          const candidates = (candData?.Page?.media || []).map(mapAniListMedia);
          recs = fillSimilar(recs, candidates, selfTitle, selfGenres, 6);
        } catch {}
      }
      cache.set(cacheKey, recs);
      return recs;
    }
  } catch {}

  // Jikan fallback
  try {
    let malId = ref?.malId;
    let selfGenres: string[] = [];
    let selfTitle = ref?.title || '';
    if (!malId && ref?.title) {
      const sj: any = await jikanRequest(`/anime?q=${encodeURIComponent(ref.title)}&limit=1`);
      const first = sj?.data?.[0];
      malId = first?.mal_id;
      selfTitle = first?.title_english || first?.title || selfTitle;
      selfGenres = Array.isArray(first?.genres) ? first.genres.map((g: any) => g?.name).filter(Boolean) : [];
    }
    if (malId) {
      try {
        const detail: any = await jikanRequest(`/anime/${malId}`);
        const d = detail?.data;
        if (d) {
          selfTitle = d.title_english || d.title || selfTitle;
          selfGenres = Array.isArray(d.genres) ? d.genres.map((g: any) => g?.name).filter(Boolean) : selfGenres;
        }
      } catch {}
      const recJson: any = await jikanRequest(`/anime/${malId}/recommendations`);
      const recs: CatalogItem[] = (recJson?.data || [])
        .map((r: any) => (r?.entry ? mapJikanAnime(r.entry) : null))
        .filter(Boolean);
      let result = recs.filter((r) => normalizeTitle(r.title) !== normalizeTitle(selfTitle));
      if (result.length < 6) {
        try {
          const params = new URLSearchParams({ limit: '25' });
          if (!sa) params.set('sfw', 'true');
          const topJson: any = await jikanRequest(`/top/anime?${params.toString()}`);
          const candidates = (topJson?.data || []).map(mapJikanAnime);
          result = fillSimilar(result, candidates, selfTitle, selfGenres, 6);
        } catch {}
      }
      cache.set(cacheKey, result);
      return result;
    }
  } catch {}

  const stale = cache.getStale(cacheKey);
  return stale || [];
}

export function clearCatalogCache() {
  cache.clear();
  try { storage.delete('jikanGenreIds'); } catch {}
}

export { GENRES };
