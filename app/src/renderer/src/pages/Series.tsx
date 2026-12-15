import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { searchAll } from '../lib/api';

export default function Series() {
  const navigate = useNavigate();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');

  const load = async (query: string) => {
    setLoading(true);
    const r = await searchAll(query);
    setItems(r.filter((x: any) => (x.format || '').toUpperCase() !== 'MOVIE'));
    setLoading(false);
  };

  useEffect(() => { load(''); }, []);

  return (
    <div>
      <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
        <div className="search-bar">
          <span className="search-icon">🔍</span>
          <input placeholder="Search series..." value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load(q)} />
        </div>
        <button className="btn primary" onClick={() => load(q)}>Search</button>
      </div>
      {loading && <div className="grid">{Array.from({ length: 12 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 260 }} />)}</div>}
      {!loading && (
        <div className="grid">
          {items.map((it) => (
            <div key={it.href} className="card" onClick={() => navigate(`/detail/series/${encodeURIComponent(it.href)}`)}>
              {it.image ? <img src={it.image} alt={it.title} loading="lazy" /> : <div className="poster-fallback">{it.title}</div>}
              <div className="meta">
                <div className="title">{it.title}</div>
                <div className="sub">{it.year} • {it.sourceModule}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {!loading && items.length === 0 && <div className="empty"><h3>No series found</h3><p>Try a different search or install more modules.</p></div>}
    </div>
  );
}
