import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { cleanErrorMessage, extractEpisodes, extractStream, getActiveVideoModules } from '../lib/api';
import { isInWatchlist, toggleWatchlistList } from '../lib/watchlist';
import { pickQuality } from '../lib/quality';
import { mediaKindFrom } from '../lib/media';
import { resolvePlayable } from '../lib/catalog';
import { extractSubtitles } from '../../../shared/subtitles';
import { findBlockingDownloadAny } from '../../../shared/downloads';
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

interface SeasonScope {
  season: number;
  seasonEps: any[];
  allEps: any[];
}

function downloadBlockLabel(item: any): string {
  if (!item) return '';
  if (item.status === 'completed') return 'Downloaded';
  if (item.status === 'downloading') return 'Downloading…';
  if (item.status === 'queued') return 'Queued';
  if (item.status === 'paused') return 'Paused';
  return 'In Downloads';
}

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
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [scopePrompt, setScopePrompt] = useState<SeasonScope | null>(null);
  const [quality, setQuality] = useState(settings?.defaultStreamingQuality || 'Auto');
  const [pending, setPending] = useState<PendingDownload | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [notice, setNotice] = useState('');
  const watchlist = useStore((s) => s.watchlist) || [];
  const setWatchlist = (l: any) => useStore.getState().setWatchlist(l);
  // Subscribe to the download queue so episode buttons show live status.
  useStore((s) => s.downloads);
  const routeIsMovie = type === 'movie';
  // Some modules mark a movie only with type: 'movie'. Trust the details payload when it says movie or series.
  const detailsKind = mediaKindFrom(details);
  const isMovie = detailsKind === 'movie' || (routeIsMovie && detailsKind !== 'series');

  // Resolve the source module by trying the active video modules in order.
  const [sourceModule, setSourceModule] = useState<string>('');
  const [similarItems, setSimilarItems] = useState<any[]>([]);
  const [similarLoading, setSimilarLoading] = useState(false);

  useEffect(() => {
    if (!details) return;
    let cancelled = false;
    (async () => {
      setSimilarLoading(true);
      try {
        const ref = { anilistId: details.anilistId, malId: details.malId, title: details.title || details.name };
        const res = await window.api.catalog.similar(ref);
        if (!cancelled) setSimilarItems(Array.isArray(res) ? res : []);
      } catch (e) { console.error(e); }
      if (!cancelled) setSimilarLoading(false);
    })();
    return () => { cancelled = true; };
  }, [details?.anilistId, details?.malId, details?.title]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setDetails(null);
      setEpisodes([]);
      setSourceModule('');
      setSelectedEps(new Set());
      setSelectedSeason(null);
      setScopePrompt(null);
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
        if (!cancelled) {
          setEpisodes(eps || []);
          setSelectedEps(new Set());
        }
      } catch (e) { console.error(e); }
    })();
    return () => { cancelled = true; };
  }, [sourceModule, decoded, isMovie]);

  // Group episodes by season, in season order, keeping the original index for selection.
  const seasonGroups = useMemo(() => {
    const map = new Map<number, Array<{ ep: any; index: number }>>();
    episodes.forEach((ep, index) => {
      const season = seasonNumberFrom(ep, 1);
      if (!map.has(season)) map.set(season, []);
      map.get(season)!.push({ ep, index });
    });
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([season, list]) => ({
        season,
        episodes: list.sort((a, b) => (Number(a.ep?.number) || 0) - (Number(b.ep?.number) || 0)),
      }));
  }, [episodes]);

  useEffect(() => {
    if (seasonGroups.length === 0) {
      setSelectedSeason(null);
      return;
    }
    if (selectedSeason == null || !seasonGroups.some((g) => g.season === selectedSeason)) {
      setSelectedSeason(seasonGroups[0].season);
    }
  }, [seasonGroups, selectedSeason]);

  const currentGroup = seasonGroups.find((g) => g.season === selectedSeason) || seasonGroups[0] || null;
  const visibleEps = currentGroup?.episodes || [];

  const showMessage = (text: string, ms = 6000) => {
    setNotice(text);
    setTimeout(() => setNotice((cur) => (cur === text ? '' : cur)), ms);
  };

  const toggleWatchlist = () => {
    const cur = useStore.getState().watchlist || [];
    const next = toggleWatchlistList(cur, {
      id: decoded,
      title: details?.title || details?.name || undefined,
      image: details?.backdrop || details?.image || details?.poster || undefined,
      type: isMovie ? 'movie' : 'series',
      sourceModule: sourceModule || details?.sourceModule || undefined,
    });
    setWatchlist(next);
    window.api.storage.setWatchlist(next);
  };

  const playMovie = async () => {
    if (!sourceModule) return;
    try {
      const stream = await extractStream(sourceModule, decoded, lang);
      if (!stream) { showMessage('This title has no playable stream in this source.'); return; }
      useStore.getState().setPlayerState({ mediaId: decoded, type: 'movie', sourceModule, episodeHref: decoded, lang, stream, title: details?.title, image: details?.backdrop || details?.image || details?.poster });
      navigate('/player');
    } catch (e: any) {
      showMessage('Could not play this title: ' + cleanErrorMessage(e));
    }
  };

  const playEpisode = async (ep: any) => {
    if (!sourceModule) return;
    try {
      const stream = await extractStream(sourceModule, ep.href, lang);
      if (!stream) { showMessage('This episode has no playable stream in this source.'); return; }
      useStore.getState().setPlayerState({ mediaId: decoded, type: 'series', sourceModule, episodeHref: ep.href, lang, stream, title: details?.title, episode: ep, image: details?.backdrop || details?.image || details?.poster });
      navigate('/player');
    } catch (e: any) {
      showMessage('Could not play this episode: ' + cleanErrorMessage(e));
    }
  };

  const episodeTarget = (ep: any) => {
    const epNum = Number(ep?.number);
    return {
      mediaId: decoded,
      mediaType: 'series',
      season: seasonNumberFrom(ep, details?.season || 1),
      episode: Number.isFinite(epNum) && epNum > 0 ? epNum : undefined,
      episodeHref: ep?.href,
    };
  };
  const showTitle = details?.title || details?.name || (isMovie ? 'Movie' : 'Series');
  const episodeBlock = (ep: any) => findBlockingDownloadAny(useStore.getState().downloads || [], episodeTarget(ep), showTitle);
  const movieBlock = findBlockingDownloadAny(useStore.getState().downloads || [], { mediaId: decoded, mediaType: 'movie', episodeHref: decoded }, showTitle);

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
      const msg = cleanErrorMessage(e);
      showMessage('Could not get a download link from this source. ' + msg, 8000);
    }
    setPreparing(false);
  };

  const openMovieDownload = () => openDownload({ kind: 'movie', stream: null });
  const openEpisodesDownload = (eps: any[]) => {
    if (eps.length === 0) return;
    const fresh = eps.filter((ep) => !episodeBlock(ep));
    const skipped = eps.length - fresh.length;
    if (fresh.length === 0) {
      setNotice('These episodes are already downloaded or downloading. Check Downloads to manage them.');
      setTimeout(() => setNotice(''), 4000);
      return;
    }
    if (skipped > 0) {
      setNotice(`Skipped ${skipped} episode${skipped === 1 ? '' : 's'} that are already downloaded or downloading.`);
      setTimeout(() => setNotice(''), 4000);
    }
    void openDownload({ kind: 'episodes', episodes: fresh, stream: null });
  };

  const askSeasonScope = () => {
    if (!currentGroup || episodes.length === 0) return;
    setScopePrompt({
      season: currentGroup.season,
      seasonEps: currentGroup.episodes.map((e) => e.ep),
      allEps: episodes,
    });
  };

  const saveDownloadDir = async (dir: string) => {
    const cur = useStore.getState().settings || {};
    const next = { ...cur, downloadDir: dir };
    useStore.getState().setSettings(next);
    try { await window.api.storage.setSettings(next); } catch {}
  };

  // Close the dialog at once, then queue the episodes in the background.
  const confirmDownload = ({ quality: chosenQuality, dir }: { quality: string; dir: string }) => {
    if (!sourceModule || !pending) return;
    const target = pending;
    setPending(null);
    setSelectedEps(new Set());
    setNotice('Adding downloads in the background…');
    void queueDownloads(target, chosenQuality, dir);
  };

  const queueDownloads = async (target: PendingDownload, chosenQuality: string, dir: string) => {
    if (!sourceModule) return;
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
    let skipped = 0;

    if (target.kind === 'movie') {
      const stream = target.stream;
      if (findBlockingDownloadAny(useStore.getState().downloads || [], { mediaId: decoded, mediaType: 'movie', episodeHref: decoded }, showTitle)) {
        skipped += 1;
      } else {
        const resolved = resolveDownloadUrl(stream);
        const qLabel = resolved.qLabel;
        const url = resolved.url;
        const headers = resolved.headers;
        if (!url) { showMessage('No download link found for this movie.'); console.error('stream', stream); return; }
        const added = await window.api.downloads.add({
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
          episodeHref: decoded,
          lang,
          image: details?.image || details?.poster || details?.backdrop,
          subtitles: extractSubtitles(stream),
        });
        if (added?.duplicate) skipped += 1; else queued += 1;
      }
    } else {
      const eps = target.episodes;
      for (const ep of eps) {
        try {
          if (findBlockingDownloadAny(useStore.getState().downloads || [], episodeTarget(ep), showTitle)) {
            skipped += 1;
            continue;
          }
          const stream = ep.href === target.episodes[0].href && target.stream
            ? target.stream
            : await extractStream(sourceModule, ep.href, lang);
          const resolved = resolveDownloadUrl(stream);
          const qLabel = resolved.qLabel;
          const url = resolved.url;
          const headers = resolved.headers;
          if (!url) { skipped += 1; continue; }
          const season = seasonNumberFrom(ep, details?.season || 1);
          const epTitle = episodeTitleFrom(ep);
          const code = episodeCode(season, ep.number);
          const added = await window.api.downloads.add({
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
            episodeHref: ep.href,
            lang,
            image: details?.image || details?.poster || details?.backdrop,
            subtitles: extractSubtitles(stream),
          });
          if (added?.duplicate) skipped += 1;
          else {
            queued += 1;
            setNotice(`Adding downloads in the background… ${queued} added${skipped > 0 ? `, ${skipped} skipped` : ''}`);
          }
        } catch (e) {
          console.error('queue episode download failed', e);
          skipped += 1;
        }
      }
    }

    if (queued > 0) {
      setNotice(`Added ${queued} download${queued === 1 ? '' : 's'} to Downloads.${skipped > 0 ? ` Skipped ${skipped} already downloaded or downloading.` : ''}`);
      setTimeout(() => setNotice(''), 5000);
    } else if (skipped > 0) {
      setNotice('These downloads are already downloaded or downloading. Check Downloads to manage them.');
      setTimeout(() => setNotice(''), 5000);
    } else {
      showMessage('Could not start the download. Check the stream and try again.');
    }
  };

  if (loading) return <div className="detail-loading"><div className="skeleton" style={{ height: 360, borderRadius: 0 }} /></div>;
  if (!details) return <div className="empty"><div className="empty-icon">🎬</div><h3>Not found</h3><p>This title is not in the active source.</p></div>;

  const inWatchlist = isInWatchlist(watchlist, decoded);
  const allSelected = visibleEps.length > 0 && visibleEps.every((e) => selectedEps.has(e.index));
  const selectedTotal = episodes.filter((_, i) => selectedEps.has(i)).length;

  const toggleSelectAll = () => {
    const s = new Set(selectedEps);
    if (allSelected) visibleEps.forEach((e) => s.delete(e.index));
    else visibleEps.forEach((e) => s.add(e.index));
    setSelectedEps(s);
  };

  const title = details.title || details.name;
  const rawTags = (Array.isArray(details.genres) && details.genres.length ? details.genres : (Array.isArray(details.tags) ? details.tags : []));
  const genreList: string[] = rawTags
    .map((g: any) => (typeof g === 'string' ? g : g?.name))
    .filter((g: any) => typeof g === 'string' && g.trim().length > 0);
  const moreLikeRef = React.useRef<HTMLDivElement | null>(null);
  const findSimilar = () => {
    if (moreLikeRef.current) moreLikeRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const openGenre = (g: string) => navigate(`/genre/${encodeURIComponent(g)}`);
  const meta = [
    details.year,
    details.status,
    !isMovie && details.episodes ? `${details.episodes} episodes` : (isMovie ? 'Film' : ''),
  ].filter(Boolean).join('  ·  ');

  const qualityOptions = ['Auto', '2160p', '1440p', '1080p', '720p', '480p', '360p', '320p'];
  const allEpisodesBlocked = !isMovie && episodes.length > 0 && episodes.every((ep) => !!episodeBlock(ep));
  const allEpisodesCompleted = allEpisodesBlocked && episodes.every((ep) => episodeBlock(ep)?.status === 'completed');
  const mainDownloadBlocked = isMovie ? !!movieBlock : allEpisodesBlocked;
  const mainDownloadLabel = preparing ? 'Preparing…' : isMovie
    ? (movieBlock ? downloadBlockLabel(movieBlock) : '⬇ Download')
    : allEpisodesBlocked ? (allEpisodesCompleted ? 'Downloaded' : 'Downloading…') : '⬇ Download';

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
          <button className="btn primary" onClick={isMovie ? playMovie : () => visibleEps[0] && playEpisode(visibleEps[0].ep)}>▶ Watch</button>
          <button
            className="btn"
            disabled={preparing || mainDownloadBlocked}
            title={mainDownloadBlocked ? 'This is already downloaded or downloading. Remove it from Downloads to download it again.' : undefined}
            onClick={isMovie ? openMovieDownload : () => {
              if (episodes.length === 0) return;
              if (seasonGroups.length > 1) askSeasonScope();
              else openEpisodesDownload(episodes);
            }}
          >
            {mainDownloadLabel}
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
              <button key={g} className="genre-chip" onClick={() => openGenre(g)} title={`Browse ${g}`}>{g}</button>
            ))}
          </div>
        )}

        {notice && <div className="detail-notice">{notice}</div>}

        <div ref={moreLikeRef} style={{ marginTop: 8 }}>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 14px' }}>More like this</h2>
          {similarLoading && (
            <div className="row-track">
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton" style={{ flex: '0 0 156px', aspectRatio: '2 / 3' }} />)}
            </div>
          )}
          {!similarLoading && similarItems.length > 0 && (
            <div className="row-track">
              {similarItems.map((it, i) => {
                const key = String(it?.anilistId || it?.malId || it?.title || i);
                return (
                  <div key={key} className="card" onClick={async () => {
                    if (it?.href && it?.sourceModule) { navigate(`/detail/${mediaKindFrom(it) || 'series'}/${encodeURIComponent(it.href)}`); return; }
                    const r = await resolvePlayable(it);
                    if (r) navigate(`/detail/${mediaKindFrom(it) === 'movie' ? 'movie' : 'series'}/${encodeURIComponent(r.href)}`);
                    else { setNotice('Not available in your plugins'); setTimeout(() => setNotice(''), 3000); }
                  }}>
                    <div className="poster-wrap">
                      {it.image ? <img src={it.image} alt={it.title} loading="lazy" /> : <div className="poster-fallback">{it.title}</div>}
                    </div>
                    <div className="meta"><div className="title">{it.title}</div></div>
                  </div>
                );
              })}
            </div>
          )}
          {!similarLoading && similarItems.length === 0 && (
            <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>No similar titles found.</div>
          )}
        </div>

        {!isMovie && (
          <div>
            <div className="episodes-head">
              <h2>Episodes</h2>
              <div className="episodes-actions">
                <button className="btn small ghost" disabled={visibleEps.length === 0} onClick={toggleSelectAll}>
                  {allSelected ? 'Deselect All' : 'Select All'}
                </button>
                <button className="btn small" disabled={episodes.length === 0 || preparing} onClick={askSeasonScope}>
                  Download Season…
                </button>
                <button
                  className="btn small primary"
                  disabled={selectedTotal === 0 || preparing}
                  onClick={() => openEpisodesDownload(episodes.filter((_, i) => selectedEps.has(i)))}
                >
                  Download Selected ({selectedTotal})
                </button>
              </div>
            </div>

            {seasonGroups.length > 0 && (
              <div className="season-bar" role="tablist" aria-label="Seasons">
                {seasonGroups.map((g) => (
                  <button
                    key={g.season}
                    role="tab"
                    aria-selected={g.season === currentGroup?.season}
                    className={'season-tab' + (g.season === currentGroup?.season ? ' active' : '')}
                    onClick={() => setSelectedSeason(g.season)}
                  >
                    Season {g.season}
                    <span className="season-count">{g.episodes.length}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="episode-list">
              {visibleEps.map(({ ep, index: i }) => (
                <div key={ep.id || i} className="episode-row">
                  <input type="checkbox" checked={selectedEps.has(i)} onChange={(e) => {
                    const s = new Set(selectedEps);
                    if (e.target.checked) s.add(i); else s.delete(i);
                    setSelectedEps(s);
                  }} />
                  <div className="episode-number">{ep.number}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{ep.title && ep.title !== `Episode ${ep.number}` ? (episodeTitleFrom(ep) || `Episode ${ep.number}`) : `Episode ${ep.number}`}</div>
                    {ep.duration && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{ep.duration}s</div>}
                  </div>
                  <button className="btn small primary" onClick={() => playEpisode(ep)}>Play</button>
                  {(() => {
                    const block = episodeBlock(ep);
                    return (
                      <button
                        className="btn small ghost"
                        disabled={preparing || !!block}
                        title={block ? (block.status === 'completed' ? 'Already downloaded. Remove it from Downloads to download it again.' : 'This episode is already in Downloads.') : undefined}
                        onClick={() => openEpisodesDownload([ep])}
                      >
                        {block ? downloadBlockLabel(block) : 'Download'}
                      </button>
                    );
                  })()}
                </div>
              ))}
            </div>
            {episodes.length === 0 && <div className="empty"><div className="empty-icon">📺</div><h3>No episodes</h3></div>}
          </div>
        )}
      </div>

      {scopePrompt && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setScopePrompt(null); }}>
          <div className="download-modal" role="dialog" aria-modal="true" aria-label="Choose seasons to download">
            <div className="module-modal-head">
              <div>
                <div className="module-modal-title">What do you want to download?</div>
                <div className="module-modal-sub">
                  {title} • {scopePrompt.allEps.length} episode{scopePrompt.allEps.length === 1 ? '' : 's'} in all seasons
                </div>
              </div>
              <button className="module-close" onClick={() => setScopePrompt(null)} aria-label="Close">✕</button>
            </div>
            <div className="download-note" style={{ marginBottom: 16 }}>
              Do you want to download only Season {scopePrompt.season} ({scopePrompt.seasonEps.length} episode{scopePrompt.seasonEps.length === 1 ? '' : 's'}),
              or all seasons ({scopePrompt.allEps.length} episode{scopePrompt.allEps.length === 1 ? '' : 's'})?
            </div>
            <div className="module-modal-foot" style={{ flexWrap: 'wrap' }}>
              <button className="btn ghost" onClick={() => setScopePrompt(null)}>Cancel</button>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn"
                  onClick={() => {
                    const eps = scopePrompt.allEps;
                    setScopePrompt(null);
                    openEpisodesDownload(eps);
                  }}
                >
                  All seasons ({scopePrompt.allEps.length})
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    const eps = scopePrompt.seasonEps;
                    setScopePrompt(null);
                    openEpisodesDownload(eps);
                  }}
                >
                  Only Season {scopePrompt.season} ({scopePrompt.seasonEps.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
