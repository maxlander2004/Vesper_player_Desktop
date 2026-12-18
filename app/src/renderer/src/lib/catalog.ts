import { bestMatch, normalizeTitle, CatalogItem } from '../../../shared/catalog';
import { getActiveVideoModules } from './api';

export { bestMatch, normalizeTitle };
export type { CatalogItem };

const lookupCache = new Map<string, { href: string; sourceModule: string } | null>();

export async function resolvePlayable(item: any): Promise<{ href: string; sourceModule: string } | null> {
  const key = String(item?.anilistId || item?.malId || item?.title || '');
  if (lookupCache.has(key)) return lookupCache.get(key)!;
  try {
    const mods = await getActiveVideoModules();
    const titles = [item?.title, item?.englishTitle].filter(Boolean);
    for (const mod of mods) {
      for (const t of titles) {
        try {
          const r = await window.api.modules.call(mod, 'searchResults', t);
          const arr = Array.isArray(r) ? r : (r?.items || []);
          const match = bestMatch(item, Array.isArray(arr) ? arr : []);
          if (match) {
            const res = { href: String(match.href || match.id || ''), sourceModule: String(match.sourceModule || mod) };
            if (!res.href) continue;
            lookupCache.set(key, res);
            return res;
          }
        } catch {}
      }
    }
  } catch {}
  lookupCache.set(key, null);
  return null;
}

export function markResolved(item: any, value: { href: string; sourceModule: string } | null) {
  const key = String(item?.anilistId || item?.malId || item?.title || '');
  lookupCache.set(key, value);
}
