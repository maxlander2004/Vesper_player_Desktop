import { contextBridge, ipcRenderer } from 'electron';

const api = {
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  },
  storage: {
    getSettings: () => ipcRenderer.invoke('storage:getSettings'),
    setSettings: (s: any) => ipcRenderer.invoke('storage:setSettings', s),
    getWatchProgress: () => ipcRenderer.invoke('storage:getWatchProgress'),
    setWatchProgress: (p: any) => ipcRenderer.invoke('storage:setWatchProgress', p),
    getWatchlist: () => ipcRenderer.invoke('storage:getWatchlist'),
    setWatchlist: (l: any) => ipcRenderer.invoke('storage:setWatchlist', l),
    clearCache: () => ipcRenderer.invoke('storage:clearCache'),
    exportData: () => ipcRenderer.invoke('storage:exportData'),
    importData: (d: any) => ipcRenderer.invoke('storage:importData', d),
  },
  dialog: { selectDir: () => ipcRenderer.invoke('dialog:selectDir') },
  shell: { openPath: (p: string) => ipcRenderer.invoke('shell:openPath', p), showItem: (p: string) => ipcRenderer.invoke('shell:showItem', p) },
  modules: {
    fetchRepo: (url: string) => ipcRenderer.invoke('modules:fetchRepo', url),
    install: (repoUrl: string, moduleId: string) => ipcRenderer.invoke('modules:install', repoUrl, moduleId),
    remove: (moduleId: string) => ipcRenderer.invoke('modules:remove', moduleId),
    load: (moduleId: string) => ipcRenderer.invoke('modules:load', moduleId),
    toggle: (moduleId: string, enabled: boolean) => ipcRenderer.invoke('modules:toggle', moduleId, enabled),
    isEnabled: (moduleId: string) => ipcRenderer.invoke('modules:isEnabled', moduleId),
    installed: () => ipcRenderer.invoke('modules:installed'),
    call: (moduleId: string, fn: string, ...args: any[]) => ipcRenderer.invoke('modules:call', moduleId, fn, ...args),
    activeVideo: () => ipcRenderer.invoke('modules:activeVideo'),
  },
  downloads: {
    list: () => ipcRenderer.invoke('downloads:list'),
    add: (item: any) => ipcRenderer.invoke('downloads:add', item),
    pause: (id: string) => ipcRenderer.invoke('downloads:pause', id),
    resume: (id: string) => ipcRenderer.invoke('downloads:resume', id),
    cancel: (id: string) => ipcRenderer.invoke('downloads:cancel', id),
    remove: (id: string) => ipcRenderer.invoke('downloads:remove', id),
    retry: (id: string) => ipcRenderer.invoke('downloads:retry', id),
    pauseAll: () => ipcRenderer.invoke('downloads:pauseAll'),
    resumeAll: () => ipcRenderer.invoke('downloads:resumeAll'),
    clearCompleted: () => ipcRenderer.invoke('downloads:clearCompleted'),
    openFile: (id: string) => ipcRenderer.invoke('downloads:openFile', id),
    showInFolder: (id: string) => ipcRenderer.invoke('downloads:showInFolder', id),
    defaultDir: () => ipcRenderer.invoke('downloads:defaultDir'),
    probeSizes: (items: any[]) => ipcRenderer.invoke('downloads:probeSizes', items),
  },
  onDownloadsUpdate: (cb: (q: any) => void) => {
    ipcRenderer.on('downloads:update', (_e, q) => cb(q));
  },
  catalog: {
    genreRows: (genres: string[]) => ipcRenderer.invoke('catalog:genreRows', genres),
    genrePage: (genre: string, page: number, sort: string) => ipcRenderer.invoke('catalog:genrePage', genre, page, sort),
    top: (sort: string, page?: number) => ipcRenderer.invoke('catalog:top', sort, page),
    similar: (ref: any) => ipcRenderer.invoke('catalog:similar', ref),
    clearCache: () => ipcRenderer.invoke('catalog:clearCache'),
  },
  updates: {
    check: () => ipcRenderer.invoke('updates:check'),
    download: () => ipcRenderer.invoke('updates:download'),
    install: () => ipcRenderer.invoke('updates:install'),
    status: () => ipcRenderer.invoke('updates:status'),
    onStatus: (cb: (s: any) => void) => {
      ipcRenderer.on('updates:status', (_e, s) => cb(s));
    },
  },
};

contextBridge.exposeInMainWorld('api', api);
declare global { interface Window { api: typeof api; } }
