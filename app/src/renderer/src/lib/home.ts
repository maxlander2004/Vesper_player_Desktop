export interface HomeSection {
  id?: string;
  title?: string;
  style?: string;
  items?: any[];
  sourceModule?: string;
  viewAll?: any;
}

export function getFeaturedItems(sections: any[], max = 5): any[] {
  const out: any[] = [];
  const seen = new Set<string>();
  const first = Array.isArray(sections) && sections.length > 0 ? sections[0] : null;
  const items = first && Array.isArray(first.items) ? first.items : [];
  for (const it of items) {
    if (!it) continue;
    const hasArt = !!(it.backdrop || it.poster || it.image);
    if (!hasArt) continue;
    const key = String(it.href || it.id || it.title || '');
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push({ ...it, sourceModule: it.sourceModule || first.sourceModule, image: it.image || it.backdrop || it.poster });
    if (out.length >= max) break;
  }
  return out;
}

export function heroTitle(item: any): string {
  const title = String(item?.title || '').trim();
  const year = item?.year;
  if (year != null && String(year).trim() !== '') return `${title} (${year})`;
  return title;
}

export function heroGenres(item: any): string[] {
  const g = item?.genres;
  if (Array.isArray(g)) return g.filter((x) => x != null && String(x).trim() !== '').map((x) => String(x).trim());
  if (typeof g === 'string' && g.trim()) return g.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

export function heroDescription(item: any): string {
  return String(item?.description || item?.synopsis || item?.overview || item?.plot || '').trim();
}

export function orderSectionsForHome(sections: any[]): any[] {
  return [...(sections || [])].sort((a, b) => (isTop10Section(b) ? 1 : 0) - (isTop10Section(a) ? 1 : 0));
}

export function isTop10Section(sec: any): boolean {
  return sec?.style === 'top10' || String(sec?.title || '').toLowerCase().includes('top 10');
}

export function top10Items(section: any, limit = 10): any[] {
  const items = Array.isArray(section?.items) ? section.items : [];
  return items.slice(0, limit);
}
