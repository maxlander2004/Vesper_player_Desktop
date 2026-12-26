import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { discoveryHomeAll } from '../lib/api';
import { displayMediaTitle, episodeNumberFrom, initialsFor, mediaKindFrom } from '../lib/media';
import { useStore } from '../store';
import { resolvePlayable } from '../lib/catalog';
import { isInWatchlist, toggleWatchlistList } from '../lib/watchlist';
import HeroCarousel from '../components/HeroCarousel';
import ModuleSwitcher from '../components/ModuleSwitcher';
import { getFeaturedItems, isTop10Section, orderSectionsForHome } from '../lib/home';

const GENRES = ['Action', 'Adventure', 'Sci-Fi', 'Horror', 'Fantasy', 'Comedy', 'Romance', 'Mystery', 'Drama', 'Supernatural', 'Psychological', 'Slice of Life', 'Sports', 'Mecha', 'Thriller'];

export default function Home() {
  const navigate = useNavigate();
  const watchlist = useStore((s) => s.watchlist) || [];
  const [sections, setSections] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const activeSourceId = useStore((s) => s.activeSourceId);
  const watchProgress = useStore((s) => s.watchProgress);
  const [toast, setToast] = useState('');
  const [resolving, setResolving] = useState<Set<string>>(new Set());
  const [unavailable, setUnavailable] = useState<Set<string>>(new Set());

  // genre rows lazy loading
  const [genreRows, setGenreRows] = useState<{ genre: string; items: any[] }[]>([]);
  const [genreLoading, setGenreLoading] = useState(false);
  const [loadedGenres, setLoadedGenres] = useState(0);
  const [genreDone, setGenreDone] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const loadGenreBatch = async (start: number) => {
    const batch = GENRES.slice(start, start + 4);
    if (batch.length === 0) { setGenreDone(true); return; }
    setGenreLoading(true);
    try {
      const res = await window.api.catalog.genreRows(batch);
      if (Array.isArray(res)) setGenreRows((prev) => [...prev, ...res]);
    } catch (e) { console.error(e); }
    setGenreLoading(false);
    setLoadedGenres(start + batch.length);
    if (start + batch.length >= GENRES.length) setGenreDone(true);
  };

  useEffect(() => { loadGenreBatch(0); }, []);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && !genreLoading && !genreDone) {
        loadGenreBatch(loadedGenres);
      }
    }, { rootMargin: '300px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [genreLoading, genreDone, loadedGenres]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const secs = await discoveryHomeAll();
        const normalized = (secs || []).map((sec: any) => ({
          ...sec,
          items: (sec.items || []).map((item: any) => ({ ...item, sourceModule: item.sourceModule || sec.sourceModule })),
        }));
        const canon = (t: any) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/shows?|movies?|series|films?/g, '');
        const seen = new Set<string>();
        const deduped: any[] = [];
        for (const sec of normalized) {
          const key = canon(sec.title);
          if (!key) { deduped.push(sec); continue; }
          if (seen.has(key)) continue;
          seen.add(key);
          deduped.push(sec);
        }
        const hasTop10 = deduped.some((s) => s.style === 'top10');
        if (!hasTop10) {
          try {
            const items = await window.api.catalog.top('TRENDING_DESC', 1);
            if (Array.isArray(items) && items.length > 0) {
              deduped.unshift({ id: 'catalog-top10', title: 'Top 10 Today', style: 'top10', items, sourceModule: undefined });
            }
          } catch {}
        }
        if (!cancelled) setSections(deduped);
      } catch (e) {
        console.error(e);
        if (!cancelled) setSections([]);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [activeSourceId]);

  const handleCardClick = async (item: any) => {
    const key = String(item?.anilistId || item?.malId || item?.href || item?.id || item?.title);
    if (item?.href && item?.sourceModule) {
      navigate(`/detail/${mediaKindFrom(item) || 'series'}/${encodeURIComponent(item.href)}`);
      return;
    }
    if (unavailable.has(key)) return;
    if (resolving.has(key)) return;
    setResolving((prev) => new Set(prev).add(key));
    const r = await resolvePlayable(item);
    setResolving((prev) => { const n = new Set(prev); n.delete(key); return n; });
    if (r) {
      navigate(`/detail/${mediaKindFrom(item) === 'movie' ? 'movie' : 'series'}/${encodeURIComponent(r.href)}`);
    } else {
      setUnavailable((prev) => new Set(prev).add(key));
      showToast('Not available in your plugins');
    }
  };

  const featuredItems = getFeaturedItems(sections, 5);

  const mediaByHref = new Map<string, any>();
  sections.forEach((sec) => {
    (sec.items || []).forEach((it: any) => {
      const key = it.href || it.id;
      if (key && !mediaByHref.has(key)) mediaByHref.set(key, it);
    });
  });

  const latestByMedia = new Map<string, any>();
  Object.values(watchProgress || {}).forEach((p: any) => {
    if (!p || p.completed || !(Number(p.position) > 0)) return;
    const key = p.mediaId || 'unknown';
    const prev = latestByMedia.get(key);
    if (!prev || (p.updatedAt || 0) > (prev.updatedAt || 0)) latestByMedia.set(key, p);
  });
  const continueItems = Array.from(latestByMedia.values()).sort((a: any, b: any) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 12);

  const cardKey = (item: any, i: number) => String(item?.anilistId || item?.malId || item?.href || item?.id || item?.title || i);

  const toggleSavedCard = (item: any) => {
    const id = String(item?.href || item?.id || '');
    if (!id) return;
    const cur = useStore.getState().watchlist || [];
    const next = toggleWatchlistList(cur, {
      id,
      title: item?.title,
      image: item?.image || item?.backdrop || item?.poster,
      type: mediaKindFrom(item) || (item?.type === 'movie' ? 'movie' : 'series'),
      sourceModule: item?.sourceModule,
    });
    useStore.getState().setWatchlist(next);
    window.api.storage.setWatchlist(next);
  };

  const renderCard = (item: any, i: number, top10 = false) => {
    const key = cardKey(item, i);
    const mediaId = String(item?.href || item?.id || '');
    const isCat = !(item?.href && item?.sourceModule);
    const greyed = unavailable.has(key);
    const loadingCard = resolving.has(key);
    const saved = isInWatchlist(watchlist, mediaId);
    return (
      <div
        key={key}
        className={'card' + (greyed ? ' unavailable' : '')}
        style={greyed ? { opacity: 0.45, filter: 'grayscale(1)' } : undefined}
        onClick={() => handleCardClick(item)}
      >
        <div className="poster-wrap">
          {item.image || item.backdrop || item.poster
            ? <img src={item.image || item.backdrop || item.poster} alt={item.title} loading="lazy" />
            : <div className="poster-fallback">{item.title}</div>}
          {top10 && <span className="top10-number">{i + 1}</span>}
          {item.sourceModule && <span className="source-tag">{item.sourceModule}</span>}
          {loadingCard && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)', color: '#fff', fontSize: 12, fontWeight: 600 }}>Finding it in your plugins…</div>}
          <button
            className={'poster-heart' + (saved ? ' saved' : '')}
            onClick={(e) => { e.stopPropagation(); toggleSavedCard(item); }}
            aria-pressed={saved}
            aria-label={saved ? 'Remove from saved' : 'Save'}
          >{saved ? '♥' : '♡'}</button>
          <div className="poster-title-overlay">{item.title}</div>
        </div>
      </div>
    );
  };

  const displaySections = orderSectionsForHome(sections);

  const scrollToTop = () => {
    const scroller = document.querySelector('.content');
    if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="home-page">
      {loading && (
        <>
          <div className="hero-skeleton skeleton" />
          <div className="home-body" style={{ paddingTop: 24 }}>
            <div className="skeleton" style={{ height: 22, width: 200, marginBottom: 16 }} />
            <div className="cw-track">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="skeleton" style={{ flex: '0 0 252px', aspectRatio: '16 / 9' }} />
              ))}
            </div>
          </div>
        </>
      )}

      {!loading && featuredItems.length > 0 && <HeroCarousel items={featuredItems} mediaType="auto" />}

      {!loading && featuredItems.length === 0 && (
        <div className={'home-toolbar sticky no-hero'}>
          <ModuleSwitcher collapsible />
        </div>
      )}

      {!loading && (
        <div className="home-body">
          {continueItems.length > 0 && (
            <div className="row">
              <div className="row-header">
                <span className="row-title">Continue Watching</span>
              </div>
              <div className="cw-track">
                {continueItems.map((p: any) => {
                  const media = mediaByHref.get(p.mediaId) || {};
                  const title = displayMediaTitle(p.mediaId, p.title || media.title);
                  const epNum = episodeNumberFrom(p);
                  const isSeries = p.mediaType !== 'movie';
                  const caption = isSeries && epNum != null ? `${title} - Episode ${epNum}` : title;
                  const art = p.image || media.image || media.backdrop || media.poster || '';
                  const pct = p.duration > 0 ? Math.max(0, Math.min(100, (p.position / p.duration) * 100)) : 0;
                  const kind = isSeries ? 'series' : 'movie';
                  return (
                    <div key={`${p.mediaId}::${p.episodeId || ''}`} className="cw-card" onClick={() => navigate(`/detail/${kind}/${encodeURIComponent(p.mediaId)}`)}>
                      <div className="cw-thumb">
                        {art ? <img src={art} alt={title} loading="lazy" /> : <div className="cw-fallback">{initialsFor(title)}</div>}
                        <div className="cw-shade" />
                        <div className="cw-play" aria-hidden="true">▶</div>
                        <div className="cw-progress"><div style={{ width: `${pct}%` }} /></div>
                      </div>
                      <div className="cw-caption" title={caption}>{caption}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* sticky genre chips */}
          <div style={{ position: 'sticky', top: 8, zIndex: 30, display: 'flex', gap: 8, flexWrap: 'wrap', padding: '8px 0', background: 'var(--bg)', marginBottom: 12 }}>
            {GENRES.map((g) => (
              <button key={g} className="genre-chip" onClick={() => {
                const el = document.getElementById(`genre-row-${g}`);
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                else navigate(`/genre/${encodeURIComponent(g)}`);
              }}>{g}</button>
            ))}
          </div>

          {displaySections.filter((sec) => sec.style !== 'hero' && (sec.items || []).length > 0).map((sec) => {
            const top10 = isTop10Section(sec);
            const limit = top10 ? 10 : (sec.items || []).length;
            const items = (sec.items || []).slice(0, limit);
            const openAll = () => {
              if (sec.viewAll?.mode === 'feed') navigate(`/feed/${sec.sourceModule}/${sec.viewAll.feedId}`);
            };
            return (
              <div key={sec.id + sec.sourceModule} className="row">
                <div className="row-header">
                  <span className={'row-title' + (top10 ? ' row-title-top10' : '')}>
                    {top10 && <span className="row-title-bar" aria-hidden="true" />}
                    {sec.title}
                  </span>
                  {(sec.viewAll?.mode === 'feed') && (
                    <button className="row-chevron" onClick={openAll} aria-label="Open full list">›</button>
                  )}
                </div>
                <div className={'row-track' + (top10 ? ' top10-track' : '')}>
                  {items.map((item: any, i: number) => renderCard(item, i, top10))}
                </div>
              </div>
            );
          })}

          {/* genre rows */}
          <div style={{ marginTop: 8 }}>
            {genreRows.map((gr) => (
              <div key={gr.genre} id={`genre-row-${gr.genre}`} className="row">
                <div className="row-header">
                  <span className="row-title">{gr.genre}</span>
                  <button className="row-chevron" onClick={() => navigate(`/genre/${encodeURIComponent(gr.genre)}`)} aria-label="Open full list">›</button>
                </div>
                <div className="row-track">
                  {(gr.items || []).map((item: any, i: number) => renderCard(item, i))}
                </div>
              </div>
            ))}
            {!genreDone && (
              <div ref={sentinelRef} style={{ height: 40 }} />
            )}
            {genreLoading && (
              <div className="row">
                <div className="skeleton" style={{ height: 22, width: 160, marginBottom: 16 }} />
                <div className="row-track">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="skeleton" style={{ flex: '0 0 156px', aspectRatio: '2 / 3' }} />
                  ))}
                </div>
              </div>
            )}
          </div>

          {sections.length === 0 && genreRows.length === 0 && !genreLoading && (
            <div className="empty">
              <div className="empty-icon">🎬</div>
              <h3>No content yet</h3>
              <p>Install and enable a video module in Modules to see content.</p>
              <button className="btn primary" onClick={() => navigate('/modules')}>Open Modules</button>
            </div>
          )}
        </div>
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: 'var(--surface-2)', border: '1px solid var(--border)', padding: '10px 16px', borderRadius: 12, zIndex: 100, color: '#fff' }}>{toast}</div>
      )}

      <button className="back-to-top" onClick={scrollToTop} aria-label="Back to top">↑ Top</button>
    </div>
  );
}
