import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Hls from 'hls.js';
import { useStore } from '../store';
import { extractEpisodes, extractStream } from '../lib/api';
import { findNextEpisode, shouldResumeProgress, progressKey } from '../lib/playback';
import { episodeCode, episodeTitleFrom, seasonNumberFrom } from '../lib/downloads';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function fmt(s: number) {
  if (!isFinite(s) || s < 0) return '0:00';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export default function Player() {
  const navigate = useNavigate();
  const shellRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const advancingRef = useRef(false);
  const hideTimer = useRef<any>(null);
  const lastSaveRef = useRef(0);
  const state = useStore((s) => s.playerState);
  const settings = useStore((s) => s.settings) || {};

  const [status, setStatus] = useState('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(Number(settings.defaultPlaybackSpeed) || 1);
  const [qualities, setQualities] = useState<any[]>([]);
  const [currentQuality, setCurrentQuality] = useState('Auto');
  const [currentSubtitle, setCurrentSubtitle] = useState('Off');
  const [showControls, setShowControls] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const episodeLabel = useMemo(() => {
    const ep = state?.episode;
    if (state?.type !== 'series' || !ep) return '';
    const season = seasonNumberFrom(ep, state?.season || 1);
    const code = episodeCode(season, ep.number);
    const epTitle = episodeTitleFrom(ep);
    return epTitle ? `${code} · ${epTitle}` : code;
  }, [state]);

  const revealControls = useCallback(() => {
    setShowControls(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setShowControls(false);
    }, 3000);
  }, []);

  const saveProgress = useCallback((force = false) => {
    const video = videoRef.current;
    if (!video || !state) return;
    const now = Date.now();
    if (!force && now - lastSaveRef.current < 5000) return;
    lastSaveRef.current = now;
    try {
      const key = progressKey(state.mediaId, state.episodeHref, state.type);
      const wp = { ...(useStore.getState().watchProgress || {}) };
      wp[key] = {
        mediaId: state.mediaId,
        mediaType: state.type,
        position: video.currentTime,
        duration: video.duration,
        completed: state.type === 'movie' && video.currentTime / (video.duration || 1) > 0.9,
        updatedAt: Date.now(),
        episodeId: state.episodeHref,
        sourceModule: state.sourceModule,
        title: state.title,
        image: state.image,
        episodeNumber: state.episode?.number,
      };
      useStore.getState().setWatchProgress(wp);
      window.api.storage.setWatchProgress(wp);
    } catch {}
  }, [state]);

  useEffect(() => {
    if (!state) { navigate('/'); return; }
    advancingRef.current = false;
    setErrorMessage('');
    const video = videoRef.current;
    if (!video) return;
    const stream = state.stream;
    const url = stream?.url;
    const headers = stream?.headers || {};
    if (!url) { setStatus('error'); setErrorMessage('No stream URL returned by module'); return; }
    setQualities(stream?.qualities || []);
    setCurrentQuality('Auto');
    setCurrentSubtitle('Off');
    setSpeed(Number(useStore.getState().settings?.defaultPlaybackSpeed) || 1);
    video.playbackRate = Number(useStore.getState().settings?.defaultPlaybackSpeed) || 1;

    setStatus('loading');
    const key = progressKey(state.mediaId, state.episodeHref, state.type);
    const progress = (useStore.getState().watchProgress || {})[key];
    const sameEpisode = shouldResumeProgress(progress, state.episodeHref);
    const startPos = useStore.getState().settings?.resumeFromLast && progress && sameEpisode ? progress.position : 0;

    const clearTracks = () => {
      Array.from(video.querySelectorAll('track')).forEach((t) => t.remove());
    };

    const attachHls = (sourceUrl: string, startAt: number, hlsHeaders: Record<string, string>) => {
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
      const hls = new Hls({
        xhrSetup: (xhr) => { Object.keys(hlsHeaders).forEach((k) => xhr.setRequestHeader(k, hlsHeaders[k])); },
        maxBufferLength: 30,
        maxMaxBufferLength: 90,
        manifestLoadingMaxRetry: 6,
        levelLoadingMaxRetry: 6,
        fragLoadingMaxRetry: 6,
      });
      let recovered = false;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setStatus('playing');
        if (startAt) video.currentTime = startAt;
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        if (!recovered) {
          recovered = true;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) { hls.startLoad(); return; }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return; }
        }
        setStatus('error');
        setErrorMessage(data?.details || 'Playback error');
      });
      hls.loadSource(sourceUrl);
      hls.attachMedia(video);
      hlsRef.current = hls;
    };

    const playUrl = (sourceUrl: string, startAt: number) => {
      clearTracks();
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
      if (sourceUrl.includes('.m3u8') || stream?.streamType === 'hls') {
        if (Hls.isSupported()) {
          attachHls(sourceUrl, startAt, headers);
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = sourceUrl;
          video.load();
          video.play().catch(() => {});
        } else {
          setStatus('error');
          setErrorMessage('HLS is not supported on this system');
        }
      } else {
        video.src = sourceUrl;
        video.load();
        video.onloadedmetadata = () => {
          if (startAt) {
            try { video.currentTime = startAt; } catch {}
          }
          video.play().catch(() => {});
        };
      }
    };

    video.onerror = () => { setStatus('error'); setErrorMessage('Unable to play this stream'); };
    video.ontimeupdate = () => {
      setCurrentTime(video.currentTime);
      if (isFinite(video.duration)) setDuration(video.duration);
      try {
        const b = video.buffered;
        for (let i = 0; i < b.length; i++) {
          if (b.start(i) <= video.currentTime && video.currentTime <= b.end(i)) {
            setBufferedEnd(b.end(i));
            break;
          }
        }
      } catch {}
      saveProgress(false);
    };
    video.onloadedmetadata = () => {
      if (isFinite(video.duration)) setDuration(video.duration);
    };
    const onPlay = () => { setPlaying(true); setStatus((s) => (s === 'error' ? s : 'playing')); revealControls(); };
    const onPause = () => { setPlaying(false); setStatus((s) => (s === 'playing' || s === 'buffering' ? 'paused' : s)); setShowControls(true); saveProgress(true); };
    const onWaiting = () => setStatus('buffering');
    const onPlaying = () => setStatus('playing');
    const onEnded = async () => {
      setStatus('ended');
      saveProgress(true);
      if (state.type !== 'series' || !useStore.getState().settings.autoPlayNext) return;
      if (advancingRef.current) return;
      advancingRef.current = true;
      try {
        const episodes = await extractEpisodes(state.sourceModule, state.mediaId);
        const next = findNextEpisode(episodes, state.episodeHref);
        if (!next) { advancingRef.current = false; return; }
        const nextStream = await extractStream(state.sourceModule, next.href, state.lang || 'sub');
        if (!nextStream?.url) { advancingRef.current = false; return; }
        useStore.getState().setPlayerState({
          mediaId: state.mediaId,
          type: 'series',
          sourceModule: state.sourceModule,
          episodeHref: next.href,
          lang: state.lang || 'sub',
          stream: nextStream,
          title: state.title,
          image: state.image,
          episode: next,
        });
      } catch (e: any) {
        console.error('autoplay failed', e);
        setStatus('error');
        setErrorMessage(String(e?.message || e));
        advancingRef.current = false;
      }
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnded);

    playUrl(url, startPos);

    return () => {
      saveProgress(true);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ended', onEnded);
      video.ontimeupdate = null;
      video.onerror = null;
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [state, retryToken]);

  useEffect(() => {
    const onFsChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (status === 'playing' && playing) {
      revealControls();
    }
  }, [status, playing, revealControls]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) video.play().catch(() => {});
    else video.pause();
  }, []);

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    const step = delta < 0 ? -(useStore.getState().settings?.seekStep || 10) : (useStore.getState().settings?.seekStep || 10);
    video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + step));
    setCurrentTime(video.currentTime);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = shellRef.current;
    if (!el) return;
    if (!document.fullscreenElement) el.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const video = videoRef.current;
      if (!video) return;
      switch (e.code) {
        case 'Space':
        case 'KeyK':
          e.preventDefault(); togglePlay(); break;
        case 'KeyF':
          e.preventDefault(); toggleFullscreen(); break;
        case 'KeyM':
          e.preventDefault();
          video.muted = !video.muted; setMuted(video.muted); break;
        case 'KeyP':
          e.preventDefault();
          if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
          else if (document.pictureInPictureEnabled) video.requestPictureInPicture().catch(() => {});
          break;
        case 'ArrowLeft':
          e.preventDefault(); seekBy(-1); break;
        case 'ArrowRight':
          e.preventDefault(); seekBy(1); break;
        case 'ArrowUp':
          e.preventDefault();
          video.volume = Math.min(1, video.volume + 0.1); setVolume(video.volume); break;
        case 'ArrowDown':
          e.preventDefault();
          video.volume = Math.max(0, video.volume - 0.1); setVolume(video.volume); break;
        case 'Escape':
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          break;
        case 'Digit0': case 'Numpad0':
          e.preventDefault(); video.currentTime = video.currentTime * 0; break;
        default:
          if (e.key === '0' || e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4' || e.key === '5' || e.key === '6' || e.key === '7' || e.key === '8' || e.key === '9') {
            const pct = parseInt(e.key, 10) / 10;
            if (isFinite(video.duration)) video.currentTime = video.duration * pct;
          }
      }
      revealControls();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [revealControls, seekBy, toggleFullscreen, togglePlay]);

  const changeQuality = (label: string) => {
    if (!state?.stream) return;
    const video = videoRef.current;
    if (!video) return;
    const t = video.currentTime;
    setCurrentQuality(label);
    if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
    const q = label === 'Auto'
      ? { url: state.stream.url, headers: state.stream.headers }
      : (state.stream.qualities || []).find((x: any) => x.label === label);
    if (!q?.url) return;
    const headers = q.headers || state.stream.headers || {};
    if (q.url.includes('.m3u8') || state.stream.streamType === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({ xhrSetup: (xhr) => { Object.keys(headers).forEach((k) => xhr.setRequestHeader(k, headers[k])); } });
        hls.loadSource(q.url);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => { video.currentTime = t; video.play().catch(() => {}); });
        hlsRef.current = hls;
      }
    } else {
      video.src = q.url;
      video.load();
      video.onloadedmetadata = () => { video.currentTime = t; video.play().catch(() => {}); };
    }
  };

  const changeSubtitle = (label: string) => {
    setCurrentSubtitle(label);
    const video = videoRef.current;
    if (!video) return;
    Array.from(video.querySelectorAll('track')).forEach((t) => t.remove());
    if (label === 'Off') {
      if (hlsRef.current) hlsRef.current.subtitleTrack = -1;
      return;
    }
    const sub = (state?.stream?.subtitles || []).find((s: any) => (s.label || s.lang || s.language) === label);
    if (!sub?.url) return;
    if (hlsRef.current && hlsRef.current.subtitleTracks?.length) {
      const idx = hlsRef.current.subtitleTracks.findIndex((t: any) => t.name === label || t.lang === sub.lang);
      if (idx >= 0) { hlsRef.current.subtitleTrack = idx; return; }
    }
    const track = document.createElement('track');
    track.kind = 'subtitles';
    track.label = label;
    track.srclang = sub.lang || 'en';
    track.src = sub.url;
    track.default = true;
    video.appendChild(track);
    if (track.track) track.track.mode = 'showing';
  };

  const onSeekInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const t = parseFloat(e.target.value);
    if (videoRef.current && isFinite(t)) {
      videoRef.current.currentTime = t;
      setCurrentTime(t);
    }
  };

  const togglePip = () => {
    const video = videoRef.current;
    if (!video) return;
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    else if (document.pictureInPictureEnabled) video.requestPictureInPicture().catch(() => {});
  };

  if (!state) return null;

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const subtitles = state?.stream?.subtitles || [];
  const pipSupported = typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled;
  const loading = status === 'loading' || status === 'resolving' || status === 'buffering';

  return (
    <div
      ref={shellRef}
      className={'player-shell' + (showControls || !playing ? ' show-controls' : '') + (fullscreen ? ' is-fullscreen' : '')}
      onMouseMove={revealControls}
      onMouseLeave={() => { if (playing) setShowControls(false); }}
    >
      <video
        ref={videoRef}
        className="player-video"
        playsInline
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
      />

      <div className="player-topbar">
        <button className="player-icon-btn" onClick={() => { saveProgress(true); navigate(-1); }} aria-label="Back" title="Back">←</button>
        <div className="player-heading">
          <div className="player-title">{state.title || 'Now playing'}</div>
          {episodeLabel && <div className="player-subtitle">{episodeLabel}</div>}
        </div>
      </div>

      {loading && (
        <div className="player-center" aria-live="polite">
          <div className="player-spinner" />
          <span className="player-status-text">{status === 'buffering' ? 'Buffering…' : 'Loading…'}</span>
        </div>
      )}

      {!loading && status !== 'error' && !playing && status !== 'ended' && (
        <button className="player-big-play" onClick={togglePlay} aria-label="Play">▶</button>
      )}

      {status === 'ended' && (
        <div className="player-center">
          <button
            className="player-big-play"
            onClick={() => {
              const v = videoRef.current;
              if (v) { v.currentTime = 0; v.play().catch(() => {}); }
            }}
            aria-label="Replay"
          >↻</button>
          <span className="player-status-text">Ended</span>
        </div>
      )}

      {status === 'error' && (
        <div className="player-center player-error">
          <div className="player-error-title">Playback failed</div>
          <div className="player-status-text">{errorMessage || 'Unknown error'}</div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn primary" onClick={() => setRetryToken((n) => n + 1)}>Retry</button>
            <button className="btn" onClick={() => navigate(-1)}>Back</button>
          </div>
        </div>
      )}

      <div className="player-controls" onClick={(e) => e.stopPropagation()}>
        <div className="player-progress-row">
          <span className="player-time">{fmt(currentTime)}</span>
          <div className="player-seek-wrap">
            <div className="player-seek-buffer" style={{ width: `${bufPct}%` }} />
            <div className="player-seek-played" style={{ width: `${pct}%` }} />
            <input
              className="player-seek-input"
              type="range"
              min={0}
              max={isFinite(duration) && duration > 0 ? duration : 0}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              onChange={onSeekInput}
              aria-label="Seek"
            />
          </div>
          <span className="player-time">{fmt(duration)}</span>
        </div>

        <div className="player-buttons">
          <button className="player-icon-btn" onClick={togglePlay} title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? '⏸' : '▶'}
          </button>
          <button className="player-icon-btn" onClick={() => seekBy(-1)} title="Back 10s (←)" aria-label="Back 10 seconds">⟲ 10</button>
          <button className="player-icon-btn" onClick={() => seekBy(1)} title="Forward 10s (→)" aria-label="Forward 10 seconds">10 ⟳</button>

          <div className="player-volume">
            <button
              className="player-icon-btn"
              onClick={() => {
                const v = videoRef.current;
                if (!v) return;
                v.muted = !v.muted;
                setMuted(v.muted);
              }}
              title="Mute (M)"
              aria-label={muted ? 'Unmute' : 'Mute'}
            >{muted || volume === 0 ? '🔇' : volume < 0.5 ? '🔉' : '🔊'}</button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                setVolume(val);
                setMuted(val === 0);
                const v = videoRef.current;
                if (v) { v.volume = val; v.muted = val === 0; }
              }}
              aria-label="Volume"
            />
          </div>

          <div className="player-spacer" />

          <select
            className="player-select"
            value={currentQuality}
            onChange={(e) => changeQuality(e.target.value)}
            title="Quality"
            aria-label="Quality"
          >
            <option value="Auto">Auto</option>
            {qualities.map((q, i) => <option key={q.label || i} value={q.label}>{q.label}</option>)}
          </select>

          {subtitles.length > 0 && (
            <select
              className="player-select"
              value={currentSubtitle}
              onChange={(e) => changeSubtitle(e.target.value)}
              title="Subtitles"
              aria-label="Subtitles"
            >
              <option value="Off">Subtitle Off</option>
              {subtitles.map((s: any, i: number) => {
                const label = s.label || s.lang || s.language || `Track ${i + 1}`;
                return <option key={label + i} value={label}>{label}</option>;
              })}
            </select>
          )}

          <select
            className="player-select"
            value={speed}
            onChange={(e) => {
              const s = parseFloat(e.target.value);
              setSpeed(s);
              if (videoRef.current) videoRef.current.playbackRate = s;
            }}
            title="Playback speed"
            aria-label="Playback speed"
          >
            {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
          </select>

          {pipSupported && (
            <button className="player-icon-btn" onClick={togglePip} title="Picture in picture (P)" aria-label="Picture in picture">⧉</button>
          )}
          <button className="player-icon-btn" onClick={toggleFullscreen} title="Fullscreen (F)" aria-label="Fullscreen">
            {fullscreen ? '⤡' : '⤢'}
          </button>
        </div>
      </div>
    </div>
  );
}
