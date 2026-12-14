import Store from 'electron-store';
import { DEFAULT_SETTINGS, Settings } from '../../shared/types';

const store = new Store({ name: 'vesper' });

export const storage = {
  getSettings(): Settings {
    const s = store.get('settings') as Settings | undefined;
    return { ...DEFAULT_SETTINGS, ...(s || {}) };
  },
  setSettings(s: Settings) {
    store.set('settings', s);
  },
  getWatchProgress(): Record<string, any> {
    return (store.get('watchProgress') as Record<string, any>) || {};
  },
  setWatchProgress(p: Record<string, any>) {
    store.set('watchProgress', p);
  },
  getWatchlist(): string[] {
    return (store.get('watchlist') as string[]) || [];
  },
  setWatchlist(list: string[]) {
    store.set('watchlist', list);
  },
  getDownloadQueue(): any[] {
    return (store.get('downloadQueue') as any[]) || [];
  },
  setDownloadQueue(q: any[]) {
    store.set('downloadQueue', q);
  },
  getInstalledModules(): Record<string, any> {
    return (store.get('installedModules') as Record<string, any>) || {};
  },
  setInstalledModules(m: Record<string, any>) {
    store.set('installedModules', m);
  },
  getRepositories(): string[] {
    return (store.get('repositories') as string[]) || [];
  },
  setRepositories(r: string[]) {
    store.set('repositories', r);
  },
  getRepoMeta(): Record<string, any> {
    return (store.get('repoMeta') as Record<string, any>) || {};
  },
  setRepoMeta(m: Record<string, any>) {
    store.set('repoMeta', m);
  },
  getModuleStates(): Record<string, boolean> {
    return (store.get('moduleStates') as Record<string, boolean>) || {};
  },
  setModuleStates(s: Record<string, boolean>) {
    store.set('moduleStates', s);
  },
  clearCache() {
    store.delete('cache');
  },
  exportData() {
    return store.store;
  },
  importData(data: any) {
    Object.keys(data || {}).forEach((k) => store.set(k, data[k]));
  },
};
