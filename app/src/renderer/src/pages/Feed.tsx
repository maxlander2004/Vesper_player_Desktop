import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';

export default function Feed() {
  const { moduleId, feedId } = useParams();
  const decodedModule = decodeURIComponent(moduleId || '');
  const decodedFeed = decodeURIComponent(feedId || '');
  const navigate = useNavigate();
  const [items, setItems] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const load = async (p: number, append: boolean) => {
    if (p === 1) setLoading(true); else setLoadingMore(true);
    try {
      const r = await window.api.modules.call(decodedModule, 'discoveryFeed', decodedFeed, p);
      const arr = Array.isArray(r) ? r : (r?.items || []);
      setItems((prev) => (append ? [...prev, ...arr] : arr));
      setHasMore(r?.hasMore !== false && arr.length > 0);
    } catch (e) { console.error(e); }
    if (p === 1) setLoading(false); else setLoadingMore(false);
  };

  useEffect(() => { setPage(1); load(1, false); }, [decodedModule, decodedFeed]);

  return (
    <div className="catalog-page">
      <div className="page-body">
        <div className="section-heading"><h2>{decodedFeed}</h2></div>
        {loading ? (
          <div className="grid">{Array.from({ length: 12 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 250 }} />)}</div>
        ) : (
          <>
            <div className="grid">
              {items.map((it, i) => (
                <div key={it.href || it.id || i} className="card" onClick={() => navigate(`/detail/${(it?.format === 'MOVIE' || it?.type === 'movie') ? 'movie' : 'series'}/${encodeURIComponent(it.href || it.id)}`)}>
                  <div className="poster-wrap">
                    {it.image || it.backdrop || it.poster ? <img src={it.image || it.backdrop || it.poster} alt={it.title} loading="lazy" /> : <div className="poster-fallback">{it.title}</div>}
                  </div>
                  <div className="meta"><div className="title">{it.title}</div></div>
                </div>
              ))}
            </div>
            {hasMore && (
              <div style={{ textAlign: 'center', marginTop: 24 }}>
                <button className="btn" disabled={loadingMore} onClick={() => { const np = page + 1; setPage(np); load(np, true); }}>
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
