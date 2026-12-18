import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store';
import { displayMediaTitle, episodeNumberFrom, initialsFor, mediaKindFrom } from '../lib/media';
import { extractDetails } from '../lib/api';
import { normalizeWatchlist, type WatchlistEntry } from '../lib/watchlist';

export default function Library() {
  const navigate = useNavigate();
  const watchlist = useStore((s) => s.watchlist) || [];
  const watchProgress = useStore((s) => s.watchProgress) || {};
  const [tab, setTab] = useState<'watchlist' | 'history'>('watchlist');
  const attemptedRef = useRef<Set<string>>(new Set());
  const entries = normalizeWatchlist(watchlist);

  useEffect(() => {
    let cancelled = false;
    const missing = entries.filter((e) => !e.title || !e.image);
    if (missing.length === 0) return;
    (async () => {
      let ids: string[] = [];
      try { ids = await window.api.modules.activeVideo(); } catch {}
      const selected = useStore.getState().activeSourceId;
      const ordered = selected && ids.includes(selected) ? [selected, ...ids.filter((i) => i !== selected)] : ids;
      const updates = new Map<string, WatchlistEntry>();
      for (const entry of missing) {
        if (attemptedRef.current.has(entry.id)) continue;
        attemptedRef.current.add(entry.id);
        const modules = entry.sourceModule ? [entry.sourceModule, ...ordered.filter((m) => m !== entry.sourceModule)] : ordered;
        for (const m of modules) {
          try {
            const d = await extractDetails(m, entry.id);
            if (cancelled) return;
            if (d && (d.title || d.name)) {
              updates.set(entry.id, {
                ...entry,
                title: d.title || d.name || entry.title,
                image: d.backdrop || d.image || d.poster || entry.image,
                type: mediaKindFrom(d) || entry.type || 'series',
                sourceModule: entry.sourceModule || m,
              });
              break;
            }
          } catch {}
        }
      }
      if (cancelled || updates.size === 0) return;
      const current = normalizeWatchlist(useStore.getState().watchlist || []);
      const next = current.map((e) => updates.get(e.id) || e);
      useStore.getState().setWatchlist(next);
      window.api.storage.setWatchlist(next);
    })();
    return () => { cancelled = true; };
  }, [watchlist]);

  const progressEntries = Object.values(watchProgress || {})
    .filter((p: any) => p && (p.position > 0 || p.completed))
    .sort((a: any, b: any) => (b.updatedAt || 0) - (a.updatedAt || 0));

  return (
    <div>
      <div className="tabs">
        <button className={'tab' + (tab === 'watchlist' ? ' active' : '')} onClick={() => setTab('watchlist')}>Watchlist ({entries.length})</button>
        <button className={'tab' + (tab === 'history' ? ' active' : '')} onClick={() => setTab('history')}>History ({progressEntries.length})</button>
      </div>
      {tab === 'watchlist' && (
        <div>
          {entries.length === 0 && <div className="empty"><div className="empty-icon">🔖</div><h3>Empty watchlist</h3><p>Add titles from detail pages.</p></div>}
          <div className="grid">
            {entries.map((entry) => {
              const title = displayMediaTitle(entry.id, entry.title);
              const kind = entry.type || 'series';
              return (
                <div key={entry.id} className="card" onClick={() => navigate(`/detail/${kind}/${encodeURIComponent(entry.id)}`)}>
                  <div className="poster-wrap">
                    {entry.image
                      ? <img src={entry.image} alt={title} loading="lazy" />
                      : <div className="poster-fallback">{initialsFor(title)}</div>}
                    {entry.sourceModule && <span className="source-tag">{entry.sourceModule}</span>}
                  </div>
                  <div className="meta"><div className="title">{title}</div></div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {tab === 'history' && (
        <div>
          {progressEntries.length === 0 && <div className="empty"><div className="empty-icon">🕘</div><h3>No history</h3><p>Start watching to see your history here.</p></div>}
          <div className="grid">
            {progressEntries.map((p: any) => {
              const epNum = episodeNumberFrom(p);
              const title = displayMediaTitle(p.mediaId, p.title);
              const caption = p.mediaType !== 'movie' && epNum != null ? `${title} - Episode ${epNum}` : title;
              const pct = p.duration > 0 ? Math.max(0, Math.min(100, (p.position / p.duration) * 100)) : 0;
              const kind = p.mediaType === 'movie' ? 'movie' : 'series';
              return (
                <div key={p.mediaId + (p.episodeId || '')} className="card" onClick={() => navigate(`/detail/${kind}/${encodeURIComponent(p.mediaId)}`)}>
                  <div className="poster-wrap" style={{ position: 'relative' }}>
                    {p.image
                      ? <img src={p.image} alt={title} loading="lazy" />
                      : <div className="poster-fallback">{initialsFor(title)}</div>}
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, background: 'rgba(255,255,255,0.25)' }}>
                      <div style={{ height: '100%', width: `${pct}%`, background: 'var(--accent)' }} />
                    </div>
                  </div>
                  <div className="meta">
                    <div className="title">{caption}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{Math.round(pct)}% watched</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
