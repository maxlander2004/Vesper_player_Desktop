export interface CatalogItem {
  anilistId?: number;
  malId?: number;
  title: string;
  englishTitle?: string;
  image?: string;
  banner?: string;
  genres?: string[];
  score?: number;
  year?: number;
  format?: string;
  episodes?: number;
}

export const GENRES: string[] = [
  'Action', 'Adventure', 'Sci-Fi', 'Horror', 'Fantasy', 'Comedy', 'Romance',
  'Mystery', 'Drama', 'Supernatural', 'Psychological', 'Slice of Life', 'Sports',
  'Mecha', 'Thriller',
];

export function normalizeTitle(t: any): string {
  let s = String(t || '').toLowerCase();
  s = s.replace(/[^\w\s]/g, ' ');
  s = s.replace(/\b(season|part|cour)\s*\d+\b/g, '');
  s = s.replace(/\b\d+(st|nd|rd|th)\s*season\b/g, '');
  s = s.replace(/\b(dub|sub|dubbed|subbed)\b/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

export function tokenOverlap(a: any, b: any): number {
  const ta = new Set(normalizeTitle(a).split(' ').filter(Boolean));
  const tb = new Set(normalizeTitle(b).split(' ').filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  ta.forEach((t) => { if (tb.has(t)) inter++; });
  const union = new Set([...ta, ...tb]).size;
  return union > 0 ? inter / union : 0;
}

export function bestMatch(item: any, results: any[]): any | null {
  if (!results || results.length === 0) return null;
  const titles = [item?.title, item?.englishTitle].filter(Boolean);
  // exact normalised match wins (prefer same year on ties)
  const exactCandidates: any[] = [];
  for (const t of titles) {
    const nt = normalizeTitle(t);
    if (!nt) continue;
    for (const r of results) {
      if (normalizeTitle(r?.title) === nt) exactCandidates.push(r);
    }
  }
  if (exactCandidates.length) {
    const ym = item?.year ? exactCandidates.find((r: any) => r?.year && Number(r.year) === Number(item.year)) : undefined;
    return ym || exactCandidates[0];
  }
  let best: any = null;
  let bestScore = 0;
  let bestYearMatch = false;
  for (const r of results) {
    let score = 0;
    for (const t of titles.length ? titles : ['']) {
      score = Math.max(score, tokenOverlap(t, r?.title));
    }
    const yearMatch = !!item?.year && !!r?.year && Number(item.year) === Number(r.year);
    if (yearMatch) score = Math.min(1, score + 0.05);
    const isBetter = score > bestScore + 1e-9 ||
      (Math.abs(score - bestScore) <= 1e-9 && yearMatch && !bestYearMatch);
    if (isBetter) {
      best = r;
      bestScore = score;
      bestYearMatch = yearMatch;
    }
  }
  if (best && bestScore >= 0.8) return best;
  return null;
}

export function buildAniListGenreRowsQuery(genres: string[], showAdult: boolean): string {
  const aliases = genres.map((g, i) => {
    const adult = showAdult ? '' : ' isAdult: false';
    return `g${i}: Page(page: 1, perPage: 20) { media(type: ANIME, genre: "${String(g).replace(/"/g, '\\"')}", sort: POPULARITY_DESC${adult}) { id idMal title { romaji english } coverImage { large } bannerImage genres averageScore seasonYear format episodes } }`;
  });
  return `query { ${aliases.join(' ')} }`;
}

export function mapAniListMedia(m: any): CatalogItem {
  const english = m?.title?.english;
  const romaji = m?.title?.romaji;
  const title = (english && String(english).trim()) ? english : (romaji || '');
  return {
    anilistId: m?.id,
    malId: m?.idMal ?? undefined,
    title,
    englishTitle: english || undefined,
    image: m?.coverImage?.large,
    banner: m?.bannerImage,
    genres: Array.isArray(m?.genres) ? m.genres : undefined,
    score: m?.averageScore,
    year: m?.seasonYear,
    format: m?.format,
    episodes: m?.episodes,
  };
}

export function mapJikanAnime(a: any): CatalogItem {
  const english = a?.title_english;
  const title = english || a?.title || '';
  return {
    malId: a?.mal_id,
    anilistId: undefined,
    title,
    englishTitle: english || undefined,
    image: a?.images?.jpg?.large_image_url,
    banner: undefined,
    genres: Array.isArray(a?.genres) ? a.genres.map((g: any) => g?.name).filter(Boolean) : undefined,
    score: a?.score,
    year: a?.year,
    format: a?.type,
    episodes: a?.episodes,
  };
}

export function fillSimilar(
  recs: CatalogItem[],
  candidates: CatalogItem[],
  selfTitle: string,
  selfGenres: string[] = [],
  target = 6
): CatalogItem[] {
  const result: CatalogItem[] = [];
  const seen = new Set<string>();
  const selfNorm = normalizeTitle(selfTitle);
  for (const r of recs || []) {
    if (!r) continue;
    if (normalizeTitle(r.title) === selfNorm) continue;
    const key = String(r.anilistId || r.malId || r.title);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(r);
  }
  if (result.length >= target) return result;
  const selfGenreSet = new Set((selfGenres || []).map((g) => String(g).toLowerCase()));
  const overlapCount = (c: CatalogItem) => {
    const gs = (c.genres || []).map((g) => String(g).toLowerCase());
    let n = 0;
    gs.forEach((g) => { if (selfGenreSet.has(g)) n++; });
    return n;
  };
  const candSorted = [...(candidates || [])]
    .filter((c) => c && normalizeTitle(c.title) !== selfNorm)
    .filter((c) => overlapCount(c) >= 2)
    .sort((a, b) => (b.score || 0) - (a.score || 0));
  for (const c of candSorted) {
    if (result.length >= target) break;
    const key = String(c.anilistId || c.malId || c.title);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(c);
  }
  return result;
}

export interface CacheStore {
  get(key: string): any;
  set(key: string, value: any): void;
  delete?(key: string): void;
  keys?(): string[];
}

export class CatalogCache {
  ttlMs: number;
  backoffMs: number;
  mem = new Map<string, { data: any; fetchedAt: number }>();
  backoffUntil = 0;
  constructor(public store: CacheStore, ttlMs = 6 * 3600 * 1000, backoffMs = 60000) {
    this.ttlMs = ttlMs;
    this.backoffMs = backoffMs;
  }
  private persistKey(k: string) { return 'catalog:' + k; }
  isBackoff(now = Date.now()) { return now < this.backoffUntil; }
  mark429(now = Date.now()) { this.backoffUntil = now + this.backoffMs; }
  private fromStore(key: string) {
    try {
      const e = this.store.get(this.persistKey(key));
      if (e && typeof e.fetchedAt === 'number') {
        this.mem.set(key, e);
        return e;
      }
    } catch {}
    return null;
  }
  getFresh(key: string, now = Date.now()) {
    const e = this.mem.get(key) || this.fromStore(key);
    if (e && now - e.fetchedAt < this.ttlMs) return e.data;
    return null;
  }
  getStale(key: string) {
    const e = this.mem.get(key) || this.fromStore(key);
    return e ? e.data : null;
  }
  set(key: string, data: any, now = Date.now()) {
    const e = { data, fetchedAt: now };
    this.mem.set(key, e);
    try { this.store.set(this.persistKey(key), e); } catch {}
  }
  clear() {
    const memKeys = Array.from(this.mem.keys());
    this.mem.clear();
    this.backoffUntil = 0;
    const storeKeys = typeof (this.store as any).keys === 'function' ? (this.store as any).keys() : [];
    const toDelete = new Set<string>([
      ...memKeys.map((k) => 'catalog:' + k),
      ...storeKeys.filter((k: string) => String(k).startsWith('catalog:')),
    ]);
    toDelete.forEach((k) => {
      try { (this.store as any).delete(k); } catch {}
    });
  }
}
