export function displayMediaTitle(id?: string, title?: string): string {
  if (title && String(title).trim()) return String(title).trim();
  let raw = String(id || '');
  try { raw = decodeURIComponent(raw); } catch {}
  raw = raw.replace(/^https?:\/\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  const segments = raw.split('/').filter(Boolean);
  let s = segments.pop() || raw;
  s = s.replace(/\.(html?|php|json|aspx?)$/i, '');
  s = s.replace(/(?:^|[-_ ])(ep|episode)[-_ ]?\d+$/i, '');
  s = s.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return 'Untitled';
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function episodeNumberFrom(item: any): number | null {
  const direct = item?.episodeNumber ?? item?.episode;
  if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
  const src = String(item?.episodeId || item?.episodeHref || '');
  const m = src.match(/(?:ep|episode|e)[-_/ ]?(\d{1,4})/i) || src.match(/\/(\d{1,4})\/?$/) || src.match(/[-_](\d{1,4})\/?$/);
  return m ? parseInt(m[1], 10) : null;
}

export function initialsFor(title: string): string {
  const words = String(title || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
