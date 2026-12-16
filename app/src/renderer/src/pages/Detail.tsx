import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { extractEpisodes, extractStream, getActiveVideoModules } from '../lib/api';
import { pickQuality } from '../lib/quality';
import { extractSubtitles } from '../../../shared/subtitles';
import {
  buildEpisodeFilename,
  buildMovieFilename,
  episodeCode,
  episodeTitleFrom,
  sanitizeFilename,
  seasonNumberFrom,
} from '../lib/downloads';
import DownloadDialog from '../components/DownloadDialog';
import { useStore } from '../store';

type PendingDownload =
  | { kind: 'movie'; stream: any }
  | { kind: 'episodes'; episodes: any[]; stream: any };

export default function Detail() {
  const { type, id } = useParams();
  const navigate = useNavigate();
  const decoded = decodeURIComponent(id || '');
  const activeSourceId = useStore((s) => s.activeSourceId);
  const settings = useStore((s) => s.settings);
  const [details, setDetails] = useState<any>(null);
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState('sub');
  const [selectedEps, setSelectedEps] = useState<Set<number>>(new Set());
  const [quality, setQuality] = useState(settings?.defaultStreamingQuality || 'Auto');
  const [pending, setPending] = useState<PendingDownload | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [notice, setNotice] = useState('');
  const watchlist = useStore((s) => s.watchlist) || [];
  const setWatchlist = (l: any) => useStore.getState().setWatchlist(l);
  const isMovie = type === 'movie';

  // Resolve the source module by trying the active video modules in order.
  const [sourceModule, setSourceModule] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setDetails(null);
      setEpisodes([]);
      setSourceModule('');
      try {
        const ids = await getActiveVideoModules();
        for (const m of ids) {
          try {
            const d = await window.api.modules.call(m, 'extractDetails', decoded);
            if (!cancelled && d && (d.title || d.name)) {
              setDetails({ ...d, sourceModule: m });
              setSourceModule(m);
              break;
            }
          } catch {}
        }
      } catch (e) {
        console.error(e);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [decoded, activeSourceId]);

  useEffect(() => {
    if (!sourceModule || isMovie) return;
    let cancelled = false;
    (async () => {
      try {
        const eps = await extractEpisodes(sourceModule, decoded);
        if (!cancelled) setEpisodes(eps || []);
      } catch (e) { console.error(e); }
    })();
    return () => { cancelled = true; };
  }, [sourceModule, decoded, isMovie]);

  const toggleWatchlist = () => {
    const cur = useStore.getState().watchlist || [];
    const next = cur.includes(decoded) ? cur.filter((x: any) => x !== decoded) : [...cur, decoded];
    setWatchlist(next);
    window.api.storage.setWatchlist(next);
  };

  const playMovie = async () => {
    if (!sourceModule) return;
    const stream = await extractStream(sourceModule, decoded, lang);
    useStore.getState().setPlayerState({ mediaId: decoded, type: 'movie', sourceModule, episodeHref: decoded, lang, stream, title: details?.title });
    navigate('/player');
  };

  const playEpisode = async (ep: any) => {
    if (!sourceModule) return;
    const stream = await extractStream(sourceModule, ep.href, lang);
    useStore.getState().setPlayerState({ mediaId: decoded, type: 'series', sourceModule, episodeHref: ep.href, lang, stream, title: details?.title, episode: ep });
    navigate('/player');
  };

  const openDownload = async (target: PendingDownload) => {
    if (!sourceModule) return;
    setPreparing(true);
    try {
      const first = target.stream || await extractStream(sourceModule, target.kind === 'movie' ? decoded : target.episodes[0].href, lang);
      if (!target.stream) {
        if (target.kind === 'movie') setPending({ kind: 'movie', stream: first });
        else setPending({ kind: 'episodes', episodes: target.episodes, stream: first });
      } else {
        setPending(target);
      }
    } catch (e: any) {
      alert('Could not get download link: ' + (e?.message || e));
    }
    setPreparing(false);
  };

  const openMovieDownload = () => openDownload({ kind: 'movie', stream: null });
  const openEpisodesDownload = (eps: any[]) => {
    if (eps.length === 0) return;
    void openDownload({ kind: 'episodes', episodes: eps, stream: null });
  };

  const saveDownloadDir = async (dir: string) => {
    const cur = useStore.getState().settings || {};
    const next = { ...cur, downloadDir: dir };
    useStore.getState().setSettings(next);
    try { await window.api.storage.setSettings(next); } catch {}
  };

  const confirmDownload = async ({ quality: chosenQuality, dir }: { quality: string; dir: string }) => {
    if (!sourceModule || !pending) return;
    await saveDownloadDir(dir);
    const fallback = 'closest';
    const resolveDownloadUrl = (stream: any) => {
      const rawQualities = Array.isArray(stream?.qualities) ? stream.qualities : [];
      const normalized = rawQualities
        .map((q: any) => ({
          label: q?.label || q?.quality || q?.name || '',
          url: q?.url || q?.streamUrl || q?.src || q?.file || q?.link,
          headers: q?.headers,
        }))
        .filter((q: any) => !!q.url);
      const q = normalized.length ? pickQuality(normalized, chosenQuality, fallback) : null;
      let url = q?.url || stream?.url || stream?.streamUrl || stream?.src || stream?.file || stream?.link;
      if (!url && Array.isArray(stream?.streams) && stream.streams.length) {
        const first = stream.streams[0];
        url = first?.streamUrl || first?.url || first?.src || first?.file || first?.link;
      }
      const qLabel = q?.label || chosenQuality;
      const headers = q?.headers || stream?.headers || (Array.isArray(stream?.streams) ? stream.streams[0]?.headers : undefined);
      return { url, qLabel, headers };
    };
    const showTitle = details?.title || details?.name || (isMovie ? 'Movie' : 'Series');
    let queued = 0;

    if (pending.kind === 'movie') {
      const stream = pending.stream;
      const resolved = resolveDownloadUrl(stream);
      const qLabel = resolved.qLabel;
      const url = resolved.url;
      const headers = resolved.headers;
      if (!url) { alert('No download link found for this movie.'); console.error('stream', stream); return; }
      await window.api.downloads.add({
        title: showTitle,
        episodeInfo: details?.year ? `Movie · ${details.year}` : 'Movie',
        sourceModule,
        quality: qLabel,
        url,
        headers,
        destination: dir,
        filename: buildMovieFilename(showTitle, qLabel),
        mediaId: decoded,
        mediaType: 'movie',
        subtitles: extractSubtitles(stream),
      });
      queued = 1;
    } else {
      const eps = pending.episodes;
      for (const ep of eps) {
        try {
          const stream = ep.href === pending.episodes[0].href && pending.stream
            ? pending.stream
            : await extractStream(sourceModule, ep.href, lang);
          const resolved = resolveDownloadUrl(stream);
          const qLabel = resolved.qLabel;
          const url = resolved.url;
          const headers = resolved.headers;
          if (!url) continue;
          const season = seasonNumberFrom(ep, details?.season || 1);
          const epTitle = episodeTitleFrom(ep);
          const code = episodeCode(season, ep.number);
          await window.api.downloads.add({
            title: showTitle,
            episodeInfo: `${code}${epTitle ? ` - ${epTitle}` : ''}`,
            sourceModule,
            quality: qLabel,
            url,
            headers,
            destination: `${dir}/${sanitizeFilename(showTitle)}/Season ${String(season).padStart(2, '0')}`,
            filename: buildEpisodeFilename(showTitle, season, ep.number, epTitle, qLabel),
            mediaId: decoded,
            mediaType: 'series',
            season,
            episode: ep.number,
            subtitles: extractSubtitles(stream),
          });
          queued += 1;
        } catch (e) {
          console.error('queue episode download failed', e);
        }
      }
    }

    setPending(null);
    setSelectedEps(new Set());
    if (queued > 0) {
      setNotice(`Added ${queued} download${queued === 1 ? '' : 's'} to Downloads.`);
      setTimeout(() => setNotice(''), 4000);
    } else {
      alert('Could not queue the download. Check the stream and try again.');
    }
  };

  if (loading) return <div className="detail-loading"><div className="skeleton" style={{ height: 360, borderRadius: 0 }} /></div>;
  if (!details) return <div className="empty"><div className="empty-icon">🎬</div><h3>Not found</h3><p>This title is not in the active source.</p></div>;

  const inWatchlist = watchlist.includes(decoded);
  const allSelected = episodes.length > 0 && selectedEps.size === episodes.length;

  const toggleSelectAll = () => {
    if (allSelected) setSelectedEps(new Set());
    else setSelectedEps(new Set(episodes.map((_, i) => i)));
  };

  const title = details.title || details.name;
  const rawTags = (Array.isArray(details.genres) && details.genres.length ? details.genres : (Array.isArray(details.tags) ? details.tags : []));
  const genreList: string[] = rawTags
    .map((g: any) => (typeof g === 'string' ? g : g?.name))
    .filter((g: any) => typeof g === 'string' && g.trim().length > 0);
  const findSimilar = (query?: string) => {
    const genreQuery = genreList.slice(0, 2).join(' ');
    const finalQuery = (query || genreQuery || title || '').trim();
    navigate(`/search?q=${encodeURIComponent(finalQuery)}`);
  };
  const meta = [
    details.year,
    details.status,
    details.episodes ? `${details.episodes} episodes` : (isMovie ? 'Film' : ''),
  ].filter(Boolean).join('  ·  ');

  const qualityOptions = ['Auto', '2160p', '1440p', '1080p', '720p', '480p', '360p', '320p'];

  return (
    <div className="detail-page">
      <div className="detail-banner">
        {(details.backdrop || details.image)
          ? <img src={details.backdrop || details.image} alt={title} />
          : <div className="poster-fallback" style={{ aspectRatio: 'auto', height: '100%' }}>{title}</div>}
        <div className="detail-fade" />
      </div>

      <div className="detail-body">
        <h1 className="detail-title">{title}</h1>
        {meta && <div className="detail-meta">{meta}</div>}
        {(details.synopsis || details.description) && (
          <p className="detail-overview">{details.synopsis || details.description}</p>
        )}

        <div className="detail-actions">
          <button className="btn primary" onClick={isMovie ? playMovie : () => episodes[0] && playEpisode(episodes[0])}>▶ Watch</button>
          <button className="btn" disabled={preparing} onClick={isMovie ? openMovieDownload : () => openEpisodesDownload(episodes)}>
            {preparing ? 'Preparing…' : '⬇ Download'}
          </button>
          <button className="btn" onClick={toggleWatchlist}>{inWatchlist ? '★ In Watchlist' : '＋ Watchlist'}</button>
          <button className="btn similar" onClick={() => findSimilar()} title={genreList.length ? `Search ${genreList.slice(0, 2).join(' ')}` : `Search titles like ${title}`}>🔍 Find Similar</button>
          <select className="input" value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="sub">Sub</option>
            <option value="dub">Dub</option>
          </select>
          <select className="input" value={quality} onChange={(e) => setQuality(e.target.value)} title="Streaming quality">
            {qualityOptions.map((q) => <option key={q}>{q}</option>)}
          </select>
        </div>

        {genreList.length > 0 && (
          <div className="genre-chips">
            {genreList.map((g) => (
              <button key={g} className="genre-chip" onClick={() => findSimilar(g)} title={`Find ${g}`}>{g}</button>
            ))}
          </div>
        )}

        {notice && <div className="detail-notice">{notice}</div>}

        {!isMovie && (
          <div>
            <div className="episodes-head">
              <h2>Episodes</h2>
              <div className="episodes-actions">
                <button className="btn small ghost" disabled={episodes.length === 0} onClick={toggleSelectAll}>
                  {allSelected ? 'Deselect All' : 'Select All'}
                </button>
                <button className="btn small" disabled={episodes.length === 0 || preparing} onClick={() => openEpisodesDownload(episodes)}>Download All</button>
                <button className="btn small primary" disabled={selectedEps.size === 0 || preparing} onClick={() => openEpisodesDownload(episodes.filter((_, i) => selectedEps.has(i)))}>
                  Download Selected ({selectedEps.size})
                </button>
              </div>
            </div>
            <div className="episode-list">
              {episodes.map((ep, i) => (
                <div key={ep.id || i} className="episode-row">
                  <input type="checkbox" checked={selectedEps.has(i)} onChange={(e) => {
                    const s = new Set(selectedEps);
                    if (e.target.checked) s.add(i); else s.delete(i);
                    setSelectedEps(s);
                  }} />
                  <div className="episode-number">{ep.number}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{ep.title && ep.title !== `Episode ${ep.number}` ? ep.title : `Episode ${ep.number}`}</div>
                    {ep.duration && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{ep.duration}s</div>}
                  </div>
                  <button className="btn small primary" onClick={() => playEpisode(ep)}>Play</button>
                  <button className="btn small ghost" disabled={preparing} onClick={() => openEpisodesDownload([ep])}>Download</button>
                </div>
              ))}
            </div>
            {episodes.length === 0 && <div className="empty"><div className="empty-icon">📺</div><h3>No episodes</h3></div>}
          </div>
        )}
      </div>

      <DownloadDialog
        open={!!pending}
        title={title}
        isSeries={pending?.kind === 'episodes'}
        count={pending?.kind === 'episodes' ? pending.episodes.length : 1}
        firstStream={pending?.stream}
        defaultQuality={settings?.defaultDownloadQuality || '720p'}
        downloadDir={settings?.downloadDir || ''}
        onClose={() => setPending(null)}
        onConfirm={confirmDownload}
      />
    </div>
  );
}
