import { useStore } from '../store';

function parseLoose(value: any): any {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text || (text[0] !== '{' && text[0] !== '[')) return value;
  try { return JSON.parse(text); } catch { return value; }
}

// Turn an IPC or module error into a short text for the user.
export function cleanErrorMessage(e: any): string {
  let msg = typeof e === 'string' ? e : (e?.message || String(e || ''));
  msg = msg.replace(/^Error invoking remote method '[^']+':\s*/i, '');
  msg = msg.replace(/^(Error:\s*)+/i, '').trim();
  return msg || 'Something went wrong.';
}

export async function getActiveVideoModules(): Promise<string[]> {
  const ids = await window.api.modules.activeVideo();
  const selected = useStore.getState().activeSourceId;
  if (selected && ids.includes(selected)) return [selected, ...ids.filter((i: string) => i !== selected)];
  return ids;
}

export async function searchAll(query: string, opts?: { allModules?: boolean }) {
  const ids: string[] = await window.api.modules.activeVideo();
  const selected = useStore.getState().activeSourceId;
  const ordered = selected && ids.includes(selected) ? [selected, ...ids.filter((i) => i !== selected)] : ids;
  const preferred = opts?.allModules ? ordered : ordered.slice(0, 1);
  const rest = ordered.slice(preferred.length);
  const results: any[] = [];
  const runOne = async (id: string) => {
    try {
      const r = parseLoose(await window.api.modules.call(id, 'searchResults', query));
      const arr = Array.isArray(r) ? r : (r?.items || []);
      if (Array.isArray(arr)) arr.forEach((c: any) => { if (c) results.push({ ...c, sourceModule: id }); });
    } catch (e) { console.error('search fail', id, e); }
  };
  for (const id of preferred) await runOne(id);
  // If the chosen source gave nothing, try the other sources so search still works.
  if (results.length === 0 && rest.length > 0) {
    for (const id of rest) await runOne(id);
  }
  return results;
}

export async function discoveryHomeAll() {
  const ids = await getActiveVideoModules();
  const sections: any[] = [];
  for (const id of ids) {
    try {
      const r = parseLoose(await window.api.modules.call(id, 'discoveryHome'));
      const secs = r?.sections || [];
      secs.forEach((s: any) => sections.push({ ...s, sourceModule: id }));
    } catch (e) { console.error('home fail', id, e); }
  }
  return sections;
}

export async function extractDetails(moduleId: string, id: string) {
  const r = parseLoose(await window.api.modules.call(moduleId, 'extractDetails', id));
  return { ...r, sourceModule: moduleId };
}

export async function extractEpisodes(moduleId: string, id: string) {
  const r = parseLoose(await window.api.modules.call(moduleId, 'extractEpisodes', id));
  return Array.isArray(r) ? r : (r?.episodes || []);
}

export async function extractStream(moduleId: string, episodeHref: string, lang = 'sub') {
  return parseLoose(await window.api.modules.call(moduleId, 'extractStreamUrl', episodeHref, lang));
}
