import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { searchAll } from '../lib/api';
import { useStore } from '../store';

export default function Search() {
  const navigate = useNavigate();
  const activeSourceId = useStore((s) => s.activeSourceId);
  const [q, setQ] = useState('');
  const [type, setType] = useState<'all' | 'movie' | 'series'>('all');
  const [source, setSource] = useState<string>('all');
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const run = async () => {
    setLoading(true);
    setSearched(true);
    const r = await searchAll(q);
    let filtered = r;
    if (type === 'movie') filtered = filtered.filter((x: any) => (x.format || '').toUpperCase() === 'MOVIE');
    if (type === 'series') filtered = filtered.filter((x: any) => (x.format || '').toUpperCase() !== 'MOVIE');
    if (source !== 'all') filtered = filtered.filter((x: any) => x.sourceModule === source);
    setItems(filtered);
    setLoading(false);
  };

  useEffect(() => {
    if (searched) void run();
  }, [activeSourceId]);

  const sources = Array.from(new Set(items.map((i) => i.sourceModule)));

  const typeLabels: Record<string, string> = { all: 'All', movie: 'Movies', series: 'TV' };

  return (
    <div>
      <div className="search-row">
        <div className="search-bar">
          <span className="search-icon">🔍</span>
          <input placeholder="Search movies, series, anime" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run()} />
          {q && <button className="btn ghost small" onClick={() => setQ('')}>✕</button>}
        </div>
        <button className="btn primary" onClick={run}>Search</button>
      </div>
      <div className="search-filters">
        {(['all', 'movie', 'series'] as const).map((t) => (
          <button key={t} className={'tab' + (type === t ? ' active' : '')} onClick={() => setType(t)}>{typeLabels[t]}</button>
        ))}
        <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="all">All sources</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {loading && <div className="grid">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 260 }} />)}</div>}
      {!loading && searched && items.length > 0 && (
        <div className="grid">
          {items.map((it) => (
            <div
              key={`${it.sourceModule || ''}-${it.href || it.id || it.title}`}
              className="card"
              onClick={() => navigate(`/detail/${(it.format || '').toUpperCase() === 'MOVIE' ? 'movie' : 'series'}/${encodeURIComponent(it.href || it.id)}`)}
            >
              <div className="poster-wrap">
                {it.image || it.backdrop || it.poster
                  ? <img src={it.image || it.backdrop || it.poster} alt={it.title} loading="lazy" />
                  : <div className="poster-fallback">{it.title}</div>}
                {it.sourceModule && <span className="source-tag">{it.sourceModule}</span>}
              </div>
              <div className="meta">
                <div className="title">{it.title}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {!loading && searched && items.length === 0 && <div className="empty"><div className="empty-icon">🔍</div><h3>No results</h3><p>Try another keyword.</p></div>}
      {!searched && <div className="empty"><div className="empty-icon">🔍</div><h3>Search your catalogue</h3><p>Type a title and press Enter.</p></div>}
    </div>
  );
}
