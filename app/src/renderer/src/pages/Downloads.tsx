import React, { useState } from 'react';
import { useStore } from '../store';

function fmtBytes(b: number) {
  if (!b) return '0 B';
  const k = 1024; const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(b) / Math.log(k)));
  return (b / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
}
function fmtTime(s: number) {
  if (!isFinite(s) || s <= 0) return '--';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  return `${m}:${sec.toString().padStart(2, '0')}`;
}
function statusLabel(status: string) {
  if (status === 'downloading') return 'Downloading';
  if (status === 'queued') return 'Waiting';
  if (status === 'paused') return 'Paused';
  if (status === 'completed') return 'Completed';
  if (status === 'failed') return 'Failed';
  if (status === 'cancelled') return 'Cancelled';
  return status;
}

export default function Downloads() {
  const downloads = useStore((s) => s.downloads);
  const [tab, setTab] = useState<'active' | 'completed' | 'failed'>('active');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const active = downloads.filter((d: any) => d.status === 'queued' || d.status === 'downloading' || d.status === 'paused');
  const completed = downloads.filter((d: any) => d.status === 'completed');
  const failed = downloads.filter((d: any) => d.status === 'failed' || d.status === 'cancelled');

  const toggleGroup = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const renderItem = (d: any) => {
    const total = d.totalBytes || 0;
    const segTotal = d.segmentsTotal || 0;
    const segDone = d.segmentsDone || 0;
    const rawPct = total > 0
      ? Math.round((d.downloadedBytes / total) * 100)
      : segTotal > 0
        ? Math.round((segDone / segTotal) * 100)
        : 0;
    const pct = d.status === 'completed' ? 100 : Math.min(99, Math.max(0, rawPct));
    const indeterminate = d.status === 'downloading' && pct === 0 && total === 0 && segTotal === 0;
    const sizeText = total > 0
      ? `about ${fmtBytes(total)} total • ${fmtBytes(d.downloadedBytes)} downloaded`
      : `${fmtBytes(d.downloadedBytes)} downloaded`;
    const showSpeed = d.status === 'downloading' || d.status === 'paused' || d.status === 'queued';
    const pctText = d.status === 'queued' ? 'waiting' : indeterminate ? 'working…' : d.status === 'completed' ? '100%' : `${pct}%`;
    return (
      <div key={d.id} className="list-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{d.title}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {[d.episodeInfo, d.quality, d.sourceModule].filter(Boolean).join(' • ')}
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{statusLabel(d.status)}</div>
        </div>
        <div className={'progress-bar' + (indeterminate ? ' indeterminate' : '')} style={{ marginBottom: 6 }}>
          <div style={{ width: indeterminate ? '100%' : `${pct}%` }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)', marginBottom: 8, gap: 10 }}>
          <span>
            {sizeText}
            {showSpeed ? ` • ${(d.speed || 0).toFixed(2)} MB/s • ETA ${fmtTime(d.eta)}` : ''}
          </span>
          <span style={{ whiteSpace: 'nowrap' }}>{pctText}</span>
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
    );
  };

  const completedGroups = completed.reduce((acc: Record<string, any[]>, d: any) => {
    const key = d.title || 'Untitled';
    if (!acc[key]) acc[key] = [];
    acc[key].push(d);
    return acc;
  }, {});

  const list = tab === 'active' ? active : tab === 'failed' ? failed : [];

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
        {tab === 'completed' && Object.entries(completedGroups).map(([title, group]) => {
          const g = group as any[];
          const img = g[0]?.image || g[0]?.poster;
          const open = expanded.has(title);
          return (
            <div key={title} className="list-card" style={{ padding: 0, overflow: 'hidden' }}>
              <div
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, cursor: 'pointer' }}
                onClick={() => toggleGroup(title)}
              >
                {img
                  ? <img src={img} alt={title} style={{ width: 48, height: 48, borderRadius: 8, objectFit: 'cover' }} />
                  : <div style={{ width: 48, height: 48, borderRadius: 8, background: 'var(--surface-2, #222)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{String(title).slice(0, 2).toUpperCase()}</div>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{g.length} completed file{g.length === 1 ? '' : 's'}</div>
                </div>
                <span style={{ fontSize: 18, color: 'var(--text-muted)' }}>{open ? '▾' : '▸'}</span>
              </div>
              {open && (
                <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {g.map((d) => renderItem(d))}
                </div>
              )}
            </div>
          );
        })}
        {tab !== 'completed' && list.map((d: any) => renderItem(d))}
        {((tab === 'completed' && completed.length === 0) || (tab !== 'completed' && list.length === 0)) && (
          <div className="empty"><div className="empty-icon">⬇</div><h3>Nothing here</h3><p>Downloads you start will show up here.</p></div>
        )}
      </div>
    </div>
  );
}
