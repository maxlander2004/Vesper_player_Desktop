import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store';
import { mediaKindFrom } from '../lib/media';
import { isInWatchlist, toggleWatchlistList } from '../lib/watchlist';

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
  const slides = items
    .filter((it) => it && it.title && (it.href || it.id))
    .filter((it) => {
      const key = String(it.href || it.id || it.title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 6);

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

  if (slides.length === 0) return null;

  const current = slides[Math.min(index, slides.length - 1)];
  const mediaId = String(current.href || current.id || '');
  const saved = isInWatchlist(watchlist, mediaId);
  const art = current.image || current.backdrop || current.poster || '';
  const numericRating = Number(current.rating);
  const meta = [
    current.year,
    current.rating && Number.isFinite(numericRating) ? `★ ${numericRating.toFixed(1)}` : '',
  ].filter(Boolean).join('  •  ');

  const openDetail = () => {
    const type = mediaType === 'auto' ? (mediaKindFrom(current) || 'series') : mediaType;
    navigate(`/detail/${type}/${encodeURIComponent(mediaId)}`);
  };

  const toggleSaved = () => {
    const cur = useStore.getState().watchlist || [];
    const next = toggleWatchlistList(cur, {
      id: mediaId,
      title: current.title,
      image: art || undefined,
      type: mediaType === 'auto' ? (mediaKindFrom(current) || 'series') : mediaType,
      sourceModule: current.sourceModule,
    });
    useStore.getState().setWatchlist(next);
    window.api.storage.setWatchlist(next);
  };

  return (
    <section className="hero-carousel" aria-label="Featured title">
      {art ? (
        <img key={art} className="hero-bg" src={art} alt={current.title} />
      ) : (
        <div className="hero-bg hero-bg-fallback" />
      )}
      <div className="hero-vignette" />

      <div className="hero-top-actions">
        <button className="hero-circle" onClick={() => navigate('/search')} aria-label="Search" title="Search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.6-3.6" />
          </svg>
        </button>
        <button className="hero-circle hero-avatar" onClick={() => navigate('/settings')} aria-label="Profile and settings" title="Settings">
          V
        </button>
      </div>

      <div className="hero-content">
        <h1 className="hero-title">{current.title}</h1>
        <div className="hero-meta">{meta}</div>
        <div className="hero-actions">
          <button className="hero-side" onClick={toggleSaved} aria-pressed={saved}>
            <span className="hero-side-icon" aria-hidden="true">{saved ? '✓' : '＋'}</span>
            <span>{saved ? 'In My List' : 'My List'}</span>
          </button>
          <button className="hero-play" onClick={openDetail}>
            <span aria-hidden="true">▶</span> Play
          </button>
          <button className="hero-side" onClick={openDetail}>
            <span className="hero-side-icon" aria-hidden="true">ⓘ</span>
            <span>Info</span>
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
