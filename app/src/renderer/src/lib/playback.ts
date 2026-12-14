export function findNextEpisode(episodes: any[], currentHref: string): any | null {
  const index = episodes.findIndex((e: any) => e?.href === currentHref || e?.id === currentHref);
  if (index < 0 || index + 1 >= episodes.length) return null;
  return episodes[index + 1];
}

export function shouldResumeProgress(progress: any, episodeHref: string): boolean {
  if (!progress) return false;
  if (!progress.episodeId) return true;
  return progress.episodeId === episodeHref;
}

export function progressKey(mediaId: string, episodeHref?: string, type?: string): string {
  if (type === 'series' && episodeHref) return `${mediaId}::${episodeHref}`;
  return mediaId;
}

export function baseMediaId(key: string): string {
  return String(key).split('::')[0];
}