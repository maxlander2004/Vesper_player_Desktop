import { app, BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';

export type UpdateStatus = {
  status: 'idle' | 'dev' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
  version: string;
  availableVersion: string | null;
  progress: number | null;
  error: string | null;
};

let mainWindow: BrowserWindow | null = null;
let state: UpdateStatus = {
  status: 'idle',
  version: app.getVersion(),
  availableVersion: null,
  progress: null,
  error: null,
};

function send() {
  mainWindow?.webContents.send('updates:status', state);
}

autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.logger = console;

autoUpdater.on('checking-for-update', () => {
  state = { ...state, status: 'checking', error: null, progress: null };
  send();
});
autoUpdater.on('update-available', (info: any) => {
  state = { ...state, status: 'available', availableVersion: info?.version ?? null, error: null };
  send();
});
autoUpdater.on('update-not-available', () => {
  state = { ...state, status: 'not-available', availableVersion: null, error: null };
  send();
});
autoUpdater.on('download-progress', (p: any) => {
  state = { ...state, status: 'downloading', progress: typeof p?.percent === 'number' ? p.percent : null };
  send();
});
autoUpdater.on('update-downloaded', (info: any) => {
  state = { ...state, status: 'downloaded', availableVersion: info?.version ?? state.availableVersion, progress: 100, error: null };
  send();
});
autoUpdater.on('error', (err: any) => {
  state = { ...state, status: 'error', error: err?.message ?? String(err) };
  send();
});

export function setUpdateWindow(win: BrowserWindow | null) {
  mainWindow = win;
}

export function getUpdateStatus(): UpdateStatus {
  return state;
}

export function checkForUpdates() {
  if (!app.isPackaged) {
    state = { ...state, status: 'dev', error: null };
    send();
    return;
  }
  state = { ...state, status: 'checking', error: null, progress: null };
  send();
  autoUpdater.checkForUpdates().catch((err: any) => {
    state = { ...state, status: 'error', error: err?.message ?? String(err) };
    send();
  });
}

export function downloadUpdate() {
  if (!app.isPackaged) return;
  autoUpdater.downloadUpdate().catch((err: any) => {
    state = { ...state, status: 'error', error: err?.message ?? String(err) };
    send();
  });
}

export function installUpdate() {
  if (!app.isPackaged) return;
  autoUpdater.quitAndInstall();
}
