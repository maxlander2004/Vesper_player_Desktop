import React, { useState } from 'react';
import { useStore } from '../store';

function fmtBytes(b: number) {
  if (!b) return '0 B';
  const k = 1024; const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(b) / Math.log(k));
  return (b / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
}
function fmtTime(s: number) {
  if (!isFinite(s) || s <= 0) return '--';
  const m = Math.floor(s / 60); const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

export default function Downloads() {
  const downloads = useStore((s) => s.downloads);
  const [tab, setTab] = useState<'active' | 'completed' | 'failed'>('active');
  const active = downloads.filter((d: any) => d.status === 'queued' || d.status === 'downloading' || d.status === 'paused');
  const completed = downloads.filter((d: any) => d.status === 'completed');
  const failed = downloads.filter((d: any) => d.status === 'failed' || d.status === 'cancelled');

  const list = tab === 'active' ? active : tab === 'completed' ? completed : failed;

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button className="btn" onClick={() => window.api.downloads.pauseAll()}>Pause All</button>
        <button className="btn" onClick={() => window.api.downloads.resumeAll()}>Resume All</button>
        <button className="btn ghost" onClick={() => window.api.downloads.clearCompleted()}>Clear Completed</button>
      </div>
      <div className="tabs">
        <button className={'tab' + (tab === 'active' ? ' active' : '')} onClick={() => setTab('active')}>Active ({active.length})</button>
        <button className={'tab' + (tab === 'completed' ? ' active' : '')} onClick={() => setTab('completed')}>Completed ({completed.length})</button>
        <button className={'tab' + (tab === 'failed' ? ' active' : '')} onClick={() => setTab('failed')}>Failed ({failed.length})</button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {list.map((d: any) => (
          <div key={d.id} className="list-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <div>
                <div style={{ fontWeight: 600 }}>{d.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{d.episodeInfo} • {d.quality} • {d.sourceModule}</div>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{d.status}</div>
            </div>
            <div className="progress-bar" style={{ marginBottom: 6 }}><div style={{ width: `${d.totalBytes ? (d.downloadedBytes / d.totalBytes) * 100 : 0}%` }} /></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
              <span>{fmtBytes(d.downloadedBytes)} / {fmtBytes(d.totalBytes)} • {d.speed?.toFixed(2)} MB/s • ETA {fmtTime(d.eta)}</span>
              <span>{d.totalBytes ? Math.round((d.downloadedBytes / d.totalBytes) * 100) : 0}%</span>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {d.status === 'downloading' && <button className="btn small" onClick={() => window.api.downloads.pause(d.id)}>Pause</button>}
              {d.status === 'paused' && <button className="btn small primary" onClick={() => window.api.downloads.resume(d.id)}>Resume</button>}
              {d.status === 'failed' && <button className="btn small" onClick={() => window.api.downloads.retry(d.id)}>Retry</button>}
              {d.status !== 'completed' && <button className="btn small ghost" onClick={() => window.api.downloads.cancel(d.id)}>Cancel</button>}
              {d.status === 'completed' && <>
                <button className="btn small primary" onClick={() => window.api.downloads.openFile(d.id)}>Open</button>
                <button className="btn small ghost" onClick={() => window.api.downloads.showInFolder(d.id)}>Show in Folder</button>
              </>}
              <button className="btn small ghost" onClick={() => window.api.downloads.remove(d.id)}>Remove</button>
            </div>
            {Array.isArray(d.subtitleLabels) && d.subtitleLabels.length > 0 && (
              <div style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 6 }}>Subtitles: {d.subtitleLabels.join(', ')}</div>
            )}
            {d.subtitleWarning && <div style={{ color: '#ffb86b', fontSize: 12, marginTop: 4 }}>{d.subtitleWarning}</div>}
            {d.error && <div style={{ color: 'var(--bad)', fontSize: 12, marginTop: 6 }}>{d.error}</div>}
          </div>
        ))}
        {list.length === 0 && <div className="empty"><div className="empty-icon">⬇</div><h3>Nothing here</h3><p>Downloads you start will show up here.</p></div>}
      </div>
    </div>
  );
}
