import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '../../shared/types';

function readStoredSource(): string | null {
  try {
    return window.localStorage.getItem('vesper:activeSource');
  } catch {
    return null;
  }
}

export const useStore = create<any>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  setSettings: (s: any) => set({ settings: s }),
  loadSettings: async () => {
    const s = await window.api.storage.getSettings();
    set({ settings: s });
  },
  watchProgress: {},
  setWatchProgress: (p: any) => set({ watchProgress: p }),
  watchlist: [] as string[],
  setWatchlist: (l: any) => set({ watchlist: l }),
  downloads: [] as any[],
  setDownloads: (q: any) => set({ downloads: q }),
  modules: [] as any[],
  setModules: (m: any) => set({ modules: m }),
  activeModuleIds: [] as string[],
  setActiveModuleIds: (ids: any) => set({ activeModuleIds: ids }),
  activeSourceId: readStoredSource(),
  setActiveSourceId: (id: string | null) => {
    try {
      if (id) window.localStorage.setItem('vesper:activeSource', id);
      else window.localStorage.removeItem('vesper:activeSource');
    } catch {}
    set({ activeSourceId: id });
  },
  selectedQuality: 'Auto',
  setSelectedQuality: (q: string) => set({ selectedQuality: q }),
  playerState: null as any,
  setPlayerState: (s: any) => set({ playerState: s }),
}));
