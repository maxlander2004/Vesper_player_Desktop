import { useStore } from '../store';

export async function getActiveVideoModules(): Promise<string[]> {
  const ids = await window.api.modules.activeVideo();
  const selected = useStore.getState().activeSourceId;
  if (selected && ids.includes(selected)) return [selected];
  return ids;
}

export async function searchAll(query: string, opts?: { allModules?: boolean }) {
  const ids = opts?.allModules ? await window.api.modules.activeVideo() : await getActiveVideoModules();
  const results: any[] = [];
  for (const id of ids) {
    try {
      const r = await window.api.modules.call(id, 'searchResults', query);
      const arr = Array.isArray(r) ? r : (r?.items || []);
      arr.forEach((c: any) => results.push({ ...c, sourceModule: id }));
    } catch (e) { console.error('search fail', id, e); }
  }
  return results;
}

export async function discoveryHomeAll() {
  const ids = await getActiveVideoModules();
  const sections: any[] = [];
  for (const id of ids) {
    try {
      const r = await window.api.modules.call(id, 'discoveryHome');
      const secs = r?.sections || [];
      secs.forEach((s: any) => sections.push({ ...s, sourceModule: id }));
    } catch (e) { console.error('home fail', id, e); }
  }
  return sections;
}

export async function extractDetails(moduleId: string, id: string) {
  const r = await window.api.modules.call(moduleId, 'extractDetails', id);
  return { ...r, sourceModule: moduleId };
}

export async function extractEpisodes(moduleId: string, id: string) {
  const r = await window.api.modules.call(moduleId, 'extractEpisodes', id);
  return Array.isArray(r) ? r : (r?.episodes || []);
}

export async function extractStream(moduleId: string, episodeHref: string, lang = 'sub') {
  const r = await window.api.modules.call(moduleId, 'extractStreamUrl', episodeHref, lang);
  return r;
}
