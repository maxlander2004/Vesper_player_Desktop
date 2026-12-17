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

  // Old watchlists saved only the id. Load the title and poster for them once.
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

  return (
    <div>
      <div className="tabs">
        <button className={'tab' + (tab === 'watchlist' ? ' active' : '')} onClick={() => setTab('watchlist')}>Watchlist</button>
        <button className={'tab' + (tab === 'history' ? ' active' : '')} onClick={() => setTab('history')}>History</button>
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
          {Object.keys(watchProgress).length === 0 && <div className="empty"><div className="empty-icon">🕘</div><h3>No history</h3><p>Start watching to see your history here.</p></div>}
          {Object.keys(watchProgress).length > 0 && (
            <div className="list-card" style={{ padding: 6 }}>
              <table className="table">
                <thead><tr><th>Title</th><th>Progress</th><th>Updated</th></tr></thead>
                <tbody>
                  {Object.values(watchProgress).map((p: any) => {
                    const epNum = episodeNumberFrom(p);
                    const title = displayMediaTitle(p.mediaId, p.title);
                    return (
                      <tr key={p.mediaId + (p.episodeId || '')}>
                        <td>{title}{p.mediaType !== 'movie' && epNum != null ? ` - Episode ${epNum}` : ''}</td>
                        <td>{Math.round((p.position / (p.duration || 1)) * 100)}%</td>
                        <td>{new Date(p.updatedAt).toLocaleString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
