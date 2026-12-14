import React, { useEffect, useState } from 'react';
import { useStore } from '../store';

export default function Modules() {
  const [repos, setRepos] = useState<string[]>([]);
  const [repoUrl, setRepoUrl] = useState('https://github.com/kas021/Synthetiq-Modules.git');
  const [modules, setModules] = useState<any[]>([]);
  const [repoInfo, setRepoInfo] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [newRepo, setNewRepo] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const s = await window.api.storage.getSettings();
      setRepos(s.repositories || []);
      await refresh(s.defaultRepository || repoUrl);
    })();
  }, []);

  const refresh = async (url: string) => {
    setLoading(true);
    try {
      const r = await window.api.modules.fetchRepo(url);
      setRepoInfo(r.repoInfo);
      setModules(r.modules || []);
      setError('');
    } catch (e: any) {
      const msg = String(e?.message || e);
      setError(msg);
      alert('Failed to fetch repository: ' + msg);
    }
    setLoading(false);
  };

  const install = async (m: any) => {
    setLoading(true);
    try {
      await window.api.modules.install(repoUrl, m.moduleId);
      const r = await window.api.modules.fetchRepo(repoUrl);
      setModules(r.modules || []);
    } catch (e: any) {
      alert('Install failed: ' + (e?.message || e));
    }
    setLoading(false);
  };

  const remove = async (moduleId: string) => {
    await window.api.modules.remove(moduleId);
    const r = await window.api.modules.fetchRepo(repoUrl);
    setModules(r.modules || []);
  };

  const toggle = async (moduleId: string, enabled: boolean) => {
    await window.api.modules.toggle(moduleId, enabled);
    const r = await window.api.modules.fetchRepo(repoUrl);
    setModules(r.modules || []);
  };

  const addRepo = async () => {
    if (!newRepo) return;
    const s = await window.api.storage.getSettings();
    const list = Array.from(new Set([...(s.repositories || []), newRepo]));
    s.repositories = list;
    await window.api.storage.setSettings(s);
    setRepos(list);
    setNewRepo('');
  };

  const statusClass = (st: string) => {
    if (st === 'active') return 'status-active';
    if (st === 'update-available') return 'status-update';
    if (st === 'checksum-mismatch' || st === 'incompatible') return 'status-mismatch';
    return 'status-disabled';
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <select className="input" style={{ width: 320 }} value={repoUrl} onChange={(e) => { setRepoUrl(e.target.value); refresh(e.target.value); }}>
          {repos.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button className="btn" onClick={() => refresh(repoUrl)}>Refresh</button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        <input className="input" placeholder="Add custom repository URL" value={newRepo} onChange={(e) => setNewRepo(e.target.value)} />
        <button className="btn" onClick={addRepo}>Add</button>
      </div>
      {repoInfo && (
        <div style={{ marginBottom: 16, color: 'var(--text-muted)', fontSize: 13 }}>
          {repoInfo.name} • bundle v{repoInfo.bundleVersion} • min app {repoInfo.minAppVersion}
        </div>
      )}
      {error && <div style={{ color: '#ff6b6b', marginBottom: 12 }}>{error}</div>}
      {loading && <div className="skeleton" style={{ height: 200 }} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {modules.map((m) => (
          <div key={m.moduleId} style={{ padding: 14, background: 'var(--surface)', borderRadius: 8, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}>
            {m.presentation?.iconUrl && <img src={m.presentation.iconUrl} style={{ width: 40, height: 40, borderRadius: 8 }} />}
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{m.name} <span className={'status-badge ' + statusClass(m.status)}>{m.status}</span></div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>v{m.version} • {m.contentType} • {m.presentation?.category} • {m.presentation?.language}</div>
              {m.changelog && m.changelog[0] && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{m.changelog[0].slice(0, 120)}...</div>}
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <div className={'toggle' + (m.enabled ? ' on' : '')} onClick={() => toggle(m.moduleId, !m.enabled)} />
              {m.status !== 'active' && m.status !== 'disabled' && (
                <button className="btn primary" onClick={() => install(m)}>Install/Update</button>
              )}
              {m.status === 'active' || m.status === 'disabled' ? (
                <button className="btn ghost" onClick={() => remove(m.moduleId)}>Remove</button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
