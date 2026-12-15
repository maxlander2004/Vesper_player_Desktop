import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store';

export default function Library() {
  const navigate = useNavigate();
  const watchlist = useStore((s) => s.watchlist);
  const watchProgress = useStore((s) => s.watchProgress);
  const [tab, setTab] = useState<'watchlist' | 'history'>('watchlist');

  return (
    <div>
      <div className="tabs">
        <button className={'tab' + (tab === 'watchlist' ? ' active' : '')} onClick={() => setTab('watchlist')}>Watchlist</button>
        <button className={'tab' + (tab === 'history' ? ' active' : '')} onClick={() => setTab('history')}>History</button>
      </div>
      {tab === 'watchlist' && (
        <div>
          {watchlist.length === 0 && <div className="empty"><div className="empty-icon">🔖</div><h3>Empty watchlist</h3><p>Add titles from detail pages.</p></div>}
          <div className="grid">
            {watchlist.map((id: any) => (
              <div key={id} className="card" onClick={() => navigate(`/detail/series/${encodeURIComponent(id)}`)}>
                <div className="meta"><div className="title">{id}</div></div>
              </div>
            ))}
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
                  {Object.values(watchProgress).map((p: any) => (
                    <tr key={p.mediaId + (p.episodeId || '')}>
                      <td>{p.mediaId}{p.episodeId ? ` • ${p.episodeId}` : ''}</td>
                      <td>{Math.round((p.position / (p.duration || 1)) * 100)}%</td>
                      <td>{new Date(p.updatedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
