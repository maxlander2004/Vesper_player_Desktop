import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { extractDetails, extractEpisodes, extractStream } from '../lib/api';
import { pickQuality } from '../lib/quality';
import { useStore } from '../store';

export default function Detail() {
  const { type, id } = useParams();
  const navigate = useNavigate();
  const decoded = decodeURIComponent(id || '');
  const [details, setDetails] = useState<any>(null);
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState('sub');
  const [selectedEps, setSelectedEps] = useState<Set<number>>(new Set());
  const [quality, setQuality] = useState('720p');
  const watchlist = useStore((s) => s.watchlist);
  const setWatchlist = (l: any) => useStore.getState().setWatchlist(l);
  const isMovie = type === 'movie';

  // find source module from id? We need sourceModule. Try from active modules by searching? For simplicity, resolve source by trying all active modules.
  const [sourceModule, setSourceModule] = useState<string>('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      const ids = await window.api.modules.activeVideo();
      for (const m of ids) {
        try {
          const d = await window.api.modules.call(m, 'extractDetails', decoded);
          if (d && (d.title || d.name)) { setDetails({ ...d, sourceModule: m }); setSourceModule(m); break; }
        } catch {}
      }
      setLoading(false);
    })();
  }, [decoded]);

  useEffect(() => {
    if (!sourceModule || isMovie) return;
    (async () => {
      try {
        const eps = await extractEpisodes(sourceModule, decoded);
        setEpisodes(eps);
      } catch (e) { console.error(e); }
    })();
  }, [sourceModule, decoded, isMovie]);

  const toggleWatchlist = () => {
    const cur = useStore.getState().watchlist;
    if (cur.includes(decoded)) setWatchlist(cur.filter((x: any) => x !== decoded));
    else setWatchlist([...cur, decoded]);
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

  if (loading) return <div className="skeleton" style={{ height: 400 }} />;
  if (!details) return <div className="empty"><h3>Not found</h3></div>;

  const inWatchlist = watchlist.includes(decoded);

  return (
    <div>
      <div style={{ position: 'relative', height: 360, borderRadius: 12, overflow: 'hidden', marginBottom: 24 }}>
        {(details.backdrop || details.image) && <img src={details.backdrop || details.image} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(10,10,15,.95), transparent)' }} />
        <div style={{ position: 'absolute', bottom: 24, left: 24, maxWidth: '60%' }}>
          <h1 style={{ margin: '0 0 8px', fontSize: 32 }}>{details.title || details.name}</h1>
          <div style={{ marginBottom: 8 }}>
            {details.year && <span className="badge">{details.year}</span>}
            {details.status && <span className="badge">{details.status}</span>}
            {details.episodes && <span className="badge">{details.episodes} eps</span>}
            <span className="badge">{sourceModule}</span>
          </div>
          <p style={{ color: '#cfcfe6' }}>{details.synopsis || details.description}</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={isMovie ? playMovie : () => episodes[0] && playEpisode(episodes[0])}>Watch</button>
            <button className="btn" onClick={isMovie ? queueDownloadMovie : () => {}}>Download</button>
            <button className="btn ghost" onClick={toggleWatchlist}>{inWatchlist ? '★ In Watchlist' : '+ Watchlist'}</button>
            <select className="input" style={{ width: 120 }} value={lang} onChange={(e) => setLang(e.target.value)}>
              <option value="sub">Sub</option>
              <option value="dub">Dub</option>
            </select>
            <select className="input" style={{ width: 120 }} value={quality} onChange={(e) => setQuality(e.target.value)}>
              {['320p','360p','480p','720p','1080p','1440p','2160p'].map((q) => <option key={q}>{q}</option>)}
            </select>
          </div>
        </div>
      </div>

      {!isMovie && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Episodes</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn" onClick={() => setSelectedEps(new Set(episodes.map((_, i) => i)))}>Select All</button>
              <button className="btn" disabled={episodes.length === 0} onClick={queueDownloadAll}>Download All</button>
              <button className="btn primary" disabled={selectedEps.size === 0} onClick={queueDownloadSelected}>Download Selected ({selectedEps.size})</button>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {episodes.map((ep, i) => (
              <div key={ep.id || i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, background: 'var(--surface)', borderRadius: 8, border: '1px solid var(--border)' }}>
                <input type="checkbox" checked={selectedEps.has(i)} onChange={(e) => {
                  const s = new Set(selectedEps);
                  if (e.target.checked) s.add(i); else s.delete(i);
                  setSelectedEps(s);
                }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>Episode {ep.number} {ep.title && ep.title !== `Episode ${ep.number}` ? `— ${ep.title}` : ''}</div>
                  {ep.duration && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{ep.duration}s</div>}
                </div>
                <button className="btn" onClick={() => playEpisode(ep)}>Play</button>
                <button className="btn ghost" onClick={async () => {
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
          {episodes.length === 0 && <div className="empty"><h3>No episodes</h3></div>}
        </div>
      )}
    </div>
  );
}
