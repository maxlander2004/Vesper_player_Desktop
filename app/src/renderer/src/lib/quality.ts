const ORDER = ['320p', '360p', '480p', '720p', '1080p', '1440p', '2160p'];

export function qualityRank(q: string): number {
  const i = ORDER.indexOf(q);
  return i === -1 ? -1 : i;
}

export function pickQuality(available: any[], preferred: string, fallback: 'closest' | 'lowest' | 'cancel' = 'closest'): any | null {
  if (!available || available.length === 0) return null;
  // Auto: start from the lowest quality and move upward.
  if (preferred === 'Auto') {
    const sorted = [...available].sort((a, b) => qualityRank(a.label) - qualityRank(b.label));
    return sorted[0] || null;
  }
  const exact = available.find((q) => q.label === preferred);
  if (exact) return exact;
  if (fallback === 'cancel') return null;
  if (fallback === 'lowest') {
    // lowest available >= 320p
    return available.reduce((a, b) => (qualityRank(a.label) <= qualityRank(b.label) ? a : b));
  }
  // closest: prefer >= preferred, else highest available
  const prefRank = qualityRank(preferred);
  const higher = available.filter((q) => qualityRank(q.label) >= prefRank).sort((a, b) => qualityRank(a.label) - qualityRank(b.label));
  if (higher.length) return higher[0];
  const sorted = [...available].sort((a, b) => qualityRank(b.label) - qualityRank(a.label));
  return sorted[0];
}
