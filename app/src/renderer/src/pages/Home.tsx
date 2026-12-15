import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { discoveryHomeAll } from '../lib/api';
import { displayMediaTitle, episodeNumberFrom, initialsFor } from '../lib/media';
import { useStore } from '../store';
import HeroCarousel from '../components/HeroCarousel';
import ModuleSwitcher from '../components/ModuleSwitcher';

export default function Home() {
  const navigate = useNavigate();
  const [sections, setSections] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const activeSourceId = useStore((s) => s.activeSourceId);
  const watchProgress = useStore((s) => s.watchProgress);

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
        if (!cancelled) setSections(normalized);
      } catch (e) {
        console.error(e);
        if (!cancelled) setSections([]);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [activeSourceId]);

  const heroItems: any[] = [];
  sections.filter((sec) => sec.style === 'hero').forEach((sec) => {
    (sec.items || []).forEach((it: any) => heroItems.push({
      ...it,
      sourceModule: sec.sourceModule,
      image: it.image || it.backdrop || it.poster,
    }));
  });
  if (heroItems.length === 0) {
    for (const sec of sections) {
      for (const it of (sec.items || []).slice(0, 3)) {
        heroItems.push({
          ...it,
          sourceModule: sec.sourceModule,
          image: it.image || it.backdrop || it.poster,
        });
        if (heroItems.length >= 6) break;
      }
      if (heroItems.length >= 6) break;
    }
  }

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
  const continueItems = Array.from(latestByMedia.values())
    .sort((a: any, b: any) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 12);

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

      {!loading && heroItems.length > 0 && <HeroCarousel items={heroItems} mediaType="auto" />}

      <div className={'home-toolbar sticky' + (!loading && heroItems.length === 0 ? ' no-hero' : '')}>
        <ModuleSwitcher collapsible />
      </div>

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
                    <div
                      key={`${p.mediaId}::${p.episodeId || ''}`}
                      className="cw-card"
                      onClick={() => navigate(`/detail/${kind}/${encodeURIComponent(p.mediaId)}`)}
                    >
                      <div className="cw-thumb">
                        {art
                          ? <img src={art} alt={title} loading="lazy" />
                          : <div className="cw-fallback">{initialsFor(title)}</div>}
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

          {sections.filter((sec) => sec.style !== 'hero' && (sec.items || []).length > 0).map((sec) => (
            <div key={sec.id + sec.sourceModule} className="row">
              <div className="row-header">
                <span className="row-title">{sec.title}</span>
              </div>
              <div className="row-track">
                {(sec.items || []).map((item: any, i: number) => (
                  <div
                    key={`${item.href || item.id || item.title}-${i}`}
                    className="card"
                    onClick={() => navigate(`/detail/${(item.format || '').toUpperCase() === 'MOVIE' ? 'movie' : 'series'}/${encodeURIComponent(item.href || item.id)}`)}
                  >
                    <div className="poster-wrap">
                      {item.image || item.backdrop || item.poster
                        ? <img src={item.image || item.backdrop || item.poster} alt={item.title} loading="lazy" />
                        : <div className="poster-fallback">{item.title}</div>}
                      {item.sourceModule && <span className="source-tag">{item.sourceModule}</span>}
                    </div>
                    <div className="meta">
                      <div className="title">{item.title}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          {sections.length === 0 && (
            <div className="empty">
              <div className="empty-icon">🎬</div>
              <h3>No content yet</h3>
              <p>Install and enable a video module in Modules to see content.</p>
              <button className="btn primary" onClick={() => navigate('/modules')}>Open Modules</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
