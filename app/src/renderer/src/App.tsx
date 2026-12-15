import React, { useEffect, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Home from './pages/Home';
import Movies from './pages/Movies';
import Series from './pages/Series';
import Search from './pages/Search';
import Library from './pages/Library';
import Downloads from './pages/Downloads';
import Modules from './pages/Modules';
import Settings from './pages/Settings';
import Detail from './pages/Detail';
import Player from './pages/Player';
import { useStore } from './store';

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const downloads = useStore((s) => s.downloads);
  const activeCount = downloads.filter((d: any) => d.status === 'downloading' || d.status === 'queued').length;

  useEffect(() => {
    useStore.getState().loadSettings();
    window.api.storage.getWatchProgress().then((p: any) => {
      const raw = p || {};
      const migrated: any = {};
      Object.entries(raw).forEach(([key, value]: any) => {
        if (key.includes('::')) migrated[key] = value;
        else if (value?.mediaType === 'series' && value?.episodeId) migrated[`${value.mediaId}::${value.episodeId}`] = value;
        else migrated[key] = value;
      });
      useStore.getState().setWatchProgress(migrated);
      window.api.storage.setWatchProgress(migrated);
    });
    window.api.storage.getWatchlist().then((l: any) => useStore.getState().setWatchlist(l || []));
    window.api.onDownloadsUpdate((q: any) => useStore.getState().setDownloads(q));
    window.api.downloads.list().then((q: any) => useStore.getState().setDownloads(q));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 'f') { e.preventDefault(); navigate('/search'); }
      if (e.key.toLowerCase() === 'j') { e.preventDefault(); navigate('/downloads'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const isPlayer = location.pathname.startsWith('/player');
  const pageTitle =
    location.pathname === '/' ? 'Home' :
    location.pathname.startsWith('/movies') ? 'Movies' :
    location.pathname.startsWith('/series') ? 'Series' :
    location.pathname.startsWith('/search') ? 'Search' :
    location.pathname.startsWith('/library') ? 'Library' :
    location.pathname.startsWith('/downloads') ? 'Downloads' :
    location.pathname.startsWith('/modules') ? 'Modules' :
    location.pathname.startsWith('/settings') ? 'Settings' :
    location.pathname.startsWith('/detail') ? 'Details' : 'Vesper';

  return (
    <div className="app">
      {!isPlayer && (
        <aside className="sidebar">
          <div className="logo">Vesper</div>
          <div className="nav-group-label">Browse</div>
          <NavLink to="/" end className={({isActive}) => 'nav-item' + (isActive ? ' active' : '')}>🏠 Home</NavLink>
          <NavLink to="/movies" className={({isActive}) => 'nav-item' + (isActive ? ' active' : '')}>🎬 Movies</NavLink>
          <NavLink to="/series" className={({isActive}) => 'nav-item' + (isActive ? ' active' : '')}>📺 Series</NavLink>
          <NavLink to="/search" className={({isActive}) => 'nav-item' + (isActive ? ' active' : '')}>🔍 Search</NavLink>
          <div className="nav-group-label">Your stuff</div>
          <NavLink to="/library" className={({isActive}) => 'nav-item' + (isActive ? ' active' : '')}>📚 Library</NavLink>
          <NavLink to="/downloads" className={({isActive}) => 'nav-item' + (isActive ? ' active' : '')}>
            ⬇ Downloads {activeCount > 0 && <span className="badge">{activeCount}</span>}
          </NavLink>
          <div className="nav-group-label">App</div>
          <NavLink to="/modules" className={({isActive}) => 'nav-item' + (isActive ? ' active' : '')}>🧩 Modules</NavLink>
          <NavLink to="/settings" className={({isActive}) => 'nav-item' + (isActive ? ' active' : '')}>⚙ Settings</NavLink>
        </aside>
      )}
      <div className="main">
        {!isPlayer && (
          <div className="titlebar">
            <span className="titlebar-title">{pageTitle}</span>
            <div className="controls">
              <button onClick={() => window.api.window.minimize()}>—</button>
              <button onClick={() => window.api.window.maximize()}>□</button>
              <button onClick={() => window.api.window.close()}>✕</button>
            </div>
          </div>
        )}
        <div className="content">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/movies" element={<Movies />} />
            <Route path="/series" element={<Series />} />
            <Route path="/search" element={<Search />} />
            <Route path="/library" element={<Library />} />
            <Route path="/downloads" element={<Downloads />} />
            <Route path="/modules" element={<Modules />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/detail/:type/:id" element={<Detail />} />
            <Route path="/player" element={<Player />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}
