import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { extractEpisodes, extractStream, getActiveVideoModules } from '../lib/api';
import { pickQuality } from '../lib/quality';
import { useStore } from '../store';

export default function Detail() {
  const { type, id } = useParams();
  const navigate = useNavigate();
  const decoded = decodeURIComponent(id || '');
  const activeSourceId = useStore((s) => s.activeSourceId);
  const [details, setDetails] = useState<any>(null);
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState('sub');
  const [selectedEps, setSelectedEps] = useState<Set<number>>(new Set());
  const [quality, setQuality] = useState('720p');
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

  const queueDownloadMovie = async () => {
    if (!sourceModule) return;
    const stream = await extractStream(sourceModule, decoded, lang);
    const settings = useStore.getState().settings;
    const q = pickQuality(stream?.qualities || [], quality, settings.downloadFallback || 'closest');
    const dir = settings.downloadDir || '';
    if (!q) { alert('Preferred quality unavailable and fallback disabled'); return; }
    if (!dir) { alert('Set download directory in Settings first'); return; }
    await window.api.downloads.add({
      title: details?.title || 'Movie',
      sourceModule,
      quality: q?.label || quality,
      url: q?.url || stream?.url,
      headers: q?.headers || stream?.headers,
      destination: dir,
      filename: `${details?.title || 'Movie'} [${q?.label || quality}].mp4`,
      mediaId: decoded,
      mediaType: 'movie',
    });
  };

  const queueDownloadAll = async () => {
    if (!sourceModule || episodes.length === 0) return;
    setSelectedEps(new Set(episodes.map((_, i) => i)));
    await queueDownloadSelectedEpisodes(episodes);
  };

  const queueDownloadSelectedEpisodes = async (epsToDownload: any[]) => {
    if (!sourceModule || epsToDownload.length === 0) return;
    const settings = useStore.getState().settings;
    const dir = settings.downloadDir || '';
    if (!dir) { alert('Set download directory in Settings first'); return; }
    for (const ep of epsToDownload) {
      const stream = await extractStream(sourceModule, ep.href, lang);
      const q = pickQuality(stream?.qualities || [], quality, settings.downloadFallback || 'closest');
      if (!q) continue;
      await window.api.downloads.add({
        title: details?.title || 'Series',
        episodeInfo: `S01E${String(ep.number).padStart(2, '0')} - ${ep.title}`,
        sourceModule,
        quality: q?.label || quality,
        url: q?.url || stream?.url,
        headers: q?.headers || stream?.headers,
        destination: `${dir}/${details?.title || 'Series'}/S01`,
        filename: `E${String(ep.number).padStart(2, '0')} - ${ep.title} [${q?.label || quality}].mp4`,
        mediaId: decoded,
        mediaType: 'series',
        season: 1,
        episode: ep.number,
      });
    }
    setSelectedEps(new Set());
  };

  const queueDownloadSelected = async () => {
    if (!sourceModule || selectedEps.size === 0) return;
    const chosen = episodes.filter((_, i) => selectedEps.has(i));
    await queueDownloadSelectedEpisodes(chosen);
  };

  if (loading) return <div className="detail-loading"><div className="skeleton" style={{ height: 360, borderRadius: 0 }} /></div>;
  if (!details) return <div className="empty"><div className="empty-icon">🎬</div><h3>Not found</h3><p>This title is not in the active source.</p></div>;

  const inWatchlist = watchlist.includes(decoded);

  const title = details.title || details.name;
  const meta = [
    details.year,
    details.status,
    details.episodes ? `${details.episodes} episodes` : (isMovie ? 'Film' : ''),
  ].filter(Boolean).join('  ·  ');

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
          <button className="btn" onClick={isMovie ? queueDownloadMovie : queueDownloadAll}>⬇ Download</button>
          <button className="btn" onClick={toggleWatchlist}>{inWatchlist ? '★ In Watchlist' : '＋ Watchlist'}</button>
          <select className="input" value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="sub">Sub</option>
            <option value="dub">Dub</option>
          </select>
          <select className="input" value={quality} onChange={(e) => setQuality(e.target.value)}>
            {['320p','360p','480p','720p','1080p','1440p','2160p'].map((q) => <option key={q}>{q}</option>)}
          </select>
        </div>

        {!isMovie && (
          <div>
            <div className="episodes-head">
              <h2>Episodes</h2>
              <div className="episodes-actions">
                <button className="btn small ghost" onClick={() => setSelectedEps(new Set(episodes.map((_, i) => i)))}>Select All</button>
                <button className="btn small" disabled={episodes.length === 0} onClick={queueDownloadAll}>Download All</button>
                <button className="btn small primary" disabled={selectedEps.size === 0} onClick={queueDownloadSelected}>Download Selected ({selectedEps.size})</button>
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
                  <button className="btn small ghost" onClick={async () => {
                    if (!sourceModule) return;
                    const stream = await extractStream(sourceModule, ep.href, lang);
                    const settings = useStore.getState().settings;
                    const q = pickQuality(stream?.qualities || [], quality, settings.downloadFallback || 'closest');
                    if (!q) { alert('Preferred quality unavailable and fallback disabled'); return; }
                    const dir = settings.downloadDir || '';
                    if (!dir) { alert('Set download directory'); return; }
                    await window.api.downloads.add({
                      title: details?.title, episodeInfo: `E${String(ep.number).padStart(2,'0')}`, sourceModule, quality: q?.label || quality,
                      url: q?.url || stream?.url, headers: q?.headers || stream?.headers,
                      destination: `${dir}/${details?.title}/S01`, filename: `E${String(ep.number).padStart(2,'0')} [${q?.label || quality}].mp4`,
                      mediaId: decoded, mediaType: 'series', season: 1, episode: ep.number,
                    });
                  }}>Download</button>
                </div>
              ))}
            </div>
            {episodes.length === 0 && <div className="empty"><div className="empty-icon">📺</div><h3>No episodes</h3></div>}
          </div>
        )}
      </div>
    </div>
  );
}
