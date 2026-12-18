import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cleanErrorMessage, searchAll } from '../lib/api';
import { mediaKindFrom } from '../lib/media';
import { useStore } from '../store';

const HISTORY_KEY = 'vesper:searchHistory';
const HISTORY_LIMIT = 12;

function readHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeHistory(list: string[]) {
  try { window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list)); } catch {}
}

export default function Search() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQ = searchParams.get('q') || '';
  const activeSourceId = useStore((s) => s.activeSourceId);
  const [q, setQ] = useState(urlQ);
  const [type, setType] = useState<'all' | 'movie' | 'series'>('all');
  const [source, setSource] = useState<string>('all');
  const [allModules, setAllModules] = useState(true);
  const [moduleNames, setModuleNames] = useState<Record<string, string>>({});
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [searchHistory, setSearchHistory] = useState<string[]>(readHistory);
  const requestRef = useRef(0);

  useEffect(() => {
    (async () => {
      try {
        const installed = await window.api.modules.installed();
        const map: Record<string, string> = {};
        Object.entries(installed || {}).forEach(([id, info]: any) => {
          map[id] = info?.name || info?.moduleJson?.name || id;
        });
        setModuleNames(map);
      } catch {}
    })();
  }, []);

  const remember = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setSearchHistory((prev) => {
      const next = [trimmed, ...prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())].slice(0, HISTORY_LIMIT);
      writeHistory(next);
      return next;
    });
  };

  const run = async (query: string = q) => {
    const text = query.trim();
    if (!text) return;
    const requestId = ++requestRef.current;
    setLoading(true);
    setSearched(true);
    setError('');
    try {
      const r = await searchAll(text, { allModules });
      if (requestId !== requestRef.current) return;
      let filtered = r;
      if (type === 'movie') filtered = filtered.filter((x: any) => mediaKindFrom(x) === 'movie');
      if (type === 'series') filtered = filtered.filter((x: any) => mediaKindFrom(x) !== 'movie');
      if (source !== 'all') filtered = filtered.filter((x: any) => x.sourceModule === source);
      setItems(filtered);
      remember(text);
    } catch (e: any) {
      if (requestId !== requestRef.current) return;
      setItems([]);
      setError(cleanErrorMessage(e));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  const submit = () => {
    const text = q.trim();
    if (!text) return;
    if (text !== urlQ) {
      setSearchParams({ q: text }, { replace: true });
    } else {
      void run(text);
    }
  };

  useEffect(() => {
    setQ(urlQ);
  }, [urlQ]);

  useEffect(() => {
    if (urlQ.trim()) {
      void run(urlQ);
    } else {
      requestRef.current += 1;
      setSearched(false);
      setItems([]);
      setError('');
      setLoading(false);
    }
  }, [urlQ, activeSourceId, allModules, type, source]);

  const sources = Array.from(new Set(items.map((i) => i.sourceModule)));
  const grouped = items.reduce((acc: Record<string, any[]>, it: any) => {
    const key = it.sourceModule || 'Unknown';
    if (!acc[key]) acc[key] = [];
    acc[key].push(it);
    return acc;
  }, {});
  const groupEntries = Object.entries(grouped);

  const typeLabels: Record<string, string> = { all: 'All', movie: 'Movies', series: 'TV' };

  const clearHistory = () => {
    setSearchHistory([]);
    writeHistory([]);
  };

  return (
    <div>
      <div className="search-row">
        <div className="search-bar">
          <span className="search-icon">🔍</span>
          <input placeholder="Search movies, series, anime" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
          {q && <button className="btn ghost small" onClick={() => { setQ(''); setSearchParams({}, { replace: true }); }}>✕</button>}
        </div>
        <button className="btn primary" onClick={submit}>Search</button>
      </div>
      <div className="search-filters">
        {(['all', 'movie', 'series'] as const).map((t) => (
          <button key={t} className={'tab' + (type === t ? ' active' : '')} onClick={() => setType(t)}>{typeLabels[t]}</button>
        ))}
        <button
          className={'tab search-all-toggle' + (allModules ? ' active' : '')}
          onClick={() => setAllModules((v) => !v)}
          title="Search every active module, not only the current one"
          aria-pressed={allModules}
        >
          {allModules ? '✓ Search All Modules' : 'Search All Modules'}
        </button>
        <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="all">All sources</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {!searched && searchHistory.length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-soft)' }}>Recent searches</h3>
            <button className="btn ghost small" onClick={clearHistory}>Clear</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {searchHistory.map((h) => (
              <button
                key={h}
                className="btn small"
                onClick={() => { setQ(h); setSearchParams({ q: h }, { replace: true }); }}
              >
                {h}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading && <div className="grid">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 260 }} />)}</div>}
      {!loading && searched && error && (
        <div className="empty">
          <div className="empty-icon">⚠️</div>
          <h3>Search failed</h3>
          <p>{error}</p>
          <button className="btn primary" onClick={() => void run(q)}>Try Again</button>
        </div>
      )}
      {!loading && searched && !error && items.length > 0 && (
        <div>
          {groupEntries.map(([src, list]) => {
            const many = (list as any[]).length > 10;
            return (
              <section key={src} style={{ marginBottom: 24 }}>
                <h3 style={{ margin: '12px 0 8px', fontSize: 16, fontWeight: 700 }}>{moduleNames[src] || src}</h3>
                <div className={many ? 'row-track' : 'grid'}>
                  {(list as any[]).map((it) => (
                    <div
                      key={`${it.sourceModule || ''}-${it.href || it.id || it.title}`}
                      className="card"
                      onClick={() => navigate(`/detail/${mediaKindFrom(it) || 'series'}/${encodeURIComponent(it.href || it.id)}`)}
                    >
                      <div className="poster-wrap">
                        {it.image || it.backdrop || it.poster
                          ? <img src={it.image || it.backdrop || it.poster} alt={it.title} loading="lazy" />
                          : <div className="poster-fallback">{it.title}</div>}
                        {it.sourceModule && <span className="source-tag">{it.sourceModule}</span>}
                      </div>
                      <div className="meta">
                        <div className="title">{it.title}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {!loading && searched && !error && items.length === 0 && (
        <div className="empty">
          <div className="empty-icon">🔍</div>
          <h3>No results</h3>
          <p>{allModules ? 'Try another keyword.' : 'Try another keyword, or turn on Search All Modules.'}</p>
        </div>
      )}
      {!searched && searchHistory.length === 0 && <div className="empty"><div className="empty-icon">🔍</div><h3>Search your catalogue</h3><p>Type a title and press Enter.</p></div>}
    </div>
  );
}
