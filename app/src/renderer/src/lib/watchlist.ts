export interface WatchlistEntry {
  id: string;
  title?: string;
  image?: string;
  type?: 'movie' | 'series';
  sourceModule?: string;
  addedAt?: number;
}

// Old watchlists stored only the id string. New ones store title, poster and type too.
export function normalizeWatchlist(list: any[]): WatchlistEntry[] {
  const out: WatchlistEntry[] = [];
  for (const raw of list || []) {
    if (!raw) continue;
    if (typeof raw === 'string') {
      if (!out.some((e) => e.id === raw)) out.push({ id: raw });
      continue;
    }
    const id = String(raw.id ?? raw.href ?? '');
    if (!id) continue;
    const entry: WatchlistEntry = {
      id,
      title: raw.title || undefined,
      image: raw.image || raw.backdrop || raw.poster || undefined,
      type: raw.type === 'movie' || raw.type === 'series' ? raw.type : undefined,
      sourceModule: raw.sourceModule || undefined,
      addedAt: raw.addedAt || undefined,
    };
    if (!out.some((e) => e.id === entry.id)) out.push(entry);
  }
  return out;
}

export function watchlistId(item: any): string {
  return typeof item === 'string' ? item : String(item?.id ?? '');
}

export function isInWatchlist(list: any[], id: string): boolean {
  return (list || []).some((item) => watchlistId(item) === id);
}

export function toggleWatchlistList(list: any[], entry: WatchlistEntry): WatchlistEntry[] {
  const current = normalizeWatchlist(list);
  if (current.some((e) => e.id === entry.id)) return current.filter((e) => e.id !== entry.id);
  return [...current, { ...entry, addedAt: Date.now() }];
}
