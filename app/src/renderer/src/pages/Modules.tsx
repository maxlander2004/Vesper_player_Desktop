import React, { useEffect, useState } from 'react';

export function ModuleManagerPanel() {
  const [repos, setRepos] = useState<string[]>([]);
  const [repoUrl, setRepoUrl] = useState('https://github.com/kas021/Synthetiq-Modules.git');
  const [modules, setModules] = useState<any[]>([]);
  const [repoInfo, setRepoInfo] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [workingId, setWorkingId] = useState('');
  const [newRepo, setNewRepo] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const s = await window.api.storage.getSettings();
      const list = s.repositories || [];
      const def = s.defaultRepository || repoUrl;
      setRepos(list.length > 0 ? list : [def]);
      setRepoUrl(def);
      await refresh(def);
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
      setError('Failed to fetch repository: ' + msg);
    }
    setLoading(false);
  };

  const install = async (m: any) => {
    setWorkingId(m.moduleId);
    try {
      await window.api.modules.install(repoUrl, m.moduleId);
      const r = await window.api.modules.fetchRepo(repoUrl);
      setModules(r.modules || []);
      setError('');
    } catch (e: any) {
      setError('Install failed: ' + (e?.message || e));
    }
    setWorkingId('');
  };

  const remove = async (moduleId: string) => {
    setWorkingId(moduleId);
    try {
      await window.api.modules.remove(moduleId);
      const r = await window.api.modules.fetchRepo(repoUrl);
      setModules(r.modules || []);
      setError('');
    } catch (e: any) {
      setError('Remove failed: ' + (e?.message || e));
    }
    setWorkingId('');
  };

  const toggle = async (moduleId: string, enabled: boolean) => {
    try {
      await window.api.modules.toggle(moduleId, enabled);
      const r = await window.api.modules.fetchRepo(repoUrl);
      setModules(r.modules || []);
    } catch (e: any) {
      setError('Could not change module state: ' + (e?.message || e));
    }
  };

  const addRepo = async () => {
    const url = newRepo.trim();
    if (!url) return;
    const s = await window.api.storage.getSettings();
    const list = Array.from(new Set([...(s.repositories || []), url]));
    const next = { ...s, repositories: list };
    await window.api.storage.setSettings(next);
    setRepos(list);
    setNewRepo('');
    setRepoUrl(url);
    await refresh(url);
  };

  const statusClass = (st: string) => {
    if (st === 'active') return 'status-active';
    if (st === 'update-available') return 'status-update';
    if (st === 'checksum-mismatch' || st === 'incompatible') return 'status-mismatch';
    return 'status-disabled';
  };

  return (
    <div className="module-manager">
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <select className="input" style={{ flex: 1, minWidth: 220 }} value={repoUrl} onChange={(e) => { setRepoUrl(e.target.value); void refresh(e.target.value); }}>
          {repos.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button className="btn" disabled={loading} onClick={() => refresh(repoUrl)}>{loading ? 'Loading…' : 'Refresh'}</button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <input className="input" placeholder="Add custom repository URL" value={newRepo} onChange={(e) => setNewRepo(e.target.value)} />
        <button className="btn" onClick={addRepo}>Add</button>
      </div>
      {repoInfo && (
        <div style={{ marginBottom: 10, color: 'var(--text-muted)', fontSize: 12.5 }}>
          {repoInfo.name} • bundle v{repoInfo.bundleVersion} • min app {repoInfo.minAppVersion}
        </div>
      )}
      {error && <div style={{ color: 'var(--bad)', marginBottom: 12, fontSize: 13 }}>{error}</div>}
      {loading && modules.length === 0 && <div className="skeleton" style={{ height: 140 }} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {modules.map((m) => (
          <div key={m.moduleId} className="list-card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {m.presentation?.iconUrl && <img src={m.presentation.iconUrl} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover' }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>
                {m.name} <span className={'status-badge ' + statusClass(m.status)}>{m.status}</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>v{m.version} • {m.contentType} • {m.presentation?.category} • {m.presentation?.language}</div>
              {m.changelog && m.changelog[0] && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{String(m.changelog[0]).slice(0, 120)}...</div>}
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <div className={'toggle' + (m.enabled ? ' on' : '')} title={m.enabled ? 'Enabled' : 'Disabled'} onClick={() => toggle(m.moduleId, !m.enabled)} />
              {m.status !== 'active' && m.status !== 'disabled' && (
                <button className="btn primary small" disabled={workingId === m.moduleId} onClick={() => install(m)}>
                  {workingId === m.moduleId ? 'Installing…' : m.status === 'update-available' ? 'Update' : 'Install'}
                </button>
              )}
              {(m.status === 'active' || m.status === 'disabled') && (
                <button className="btn ghost small" disabled={workingId === m.moduleId} onClick={() => remove(m.moduleId)}>
                  {workingId === m.moduleId ? 'Removing…' : 'Remove'}
                </button>
              )}
            </div>
          </div>
        ))}
        {!loading && modules.length === 0 && !error && (
          <div className="empty" style={{ padding: 28 }}>
            <p style={{ margin: 0 }}>No modules found in this repository.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Modules() {
  return <ModuleManagerPanel />;
}
