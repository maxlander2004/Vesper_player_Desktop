import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { discoveryHomeAll, searchAll } from '../lib/api';
import { useStore } from '../store';

export default function Home() {
  const navigate = useNavigate();
  const [sections, setSections] = useState<any[]>([]);
  const [hero, setHero] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const watchProgress = useStore((s) => s.watchProgress);
  const watchlist = useStore((s) => s.watchlist) || [];

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const secs = await discoveryHomeAll();
        setSections(secs);
        // pick first hero-style item
        const heroSec = secs.find((s) => s.style === 'hero');
        const item = heroSec?.items?.[0];
        if (item) setHero({ ...item, sourceModule: heroSec.sourceModule });
      } catch (e) { console.error(e); }
      setLoading(false);
    })();
  }, []);

  const seriesProgress = new Map<string, any>();
  Object.values(watchProgress).forEach((p: any) => {
    if (p.completed) return;
    const key = p.mediaId;
    const prev = seriesProgress.get(key);
    if (!prev || (p.updatedAt || 0) > (prev.updatedAt || 0)) seriesProgress.set(key, p);
  });
  const continueItems = Array.from(seriesProgress.values()).slice(0, 12);
  const heroType = (hero?.format || '').toUpperCase() === 'MOVIE' ? 'movie' : 'series';
  const openHero = () => { if (hero) navigate(`/detail/${heroType}/${encodeURIComponent(hero.href)}`); };
  const heroSaved = hero ? watchlist.includes(hero.href) : false;
  const toggleHeroWatchlist = () => {
    if (!hero) return;
    const cur = useStore.getState().watchlist || [];
    const next = cur.includes(hero.href) ? cur.filter((x: any) => x !== hero.href) : [...cur, hero.href];
    useStore.getState().setWatchlist(next);
    window.api.storage.setWatchlist(next);
  };

  return (
    <div>
      {loading && <div className="skeleton" style={{ height: 420, marginBottom: 32 }} />}
      {!loading && hero && (
        <div className="hero">
          {hero.image && <img className="bg" src={hero.image} alt={hero.title} />}
          <div className="overlay" />
          <div className="info">
            <h1>{hero.title}</h1>
            <div className="hero-meta">
              {[hero.year, hero.rating ? `★ ${Number(hero.rating).toFixed(1)}` : '', hero.format].filter(Boolean).join(' • ')}
            </div>
            <div className="hero-actions">
              <button className="hero-action" onClick={toggleHeroWatchlist}><span>{heroSaved ? '✓' : '＋'}</span>{heroSaved ? 'In My List' : 'My List'}</button>
              <button className="hero-play" onClick={openHero}>▶ Play</button>
              <button className="hero-action" onClick={openHero}><span>ⓘ</span>Info</button>
            </div>
          </div>
        </div>
      )}
      {continueItems.length > 0 && (
        <div className="row">
          <div className="row-header"><span className="row-title">Continue Watching</span></div>
          <div className="row-track">
            {continueItems.map((p: any) => (
              <div key={p.mediaId} className="card" style={{ minWidth: 200 }} onClick={() => navigate(`/detail/${p.mediaType === 'movie' ? 'movie' : 'series'}/${encodeURIComponent(p.mediaId)}`)}>
                <div style={{ padding: 12 }}>
                  <div className="title">{p.mediaId}</div>
                  <div className="sub">{Math.round(p.position)}s / {Math.round(p.duration)}s</div>
                  <div className="progress-bar" style={{ marginTop: 8 }}><div style={{ width: `${(p.position / (p.duration || 1)) * 100}%` }} /></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {sections.filter((sec) => sec.style !== 'hero').map((sec) => (
        <div key={sec.id + sec.sourceModule} className="row">
          <div className="row-header">
            <span className="row-title">{sec.title}</span>
          </div>
          <div className="row-track">
            {(sec.items || []).map((item: any) => (
              <div key={item.href || item.id} className="card" style={{ minWidth: 150 }} onClick={() => navigate(`/detail/${(item.format || '').toUpperCase() === 'MOVIE' ? 'movie' : 'series'}/${encodeURIComponent(item.href)}`)}>
                {item.image ? <img src={item.image} alt={item.title} loading="lazy" /> : <div className="poster-fallback">{item.title}</div>}
                <div className="meta">
                  <div className="title">{item.title}</div>
                  <div className="sub">{item.year || ''}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      {!loading && sections.length === 0 && (
        <div className="empty">
          <h3>No content yet</h3>
          <p>Install and enable a video module in Modules to see content.</p>
          <button className="btn primary" onClick={() => navigate('/modules')}>Open Modules</button>
        </div>
      )}
    </div>
  );
}
