export type DownloadTarget = {
  mediaId?: string;
  mediaType?: string;
  season?: number;
  episode?: number;
  episodeHref?: string;
};

// These states mean the episode is already downloaded or still being downloaded.
export function isBlockingDownloadStatus(status: string): boolean {
  return status === 'queued' || status === 'downloading' || status === 'paused' || status === 'completed';
}

export function sameDownloadTarget(a: DownloadTarget, b: DownloadTarget): boolean {
  if (!a.mediaId || !b.mediaId || a.mediaId !== b.mediaId) return false;
  const aType = a.mediaType || 'movie';
  const bType = b.mediaType || 'movie';
  if (aType !== bType) return false;
  if (aType === 'series') {
    if (a.season != null && b.season != null && a.episode != null && b.episode != null) {
      return Number(a.season) === Number(b.season) && Number(a.episode) === Number(b.episode);
    }
    return !!a.episodeHref && a.episodeHref === b.episodeHref;
  }
  return true;
}

export function findBlockingDownload(queue: any[], target: DownloadTarget): any | null {
  if (!target?.mediaId) return null;
  for (const item of queue || []) {
    if (!item || !isBlockingDownloadStatus(String(item.status || ''))) continue;
    if (sameDownloadTarget(item, target)) return item;
  }
  return null;
}

const STANDARD_HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 320];

// Turn a real video height from the file into a quality label like "720p".
export function qualityLabelFromHeight(height: number): string | null {
  if (!height || height < 200 || height > 4320) return null;
  let best = STANDARD_HEIGHTS[0];
  for (const h of STANDARD_HEIGHTS) {
    if (Math.abs(h - height) < Math.abs(best - height)) best = h;
  }
  if (Math.abs(best - height) / best <= 0.18) return `${best}p`;
  return `${Math.round(height)}p`;
}
