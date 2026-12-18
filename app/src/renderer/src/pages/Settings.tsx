import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { DEFAULT_SETTINGS } from '../../../shared/types';
import { ModuleManagerPanel } from './Modules';

export default function Settings() {
  const settings = useStore((s) => s.settings);
  const setSettings = (s: any) => useStore.getState().setSettings(s);
  const [local, setLocal] = useState<any>(null);
  const [updateStatus, setUpdateStatus] = useState<any>(null);
  const [modulesOpen, setModulesOpen] = useState(false);
  useEffect(() => {
    if (!window.api?.updates) return;
    window.api.updates.status().then(setUpdateStatus).catch(() => {});
    window.api.updates.onStatus(setUpdateStatus);
  }, []);
  const localRef = useRef<any>(null);
  const saveToken = useRef(0);
  const writeQueue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    const next = { ...settings };
    localRef.current = next;
    setLocal(next);
  }, [settings]);

  if (!local) return null;

  // Writes run in order, and only the newest write updates the shared store.
  const persist = async (next: any) => {
    const token = ++saveToken.current;
    writeQueue.current = writeQueue.current
      .then(() => window.api.storage.setSettings(next))
      .catch((err) => console.error('settings save failed', err));
    await writeQueue.current;
    if (token === saveToken.current) setSettings(next);
  };
  const update = (patch: any) => {
    const base = localRef.current || {};
    const next = { ...base, ...(typeof patch === 'function' ? patch(base) : patch) };
    localRef.current = next;
    setLocal(next);
    void persist(next);
  };
  const save = async () => { await persist(localRef.current || local); };
  const resetDefaults = () => {
    const next = { ...DEFAULT_SETTINGS };
    localRef.current = next;
    setLocal(next);
    void persist(next);
  };

  const updateLabel = (s: any) => {
    if (!s) return 'Not checked yet';
    switch (s.status) {
      case 'checking': return 'Checking GitHub for updates…';
      case 'available': return `Version ${s.availableVersion || ''} is available. Click Download update.`;
      case 'not-available': return 'You have the latest version.';
      case 'downloading': return `Downloading update…${s.progress != null ? ` ${Math.round(s.progress)}%` : ''}`;
      case 'downloaded': return 'Update is ready. Click Restart and install.';
      case 'error': return `Update check failed: ${s.error || 'Unknown error'}`;
      case 'dev': return 'Update check works in the installed app only. This is a development build.';
      default: return 'Not checked yet';
    }
  };

  const browseDir = async () => {
    const d = await window.api.dialog.selectDir();
    if (d) update({ downloadDir: d });
  };

  return (
    <div>
      <div className="settings-section">
        <h3 style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => setModulesOpen((v) => !v)}>
          {modulesOpen ? '▾' : '▸'} Modules — Download & Manage
        </h3>
        {modulesOpen && (
          <>
            <p className="settings-help">Add a module repository, then install, update, enable, disable or remove modules here.</p>
            <ModuleManagerPanel />
          </>
        )}
      </div>

      <div className="settings-section">
        <h3>Modules & Repository</h3>
        <div className="settings-row">
          <span>Default repository URL</span>
          <input className="input" style={{ width: 360 }} value={local.defaultRepository} onChange={(e) => update({ defaultRepository: e.target.value })} />
        </div>
        <div className="settings-row">
          <span>Auto-check updates</span>
          <div className={'toggle' + (local.autoCheckUpdates ? ' on' : '')} onClick={() => update((cur: any) => ({ autoCheckUpdates: !cur.autoCheckUpdates }))} />
        </div>
        <div className="settings-row">
          <span>Checksum verification enforcement</span>
          <div className={'toggle' + (local.checksumVerification ? ' on' : '')} onClick={() => update((cur: any) => ({ checksumVerification: !cur.checksumVerification }))} />
        </div>
      </div>

      <div className="settings-section">
        <h3>Content</h3>
        <div className="settings-row">
          <span>Show adult-rated titles</span>
          <div className={'toggle' + (local.showAdultTitles ? ' on' : '')} onClick={() => {
            const next = !local.showAdultTitles;
            update({ showAdultTitles: next });
            try { window.api.catalog.clearCache(); } catch {}
          }} />
        </div>
      </div>

      <div className="settings-section">
        <h3>Playback & Quality</h3>
        <div className="settings-row">
          <span>Default streaming quality</span>
          <select className="input" style={{ width: 160 }} value={local.defaultStreamingQuality} onChange={(e) => update({ defaultStreamingQuality: e.target.value })}>
            {['Auto', '2160p', '1440p', '1080p', '720p', '480p', '320p'].map((q) => <option key={q}>{q}</option>)}
          </select>
        </div>
        <div className="settings-row">
          <span>Minimum quality floor</span>
          <select className="input" style={{ width: 160 }} value={local.minQualityFloor} onChange={(e) => update({ minQualityFloor: e.target.value })}>
            {['320p', '360p', '480p', '720p', '1080p'].map((q) => <option key={q}>{q}</option>)}
          </select>
        </div>
        <div className="settings-row">
          <span>Auto-play next episode</span>
          <div className={'toggle' + (local.autoPlayNext ? ' on' : '')} onClick={() => update((cur: any) => ({ autoPlayNext: !cur.autoPlayNext }))} />
        </div>
        <div className="settings-row">
          <span>Default playback speed</span>
          <select className="input" style={{ width: 120 }} value={local.defaultPlaybackSpeed} onChange={(e) => update({ defaultPlaybackSpeed: parseFloat(e.target.value) })}>
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => <option key={s} value={s}>{s}x</option>)}
          </select>
        </div>
        <div className="settings-row">
          <span>Seek step (s)</span>
          <input type="number" className="input" style={{ width: 120 }} value={local.seekStep} onChange={(e) => update({ seekStep: parseInt(e.target.value) || 10 })} />
        </div>
        <div className="settings-row">
          <span>Resume from last position</span>
          <div className={'toggle' + (local.resumeFromLast ? ' on' : '')} onClick={() => update((cur: any) => ({ resumeFromLast: !cur.resumeFromLast }))} />
        </div>
      </div>

      <div className="settings-section">
        <h3>Downloads & Storage</h3>
        <div className="settings-row">
          <span>Download directory</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" style={{ width: 300 }} value={local.downloadDir} placeholder="Choose a folder" readOnly />
            <button className="btn" onClick={browseDir}>Browse</button>
          </div>
        </div>
        <div className="settings-row">
          <span>Naming template</span>
          <input className="input" style={{ width: 360 }} value={local.namingTemplate} onChange={(e) => update({ namingTemplate: e.target.value })} />
        </div>
        <div className="settings-row">
          <span>Default download quality</span>
          <select className="input" style={{ width: 160 }} value={local.defaultDownloadQuality} onChange={(e) => update({ defaultDownloadQuality: e.target.value })}>
            {['320p', '360p', '480p', '720p', '1080p', '1440p', '2160p'].map((q) => <option key={q}>{q}</option>)}
          </select>
        </div>
        <div className="settings-row">
          <span>Fallback when preferred unavailable</span>
          <select className="input" style={{ width: 160 }} value={local.downloadFallback} onChange={(e) => update({ downloadFallback: e.target.value })}>
            <option value="closest">Closest</option>
            <option value="lowest">Lowest (320p)</option>
            <option value="cancel">Cancel</option>
          </select>
        </div>
        <div className="settings-row">
          <span>Max concurrent downloads</span>
          <input type="number" className="input" style={{ width: 120 }} min={1} max={8} value={local.maxConcurrentDownloads} onChange={(e) => update({ maxConcurrentDownloads: parseInt(e.target.value) || 3 })} />
        </div>
        <div className="settings-row">
          <span>Download speed limit (KB/s, 0 = unlimited)</span>
          <input type="number" className="input" style={{ width: 120 }} value={local.downloadSpeedLimit} onChange={(e) => update({ downloadSpeedLimit: parseInt(e.target.value) || 0 })} />
        </div>
      </div>

      <div className="settings-section">
        <h3>Appearance & Desktop</h3>
        <div className="settings-row">
          <span>Theme</span>
          <select className="input" style={{ width: 120 }} value={local.theme} onChange={(e) => update({ theme: e.target.value })}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </div>
        <div className="settings-row">
          <span>Card density</span>
          <select className="input" style={{ width: 120 }} value={local.cardDensity} onChange={(e) => update({ cardDensity: e.target.value })}>
            <option value="compact">Compact</option>
            <option value="spacious">Spacious</option>
          </select>
        </div>
        <div className="settings-row">
          <span>Hardware acceleration</span>
          <div className={'toggle' + (local.hardwareAcceleration ? ' on' : '')} onClick={() => update((cur: any) => ({ hardwareAcceleration: !cur.hardwareAcceleration }))} />
        </div>
        <div className="settings-row">
          <span>Launch to tray</span>
          <div className={'toggle' + (local.launchToTray ? ' on' : '')} onClick={() => update((cur: any) => ({ launchToTray: !cur.launchToTray }))} />
        </div>
      </div>

      <div className="settings-section">
        <h3>Library, Cache & Data</h3>
        <div className="settings-row">
          <span>Clear cache (preserves history & downloads)</span>
          <button className="btn" onClick={async () => { await window.api.storage.clearCache(); alert('Cache cleared'); }}>Clear</button>
        </div>
        <div className="settings-row">
          <span>Export data (JSON)</span>
          <button className="btn" onClick={async () => {
            const d = await window.api.storage.exportData();
            const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a'); a.href = url; a.download = 'vesper-backup.json'; a.click();
            URL.revokeObjectURL(url);
          }}>Export</button>
        </div>
        <div className="settings-row">
          <span>Import data (JSON)</span>
          <input type="file" accept="application/json" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            const text = await f.text();
            await window.api.storage.importData(JSON.parse(text));
            const s = await window.api.storage.getSettings();
            localRef.current = { ...s };
            setSettings(s); setLocal({ ...s });
            alert('Imported');
          }} />
        </div>
      </div>

      <div className="settings-section">
        <h3>App Updates</h3>
        <div className="settings-row">
          <span>Current version: {updateStatus?.version || '—'}</span>
          <button className="btn" onClick={() => window.api.updates.check()}>Check for updates</button>
        </div>
        <div className="settings-row">
          <span>Status: {updateLabel(updateStatus)}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" disabled={updateStatus?.status === 'checking'} onClick={() => window.api.updates.check()}>Check for updates</button>
            {updateStatus?.status === 'available' && <button className="btn primary" onClick={() => window.api.updates.download()}>Download update</button>}
            {updateStatus?.status === 'downloaded' && <button className="btn primary" onClick={() => window.api.updates.install()}>Restart and install</button>}
          </div>
        </div>
        {updateStatus?.error && updateStatus?.status !== 'error' && <p className="settings-help" style={{ color: 'var(--danger, #ff6b6b)' }}>{updateStatus.error}</p>}
      </div>

      <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
        <button className="btn primary" onClick={save}>Save Settings</button>
        <button className="btn" onClick={resetDefaults}>Reset to Defaults</button>
      </div>
    </div>
  );
}
