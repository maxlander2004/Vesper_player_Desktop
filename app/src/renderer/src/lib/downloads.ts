export const QUALITY_ORDER = ['320p', '360p', '480p', '720p', '1080p', '1440p', '2160p'];

export function sanitizeFilename(name: string): string {
  return String(name || 'Untitled')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'Untitled';
}

export function episodeCode(season: number, episode: number): string {
  const s = Number.isFinite(season) && season > 0 ? season : 1;
  const e = Number.isFinite(episode) && episode > 0 ? episode : 1;
  return `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}`;
}

export function seasonNumberFrom(ep: any, fallback = 1): number {
  const direct = ep?.season ?? ep?.seasonNumber;
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) return direct;
  const src = String(ep?.title || ep?.href || ep?.id || '');
  const m = src.match(/\bS(\d{1,2})\s*E\d{1,3}\b/i) || src.match(/season[-_/ ]?(\d{1,2})/i);
  return m ? parseInt(m[1], 10) : fallback;
}

export function episodeTitleFrom(ep: any): string {
  const raw = String(ep?.title || '').trim();
  const num = ep?.number;
  if (!raw || /^episode\s*\d+$/i.test(raw) || raw === String(num)) return '';
  const cleaned = raw
    .replace(/^S\d{1,2}E\d{1,3}\s*[-–:]?\s*/i, '')
    .replace(/^Season\s*\d+\s*Episode\s*\d+\s*[-–:]?\s*/i, '')
    .trim();
  if (!cleaned || /^episode\s*\d+$/i.test(cleaned) || cleaned === String(num)) return '';
  return cleaned;
}

export function buildMovieFilename(title: string, quality: string): string {
  return `${sanitizeFilename(title)} [${quality}].mp4`;
}

export function buildEpisodeFilename(showTitle: string, season: number, episode: number, epTitle: string, quality: string): string {
  const code = episodeCode(season, episode);
  const cleanEp = epTitle ? ` - ${sanitizeFilename(epTitle)}` : '';
  return `${sanitizeFilename(showTitle)} - ${code}${cleanEp} [${quality}].mp4`;
}

// Sorted list of available quality labels for the picker.
export function availableQualities(stream: any): string[] {
  const list: any[] = Array.isArray(stream?.qualities) ? stream.qualities : [];
  const labels: string[] = list
    .map((q: any) => String(q?.label || '').trim())
    .filter((l: string) => l.length > 0);
  if (labels.length === 0) return [];
  const unique: string[] = Array.from(new Set(labels));
  return unique.sort((a, b) => QUALITY_ORDER.indexOf(a) - QUALITY_ORDER.indexOf(b));
}
