import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Hls from 'hls.js';
import { useStore } from '../store';
import { extractEpisodes, extractStream } from '../lib/api';
import { findNextEpisode, shouldResumeProgress, progressKey } from '../lib/playback';

export default function Player() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const advancingRef = useRef(false);
  const state = useStore((s) => s.playerState);
  const [status, setStatus] = useState('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [qualities, setQualities] = useState<any[]>([]);
  const [currentQuality, setCurrentQuality] = useState('Auto');
  const [currentSubtitle, setCurrentSubtitle] = useState('Off');
  const [showControls, setShowControls] = useState(true);
  const hideTimer = useRef<any>(null);
  const [fullscreen, setFullscreen] = useState(false);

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
    setCurrentQuality(stream?.defaultQuality || stream?.quality || 'Auto');

    setStatus('resolving');
    // Save resume position
    const key = progressKey(state.mediaId, state.episodeHref, state.type);
    const progress = (useStore.getState().watchProgress || {})[key];
    const sameEpisode = shouldResumeProgress(progress, state.episodeHref);
    const startPos = useStore.getState().settings?.resumeFromLast && progress && sameEpisode ? progress.position : 0;

    const playUrl = (u: string) => {
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
      if (u.includes('.m3u8') || stream?.streamType === 'hls') {
        if (Hls.isSupported()) {
          const hls = new Hls({ xhrSetup: (xhr) => { Object.keys(headers).forEach((k) => xhr.setRequestHeader(k, headers[k])); } });
          hls.loadSource(u);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => { setStatus('playing'); if (startPos) video.currentTime = startPos; video.play().catch(() => {}); });
          hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) { setStatus('error'); setErrorMessage(data?.details || 'Playback error'); } });
          hlsRef.current = hls;
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = u; video.play().catch(() => {});
        }
      } else {
        video.src = u;
        // headers can't be set on video src; rely on url
        video.onloadedmetadata = () => { setStatus('playing'); if (startPos) video.currentTime = startPos; video.play().catch(() => {}); };
      }
    };

    video.onerror = () => { setStatus('error'); setErrorMessage('Unable to play this stream'); };
    setStatus('loading');
    playUrl(url);

    const onTime = () => {
      setCurrentTime(video.currentTime);
      setDuration(video.duration || 0);
      // save progress every 5s
      if (Math.floor(video.currentTime) % 5 === 0) {
        const key = progressKey(state.mediaId, state.episodeHref, state.type);
        const wp = { ...(useStore.getState().watchProgress || {}) };
        wp[key] = { mediaId: state.mediaId, mediaType: state.type, position: video.currentTime, duration: video.duration, completed: state.type === 'movie' && video.currentTime / (video.duration || 1) > 0.9, updatedAt: Date.now(), episodeId: state.episodeHref, sourceModule: state.sourceModule, title: state.title, episodeNumber: state.episode?.number };
        useStore.getState().setWatchProgress(wp);
        window.api.storage.setWatchProgress(wp);
      }
    };
    const onPlay = () => { setPlaying(true); setStatus('playing'); };
    const onPause = () => { setPlaying(false); setStatus('paused'); };
    const onWaiting = () => setStatus('buffering');
    const onEnded = async () => {
      setStatus('ended');
      if (state.type !== 'series' || !useStore.getState().settings.autoPlayNext) return;
      if (advancingRef.current) return;
      advancingRef.current = true;
      try {
        const episodes = await extractEpisodes(state.sourceModule, state.mediaId);
        const next = findNextEpisode(episodes, state.episodeHref);
        if (!next) { advancingRef.current = false; return; }
        const stream = await extractStream(state.sourceModule, next.href, state.lang || 'sub');
        if (!stream?.url) { advancingRef.current = false; return; }
        useStore.getState().setPlayerState({
          mediaId: state.mediaId,
          type: 'series',
          sourceModule: state.sourceModule,
          episodeHref: next.href,
          lang: state.lang || 'sub',
          stream,
          title: state.title,
          episode: next,
        });
      } catch (e: any) {
        console.error('autoplay failed', e);
        setStatus('error');
        setErrorMessage(String(e?.message || e));
        advancingRef.current = false;
      }
    };
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('ended', onEnded);

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') { e.preventDefault(); video.paused ? video.play() : video.pause(); }
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
      if (e.key === 'Escape') { if (document.fullscreenElement) document.exitFullscreen(); }
      if (e.key === 'm' || e.key === 'M') { video.muted = !video.muted; setMuted(video.muted); }
      if (e.key === 'ArrowLeft') video.currentTime = Math.max(0, video.currentTime - (useStore.getState().settings.seekStep || 10));
      if (e.key === 'ArrowRight') video.currentTime = Math.min(video.duration, video.currentTime + (useStore.getState().settings.seekStep || 10));
      if (e.key === 'ArrowUp') { video.volume = Math.min(1, video.volume + 0.1); setVolume(video.volume); }
      if (e.key === 'ArrowDown') { video.volume = Math.max(0, video.volume - 0.1); setVolume(video.volume); }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      // Flush the latest progress before teardown.
      try {
        const key = progressKey(state.mediaId, state.episodeHref, state.type);
        const wp = { ...(useStore.getState().watchProgress || {}) };
        wp[key] = { mediaId: state.mediaId, mediaType: state.type, position: video.currentTime, duration: video.duration, completed: state.type === 'movie' && video.currentTime / (video.duration || 1) > 0.9, updatedAt: Date.now(), episodeId: state.episodeHref, sourceModule: state.sourceModule, title: state.title, episodeNumber: state.episode?.number };
        useStore.getState().setWatchProgress(wp);
        window.api.storage.setWatchProgress(wp);
      } catch {}
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('ended', onEnded);
      window.removeEventListener('keydown', onKey);
      if (hlsRef.current) hlsRef.current.destroy();
    };
  }, [state]);

  const toggleFullscreen = () => {
    const el = videoRef.current?.parentElement;
    if (!el) return;
    if (!document.fullscreenElement) { el.requestFullscreen(); setFullscreen(true); }
    else { document.exitFullscreen(); setFullscreen(false); }
  };

  const changeQuality = (label: string) => {
    if (!state?.stream) return;
    const q = (state.stream.qualities || []).find((x: any) => x.label === label);
    if (!q) return;
    const video = videoRef.current!;
    const t = video.currentTime;
    setCurrentQuality(label);
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const headers = q.headers || state.stream.headers || {};
    if (q.url.includes('.m3u8')) {
      const hls = new Hls({ xhrSetup: (xhr) => { Object.keys(headers).forEach((k) => xhr.setRequestHeader(k, headers[k])); } });
      hls.loadSource(q.url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { video.currentTime = t; video.play().catch(() => {}); });
      hlsRef.current = hls;
    } else {
      video.src = q.url;
      video.onloadedmetadata = () => { video.currentTime = t; video.play().catch(() => {}); };
    }
  };

  const changeSubtitle = (label: string) => {
    setCurrentSubtitle(label);
    const video = videoRef.current;
    if (!video) return;
    // remove existing tracks
    Array.from(video.querySelectorAll('track')).forEach((t) => t.remove());
    if (label === 'Off') {
      if (hlsRef.current) hlsRef.current.subtitleTrack = -1;
      return;
    }
    const sub = (state?.stream?.subtitles || []).find((s: any) => (s.label || s.lang || s.language) === label);
    if (!sub?.url) return;
    if (hlsRef.current && hlsRef.current.subtitleTracks?.length) {
      const idx = hlsRef.current.subtitleTracks.findIndex((t: any) => t.name === label || t.lang === sub.lang);
      if (idx >= 0) hlsRef.current.subtitleTrack = idx;
      return;
    }
    const track = document.createElement('track');
    track.kind = 'subtitles';
    track.label = label;
    track.srclang = sub.lang || 'en';
    track.src = sub.url;
    track.default = true;
    video.appendChild(track);
    const textTrack = track.track;
    if (textTrack) textTrack.mode = 'showing';
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / rect.width;
    if (videoRef.current && duration) videoRef.current.currentTime = pct * duration;
  };

  if (!state) return null;

  return (
    <div style={{ height: '100vh', background: 'black', display: 'flex', flexDirection: 'column' }}>
      <div className="player-wrap" style={{ flex: 1, borderRadius: 0 }} onMouseMove={() => { setShowControls(true); clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setShowControls(false), 3000); }}>
        <video ref={videoRef} style={{ width: '100%', height: '100%' }} />
        {status !== 'playing' && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: 18 }}>
            {status === 'loading' && 'Loading...'}
            {status === 'resolving' && 'Resolving...'}
            {status === 'buffering' && 'Buffering...'}
            {status === 'error' && (errorMessage || 'Playback error')}
            {status === 'ended' && 'Ended'}
          </div>
        )}
        <div className="controls-bar" style={{ opacity: showControls || !playing ? 1 : 0 }}>
          <div className="seek" onClick={seek}>
            <div className="buffered" style={{ width: `${(duration ? (currentTime / duration) * 100 : 0)}%` }} />
            <div className="progress" style={{ width: `${(duration ? (currentTime / duration) * 100 : 0)}%` }} />
          </div>
          <div className="row2">
            <button className="btn ghost" onClick={() => playing ? videoRef.current?.pause() : videoRef.current?.play()}>{playing ? '⏸' : '▶'}</button>
            <button className="btn ghost" onClick={() => { if (videoRef.current) videoRef.current.currentTime -= 10; }}>-10s</button>
            <button className="btn ghost" onClick={() => { if (videoRef.current) videoRef.current.currentTime += 10; }}>+10s</button>
            <span style={{ color: 'white', fontSize: 13 }}>{fmt(currentTime)} / {fmt(duration)}</span>
            <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => { const v = parseFloat(e.target.value); setVolume(v); if (videoRef.current) videoRef.current.volume = v; }} style={{ width: 100 }} />
            <button className="btn ghost" onClick={() => { if (videoRef.current) { videoRef.current.muted = !videoRef.current.muted; setMuted(videoRef.current.muted); } }}>{muted ? '🔇' : '🔊'}</button>
            <select value={speed} onChange={(e) => { const s = parseFloat(e.target.value); setSpeed(s); if (videoRef.current) videoRef.current.playbackRate = s; }} style={{ background: 'var(--surface)', color: 'white', border: '1px solid var(--border)', borderRadius: 6, padding: 4 }}>
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => <option key={s} value={s}>{s}x</option>)}
            </select>
            <select value={currentQuality} onChange={(e) => changeQuality(e.target.value)} style={{ background: 'var(--surface)', color: 'white', border: '1px solid var(--border)', borderRadius: 6, padding: 4 }}>
              {qualities.map((q) => <option key={q.label} value={q.label}>{q.label}</option>)}
              {qualities.length === 0 && <option>Auto</option>}
            </select>
            {(state?.stream?.subtitles || []).length > 0 && (
              <select value={currentSubtitle} onChange={(e) => changeSubtitle(e.target.value)} style={{ background: 'var(--surface)', color: 'white', border: '1px solid var(--border)', borderRadius: 6, padding: 4 }}>
                <option value="Off">Subtitles Off</option>
                {(state.stream.subtitles || []).map((s: any, i: number) => (
                  <option key={i} value={s.label || s.lang || s.language || `Track ${i + 1}`}>{s.label || s.lang || s.language || `Track ${i + 1}`}</option>
                ))}
              </select>
            )}
            <button className="btn ghost" onClick={toggleFullscreen}>{fullscreen ? '⤓' : '⤢'}</button>
            <button className="btn ghost" onClick={() => navigate(-1)}>✕</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function fmt(s: number) {
  if (!isFinite(s)) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}
