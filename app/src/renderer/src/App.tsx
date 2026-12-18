import React, { useEffect, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Home from './pages/Home';
import Genre from './pages/Genre';
import Feed from './pages/Feed';
import Movies from './pages/Movies';
import Series from './pages/Series';
import Search from './pages/Search';
import Library from './pages/Library';
import Downloads from './pages/Downloads';
import Modules from './pages/Modules';
import Settings from './pages/Settings';
import Detail from './pages/Detail';
import Player from './pages/Player';
import ModuleSwitcher from './components/ModuleSwitcher';
import { useStore } from './store';

const VESPER_ICON = new URL('./assets/vesper-icon.svg', import.meta.url).href;

const CORE_NAV = [
  { to: '/', label: 'Home', icon: '🏠' },
  { to: '/search', label: 'Search', icon: '🔍' },
  { to: '/library', label: 'Library', icon: '📚' },
  { to: '/downloads', label: 'Downloads', icon: '⬇' },
];

function matches(pathname: string, to: string) {
  if (to === '/') {
    return pathname === '/' || pathname.startsWith('/movies') || pathname.startsWith('/series') || pathname.startsWith('/detail');
  }
  return pathname === to || pathname.startsWith(to + '/');
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const downloads = useStore((s) => s.downloads);
  const activeCount = downloads.filter((d: any) => d.status === 'downloading' || d.status === 'queued').length;
  const [updateStatus, setUpdateStatus] = useState<any>(null);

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
    window.api.updates.status().then(setUpdateStatus);
    window.api.updates.onStatus(setUpdateStatus);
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
  const heroPage = location.pathname === '/' || location.pathname.startsWith('/movies') || location.pathname.startsWith('/series');
  const detailPage = location.pathname.startsWith('/detail');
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
  const contentClass = isPlayer || heroPage ? 'content content-home' : detailPage ? 'content content-detail' : 'content content-page';

  const renderRailItem = (item: { to: string; label: string; icon: string }) => {
    const active = matches(location.pathname, item.to);
    const showBadge = item.to === '/downloads' && activeCount > 0;
    return (
      <NavLink key={item.to} to={item.to} className={'rail-item' + (active ? ' active' : '')} title={item.label}>
        <span className="rail-indicator">
          <span className="rail-icon" aria-hidden="true">{item.icon}</span>
          {showBadge && <span className="rail-badge">{activeCount > 99 ? '99+' : activeCount}</span>}
        </span>
        <span className="rail-label">{item.label}</span>
      </NavLink>
    );
  };

  return (
    <div className="app">
      {!isPlayer && (
        <nav className="rail" aria-label="Main navigation">
          <img className="rail-logo" src={VESPER_ICON} alt="Vesper" title="Vesper" />
          {CORE_NAV.map(renderRailItem)}
          <div className="rail-spacer" />
          {renderRailItem({ to: '/settings', label: 'Settings', icon: '⚙' })}
        </nav>
      )}
      <div className="main">
        {!isPlayer && updateStatus && (updateStatus.status === 'available' || updateStatus.status === 'downloaded') && (
          <div className="update-banner">
            <span>{updateStatus.status === 'available' ? `Update ${updateStatus.availableVersion || ''} available` : `Update ${updateStatus.availableVersion || ''} ready to install`}</span>
            {updateStatus.status === 'available' && <button className="btn primary" onClick={() => window.api.updates.download()}>Download</button>}
            {updateStatus.status === 'downloaded' && <button className="btn primary" onClick={() => window.api.updates.install()}>Restart & install</button>}
          </div>
        )}
        {!isPlayer && (
          <div className="titlebar">
            <span className="titlebar-title">{pageTitle}</span>
            <div className="controls">
              <button onClick={() => window.api.window.minimize()} aria-label="Minimize">—</button>
              <button onClick={() => window.api.window.maximize()} aria-label="Maximize">□</button>
              <button onClick={() => window.api.window.close()} aria-label="Close">✕</button>
            </div>
          </div>
        )}
        {!isPlayer && !heroPage && (
          <div className="module-float">
            <ModuleSwitcher />
          </div>
        )}
        <div className={contentClass}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/movies" element={<Movies />} />
            <Route path="/series" element={<Series />} />
            <Route path="/search" element={<Search />} />
            <Route path="/library" element={<Library />} />
            <Route path="/downloads" element={<Downloads />} />
            <Route path="/modules" element={<Modules />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/genre/:name" element={<Genre />} />
            <Route path="/feed/:moduleId/:feedId" element={<Feed />} />
            <Route path="/detail/:type/:id" element={<Detail />} />
            <Route path="/player" element={<Player />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}
