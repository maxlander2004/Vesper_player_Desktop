import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { moduleManager } from './services/moduleManager';
import { downloadManager } from './services/downloadManager';
import { probeStreamSize } from './services/hlsDownload';
import { storage } from './services/storage';
import * as catalog from './services/catalog';
import { setUpdateWindow, checkForUpdates, downloadUpdate, installUpdate, getUpdateStatus } from './services/updater';

// Prevent a single file or network error from crashing the whole app.
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception in main process:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection in main process:', reason);
});

let mainWindow: BrowserWindow | null = null;

// Use the installed app identity so Windows shows the real app name and icon in notifications.
if (process.platform === 'win32') app.setAppUserModelId('com.vesper.player');

function resolveWindowIcon(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.png'),
    path.join(app.getAppPath(), 'resources', 'icon.png'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0d0e12',
    icon: resolveWindowIcon(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  downloadManager.setWindow(mainWindow);
  setUpdateWindow(mainWindow);
  return mainWindow;
}

app.whenReady().then(async () => {
  createWindow();
  downloadManager.init();
  await moduleManager.loadAllInstalled();
  // auto-check app updates if enabled
  const settings = storage.getSettings();
  if (settings.autoCheckUpdates) {
    setTimeout(() => checkForUpdates(), 5000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// App updates
ipcMain.handle('updates:check', () => { checkForUpdates(); return true; });
ipcMain.handle('updates:download', () => { downloadUpdate(); return true; });
ipcMain.handle('updates:install', () => { installUpdate(); return true; });
ipcMain.handle('updates:status', () => getUpdateStatus());

// Window controls
ipcMain.handle('window:minimize', () => mainWindow?.minimize());
ipcMain.handle('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
});
ipcMain.handle('window:close', () => mainWindow?.close());
ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);

// Storage
ipcMain.handle('storage:getSettings', () => storage.getSettings());
ipcMain.handle('storage:setSettings', (_e, s) => { storage.setSettings(s); return true; });
ipcMain.handle('storage:getWatchProgress', () => storage.getWatchProgress());
ipcMain.handle('storage:setWatchProgress', (_e, p) => { storage.setWatchProgress(p); return true; });
ipcMain.handle('storage:getWatchlist', () => storage.getWatchlist());
ipcMain.handle('storage:setWatchlist', (_e, l) => { storage.setWatchlist(l); return true; });
ipcMain.handle('storage:clearCache', () => { storage.clearCache(); return true; });
ipcMain.handle('storage:exportData', () => storage.exportData());
ipcMain.handle('storage:importData', (_e, d) => { storage.importData(d); return true; });

// Dialogs
ipcMain.handle('dialog:selectDir', async () => {
  const r = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('shell:openPath', (_e, p) => shell.openPath(p));
ipcMain.handle('shell:showItem', (_e, p) => { shell.showItemInFolder(p); return true; });

// Catalog (AniList / Jikan)
ipcMain.handle('catalog:genreRows', async (_e, genres: string[]) => catalog.genreRows(Array.isArray(genres) ? genres : []));
ipcMain.handle('catalog:genrePage', async (_e, genre: string, page: number, sort: string) => catalog.genrePage(String(genre || ''), Number(page) || 1, String(sort || 'POPULARITY_DESC')));
ipcMain.handle('catalog:top', async (_e, sort: string, page: number) => catalog.top(String(sort || 'TRENDING_DESC'), Number(page) || 1));
ipcMain.handle('catalog:similar', async (_e, ref: any) => catalog.similar(ref || {}));
ipcMain.handle('catalog:clearCache', () => { catalog.clearCatalogCache(); return true; });

// Modules
ipcMain.handle('modules:fetchRepo', async (_e, url) => moduleManager.fetchRepository(url));
ipcMain.handle('modules:install', async (_e, repoUrl, moduleId) => moduleManager.installModule(repoUrl, moduleId));
ipcMain.handle('modules:remove', async (_e, moduleId) => moduleManager.removeModule(moduleId));
ipcMain.handle('modules:load', async (_e, moduleId) => moduleManager.loadModule(moduleId));
ipcMain.handle('modules:toggle', (_e, moduleId, enabled) => { moduleManager.toggleModule(moduleId, enabled); return true; });
ipcMain.handle('modules:isEnabled', (_e, moduleId) => moduleManager.isEnabled(moduleId));
ipcMain.handle('modules:installed', () => moduleManager.listInstalled());
ipcMain.handle('modules:call', async (_e, moduleId, fn, ...args) => moduleManager.call(moduleId, fn, ...args));
ipcMain.handle('modules:activeVideo', () => {
  const installed = storage.getInstalledModules();
  const states = storage.getModuleStates();
  return Object.keys(installed).filter((id) => {
    const m = installed[id]?.moduleJson;
    return m?.contentType === 'video' && states[id] !== false;
  });
});

// Downloads
ipcMain.handle('downloads:list', () => downloadManager.list());
ipcMain.handle('downloads:add', (_e, item) => downloadManager.add(item));
ipcMain.handle('downloads:pause', (_e, id) => { downloadManager.pause(id); return true; });
ipcMain.handle('downloads:resume', (_e, id) => { downloadManager.resume(id); return true; });
ipcMain.handle('downloads:cancel', (_e, id) => { downloadManager.cancel(id); return true; });
ipcMain.handle('downloads:remove', (_e, id) => { downloadManager.remove(id); return true; });
ipcMain.handle('downloads:retry', (_e, id) => { downloadManager.retry(id); return true; });
ipcMain.handle('downloads:pauseAll', () => { downloadManager.pauseAll(); return true; });
ipcMain.handle('downloads:resumeAll', () => { downloadManager.resumeAll(); return true; });
ipcMain.handle('downloads:clearCompleted', () => { downloadManager.clearCompleted(); return true; });
ipcMain.handle('downloads:openFile', (_e, id) => { downloadManager.openFile(id); return true; });
ipcMain.handle('downloads:showInFolder', (_e, id) => { downloadManager.showInFolder(id); return true; });
ipcMain.handle('downloads:defaultDir', () => app.getPath('downloads'));
ipcMain.handle('downloads:probeSizes', async (_e, items) => {
  const list = Array.isArray(items) ? items : [];
  return Promise.all(list.map(async (item: any) => {
    const probe = await probeStreamSize({
      url: String(item?.url || ''),
      headers: item?.headers,
      quality: item?.quality || item?.label,
    });
    return { label: item?.label, bytes: probe.bytes, duration: probe.duration };
  }));
});
