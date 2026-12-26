import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store';
import { mediaKindFrom } from '../lib/media';
import { isInWatchlist, toggleWatchlistList } from '../lib/watchlist';
import { resolvePlayable } from '../lib/catalog';
import { heroTitle, heroGenres, heroDescription } from '../lib/home';
import ModuleSwitcher from './ModuleSwitcher';

export interface HeroSlide {
  href?: string;
  id?: string;
  title: string;
  image?: string;
  backdrop?: string;
  poster?: string;
  year?: number | string;
  format?: string;
  rating?: number | string;
  sourceModule?: string;
  genres?: string[] | string;
  description?: string;
  synopsis?: string;
  overview?: string;
}

interface Props {
  items: HeroSlide[];
  mediaType?: 'auto' | 'movie' | 'series';
}

export default function HeroCarousel({ items, mediaType = 'auto' }: Props) {
  const navigate = useNavigate();
  const watchlist = useStore((s) => s.watchlist) || [];
  const [index, setIndex] = useState(0);

  const seen = new Set<string>();
  const slides = (items || [])
    .filter((it) => it && it.title && (it.href || it.id) && (it.backdrop || it.poster || it.image))
    .filter((it) => {
      const key = String(it.href || it.id || it.title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);

  useEffect(() => {
    setIndex(0);
  }, [slides.map((s) => s.href || s.id).join('|')]);

  useEffect(() => {
    if (slides.length < 2) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  useEffect(() => {
    if (slides.length < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); setIndex((i) => (i - 1 + slides.length) % slides.length); }
      if (e.key === 'ArrowRight') { e.preventDefault(); setIndex((i) => (i + 1) % slides.length); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slides.length]);

  if (slides.length === 0) return null;

  const current = slides[Math.min(index, slides.length - 1)];
  const mediaId = String(current.href || current.id || '');
  const saved = isInWatchlist(watchlist, mediaId);
  const art = current.image || current.backdrop || current.poster || '';
  const genres = heroGenres(current);
  const description = heroDescription(current);

  const kind = mediaType === 'auto' ? (mediaKindFrom(current) || 'series') : mediaType;

  const openDetail = async () => {
    if (current?.href && current?.sourceModule) {
      navigate(`/detail/${kind}/${encodeURIComponent(mediaId)}`);
      return;
    }
    if (current?.href) {
      navigate(`/detail/${kind}/${encodeURIComponent(mediaId)}`);
      return;
    }
    const r = await resolvePlayable(current);
    if (r) navigate(`/detail/${r && (mediaKindFrom(current) === 'movie' ? 'movie' : 'series')}/${encodeURIComponent(r.href)}`);
  };

  const toggleSaved = () => {
    const cur = useStore.getState().watchlist || [];
    const next = toggleWatchlistList(cur, {
      id: mediaId,
      title: current.title,
      image: art || undefined,
      type: kind,
      sourceModule: current.sourceModule,
    });
    useStore.getState().setWatchlist(next);
    window.api.storage.setWatchlist(next);
  };

  const goPrev = () => setIndex((i) => (i - 1 + slides.length) % slides.length);
  const goNext = () => setIndex((i) => (i + 1) % slides.length);

  return (
    <section className="hero-carousel" aria-label="Featured title">
      {art ? (
        <img key={art} className="hero-bg" src={art} alt={current.title} />
      ) : (
        <div className="hero-bg hero-bg-fallback" />
      )}
      <div className="hero-vignette" />

      <button className="hero-circle hero-play-circle" onClick={openDetail} aria-label="Play featured item" title="Play">
        ▶
      </button>

      <div className="hero-source-center">
        <ModuleSwitcher />
      </div>

      <button className="hero-side-arrow hero-side-arrow-left" onClick={goPrev} aria-label="Previous featured" disabled={slides.length < 2}>‹</button>
      <button className="hero-side-arrow hero-side-arrow-right" onClick={goNext} aria-label="Next featured" disabled={slides.length < 2}>›</button>

      <div className="hero-content">
        <h1 className="hero-title">{heroTitle(current)}</h1>
        {genres.length > 0 && (
          <div className="hero-genre-chips">
            {genres.map((g) => (
              <span key={g} className="hero-genre-chip">{g}</span>
            ))}
          </div>
        )}
        {description && (
          <p className="hero-desc">{description}</p>
        )}
        <div className="hero-actions">
          <button className="hero-watch-pill" onClick={openDetail}>
            <span aria-hidden="true">▶</span> Watch
          </button>
          <button className={'hero-bookmark' + (saved ? ' saved' : '')} onClick={toggleSaved} aria-pressed={saved} aria-label={saved ? 'Remove from saved' : 'Save'}>
            {saved ? '♥' : '♡'}
          </button>
        </div>
        {slides.length > 1 && (
          <div className="hero-dots" role="tablist" aria-label="Featured titles">
            {slides.map((slide, i) => (
              <button
                key={(slide.href || slide.id || slide.title) + i}
                className={'hero-dot' + (i === index ? ' active' : '')}
                onClick={() => setIndex(i)}
                aria-label={`Show featured title ${i + 1}: ${slide.title}`}
                aria-current={i === index}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
