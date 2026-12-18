import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { resolvePlayable } from '../lib/catalog';
import { mediaKindFrom } from '../lib/media';

const SORTS = [
  { label: 'Popular', value: 'POPULARITY_DESC' },
  { label: 'Trending', value: 'TRENDING_DESC' },
  { label: 'Top rated', value: 'SCORE_DESC' },
];

export default function Genre() {
  const { name } = useParams();
  const decoded = decodeURIComponent(name || '');
  const navigate = useNavigate();
  const [items, setItems] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('POPULARITY_DESC');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [toast, setToast] = useState('');
  const [resolving, setResolving] = useState<Set<string>>(new Set());
  const [unavailable, setUnavailable] = useState<Set<string>>(new Set());

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const load = async (p: number, s: string, append: boolean) => {
    if (p === 1) setLoading(true); else setLoadingMore(true);
    try {
      const res = await window.api.catalog.genrePage(decoded, p, s);
      const arr = Array.isArray(res) ? res : [];
      setItems((prev) => (append ? [...prev, ...arr] : arr));
      setHasMore(arr.length >= 20);
    } catch (e) { console.error(e); }
    if (p === 1) setLoading(false); else setLoadingMore(false);
  };

  useEffect(() => { setPage(1); load(1, sort, false); }, [decoded, sort]);

  const handleCardClick = async (item: any, key: string) => {
    if (unavailable.has(key)) return;
    if (resolving.has(key)) return;
    if (item?.href && item?.sourceModule) {
      navigate(`/detail/${mediaKindFrom(item) === 'movie' ? 'movie' : 'series'}/${encodeURIComponent(item.href)}`);
      return;
    }
    setResolving((prev) => new Set(prev).add(key));
    const r = await resolvePlayable(item);
    setResolving((prev) => { const n = new Set(prev); n.delete(key); return n; });
    if (r) navigate(`/detail/${mediaKindFrom(item) === 'movie' ? 'movie' : 'series'}/${encodeURIComponent(r.href)}`);
    else { setUnavailable((prev) => new Set(prev).add(key)); showToast('Not available in your plugins'); }
  };

  return (
    <div className="catalog-page">
      <div className="page-body">
        <div className="section-heading">
          <h2>{decoded}</h2>
          <select className="input" value={sort} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        {loading ? (
          <div className="grid">
            {Array.from({ length: 12 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 250 }} />)}
          </div>
        ) : (
          <>
            <div className="grid">
              {items.map((it, i) => {
                const key = String(it?.anilistId || it?.malId || it?.title || i);
                const greyed = unavailable.has(key);
                const loadingCard = resolving.has(key);
                return (
                  <div key={key} className="card" style={greyed ? { opacity: 0.45, filter: 'grayscale(1)' } : undefined} onClick={() => handleCardClick(it, key)}>
                    <div className="poster-wrap">
                      {it.image ? <img src={it.image} alt={it.title} loading="lazy" /> : <div className="poster-fallback">{it.title}</div>}
                      {loadingCard && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)', color: '#fff', fontSize: 12 }}>Finding it in your plugins…</div>}
                    </div>
                    <div className="meta"><div className="title">{it.title}</div></div>
                  </div>
                );
              })}
            </div>
            {hasMore && (
              <div style={{ textAlign: 'center', marginTop: 24 }}>
                <button className="btn" disabled={loadingMore} onClick={() => { const np = page + 1; setPage(np); load(np, sort, true); }}>
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {toast && <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: 'var(--surface-2)', border: '1px solid var(--border)', padding: '10px 16px', borderRadius: 12, zIndex: 100, color: '#fff' }}>{toast}</div>}
    </div>
  );
}
