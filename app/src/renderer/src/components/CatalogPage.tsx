import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { searchAll } from '../lib/api';
import { mediaKindFrom } from '../lib/media';
import { useStore } from '../store';
import HeroCarousel from './HeroCarousel';
import ModuleSwitcher from './ModuleSwitcher';

export default function CatalogPage({ kind }: { kind: 'movie' | 'series' }) {
  const navigate = useNavigate();
  const activeSourceId = useStore((s) => s.activeSourceId);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const r = await searchAll('');
        const filtered = kind === 'movie'
          ? r.filter((x: any) => mediaKindFrom(x) === 'movie')
          : r.filter((x: any) => mediaKindFrom(x) !== 'movie');
        if (!cancelled) setItems(filtered);
      } catch (e) {
        console.error(e);
        if (!cancelled) setItems([]);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [kind, activeSourceId]);

  const withArt = items.filter((it) => it.image || it.backdrop || it.poster);
  const heroItems = (withArt.length > 0 ? withArt : items).slice(0, 6).map((it) => ({
    ...it,
    image: it.image || it.backdrop || it.poster,
  }));
  const title = kind === 'movie' ? 'Movies' : 'Series';
  const emptyText = kind === 'movie'
    ? 'Try another source or install a module in Modules.'
    : 'Try another source or install a module in Modules.';

  return (
    <div className="catalog-page">
      {loading && <div className="hero-skeleton skeleton" />}
      {!loading && heroItems.length > 0 && <HeroCarousel items={heroItems} mediaType={kind} />}
      {!loading && (
        <div className={'home-toolbar' + (heroItems.length === 0 ? ' no-hero' : '')}>
          <ModuleSwitcher />
        </div>
      )}

      <div className="page-body">
        {loading ? (
          <div className="grid">
            {Array.from({ length: 12 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 250 }} />)}
          </div>
        ) : (
          <>
            <div className="section-heading">
              <h2>{title}</h2>
              <span>{items.length} {items.length === 1 ? 'title' : 'titles'}</span>
            </div>
            {items.length > 0 ? (
              <div className="grid">
                {items.map((it) => (
                  <div
                    key={it.href || it.id || it.title}
                    className="card"
                    onClick={() => navigate(`/detail/${mediaKindFrom(it) || kind}/${encodeURIComponent(it.href || it.id)}`)}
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
            ) : (
              <div className="empty">
                <div className="empty-icon">🎬</div>
                <h3>No {kind === 'movie' ? 'movies' : 'series'} found</h3>
                <p>{emptyText}</p>
                <button className="btn primary" onClick={() => navigate('/modules')}>Open Modules</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
