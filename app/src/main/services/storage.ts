import Store from 'electron-store';
import { DEFAULT_SETTINGS, Settings } from '../../shared/types';

function createStore(): any {
  try {
    const electron = require('electron');
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
      return new Store({ name: 'vesper' });
    }
  } catch {}
  const os = require('os');
  const path = require('path');
  return new Store({ name: 'vesper', cwd: path.join(os.tmpdir(), 'vesper-test-store') });
}

const store = createStore();

export const storage = {
  getSettings(): Settings {
    const s = (store as any).get('settings') as Settings | undefined;
    return { ...DEFAULT_SETTINGS, ...(s || {}) };
  },
  setSettings(s: Settings) {
    (store as any).set('settings', s);
  },
  getWatchProgress(): Record<string, any> {
    return ((store as any).get('watchProgress') as Record<string, any>) || {};
  },
  setWatchProgress(p: Record<string, any>) {
    (store as any).set('watchProgress', p);
  },
  getWatchlist(): any[] {
    return ((store as any).get('watchlist') as any[]) || [];
  },
  setWatchlist(list: any[]) {
    (store as any).set('watchlist', list);
  },
  getDownloadQueue(): any[] {
    return ((store as any).get('downloadQueue') as any[]) || [];
  },
  setDownloadQueue(q: any[]) {
    (store as any).set('downloadQueue', q);
  },
  getInstalledModules(): Record<string, any> {
    return ((store as any).get('installedModules') as Record<string, any>) || {};
  },
  setInstalledModules(m: Record<string, any>) {
    (store as any).set('installedModules', m);
  },
  getRepositories(): string[] {
    return ((store as any).get('repositories') as string[]) || [];
  },
  setRepositories(r: string[]) {
    (store as any).set('repositories', r);
  },
  getRepoMeta(): Record<string, any> {
    return ((store as any).get('repoMeta') as Record<string, any>) || {};
  },
  setRepoMeta(m: Record<string, any>) {
    (store as any).set('repoMeta', m);
  },
  getModuleStates(): Record<string, boolean> {
    return ((store as any).get('moduleStates') as Record<string, boolean>) || {};
  },
  setModuleStates(s: Record<string, boolean>) {
    (store as any).set('moduleStates', s);
  },
  clearCache() {
    (store as any).delete('cache');
  },
  get(key: string): any {
    return (store as any).get(key);
  },
  set(key: string, value: any) {
    (store as any).set(key, value);
  },
  delete(key: string) {
    (store as any).delete(key);
  },
  keys(): string[] {
    try { return Object.keys((store as any).store || {}); } catch { return []; }
  },
  exportData() {
    return (store as any).store;
  },
  importData(data: any) {
    Object.keys(data || {}).forEach((k) => (store as any).set(k, data[k]));
  },
};
