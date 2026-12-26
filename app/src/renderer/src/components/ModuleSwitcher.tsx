import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useStore } from '../store';

type InstalledMap = Record<string, any>;

function readMeta(id: string, entry: any, enabledIds: string[]) {
  const inst = entry || {};
  const mj = inst.moduleJson || {};
  const nested = mj.module || {};
  const name = mj.name || nested.name || inst.name || id;
  const version = inst.version || nested.version || mj.version || '';
  const contentType = mj.contentType || nested.contentType || inst.contentType || '';
  const iconUrl = mj.presentation?.iconUrl || nested.presentation?.iconUrl || mj.iconUrl || inst.iconUrl || '';
  const kind = String(contentType).toLowerCase() === 'video' ? 'Movies & TV' : String(contentType);
  return {
    id,
    name: String(name),
    version: String(version).replace(/^v/i, ''),
    contentType: String(contentType),
    kind,
    iconUrl: String(iconUrl),
    enabled: enabledIds.includes(id),
  };
}

export default function ModuleSwitcher({ collapsible = false }: { collapsible?: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const selectedId = useStore((s) => s.activeSourceId);
  const [installed, setInstalled] = useState<InstalledMap>({});
  const [enabledIds, setEnabledIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (!collapsible) { setCollapsed(false); return; }
    const scroller = document.querySelector('.content');
    if (!scroller) return;
    const onScroll = () => setCollapsed(scroller.scrollTop > 120);
    onScroll();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [collapsible]);

  const loadSources = useCallback(async () => {
    try {
      const [rawInstalled, rawActive] = await Promise.all([
        window.api.modules.installed(),
        window.api.modules.activeVideo(),
      ]);
      const map: InstalledMap = Array.isArray(rawInstalled)
        ? Object.fromEntries(rawInstalled.map((m: any) => [m.moduleId, m]))
        : (rawInstalled || {});
      const active: string[] = Array.isArray(rawActive) ? rawActive : [];
      setInstalled(map);
      setEnabledIds(active);
      setLoaded(true);

      const cur = useStore.getState().activeSourceId;
      if (cur && active.includes(cur)) return;
      if (active.length > 0) useStore.getState().setActiveSourceId(active[0]);
      else if (cur) useStore.getState().setActiveSourceId(null);
    } catch (e) {
      console.error('Failed to load sources', e);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadSources();
  }, [loadSources, location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const openModal = () => {
    setOpen(true);
    void loadSources();
  };

  const selectSource = (id: string) => {
    useStore.getState().setActiveSourceId(id);
    setOpen(false);
  };

  const enableSource = async (id: string) => {
    try {
      await window.api.modules.toggle(id, true);
      await loadSources();
      useStore.getState().setActiveSourceId(id);
      setOpen(false);
    } catch (e: any) {
      alert('Could not enable module: ' + (e?.message || e));
    }
  };

  const allModules = Object.keys(installed).map((id) => readMeta(id, installed[id], enabledIds));
  const videoModules = allModules.filter((m) => m.contentType === 'video' || m.enabled);
  const selectedMeta = selectedId ? readMeta(selectedId, installed[selectedId], enabledIds) : null;
  const fallbackId = enabledIds[0];
  const labelMeta = selectedMeta || (fallbackId ? readMeta(fallbackId, installed[fallbackId], enabledIds) : null);
  const activeSelectedId = selectedMeta ? selectedId : fallbackId;

  return (
    <>
      <button
        className={'module-pill' + (collapsed ? ' collapsed' : '')}
        onClick={openModal}
        title={labelMeta ? `${labelMeta.name}${labelMeta.version ? ` v${labelMeta.version}` : ''}` : 'Switch source module'}
        aria-label={labelMeta ? `Switch source module. Current: ${labelMeta.name}` : 'Switch source module'}
      >
        <span className="module-pill-puzzle" aria-hidden="true">
          {labelMeta?.iconUrl ? <img src={labelMeta.iconUrl} alt="" /> : '🧩'}
        </span>
        {!collapsed && (
          <>
            <span className="module-pill-name">
              {labelMeta ? `${labelMeta.name}${labelMeta.kind ? ` (${labelMeta.kind})` : ''}` : loaded ? 'No source' : 'Loading source…'}
            </span>
          </>
        )}
      </button>

      {open && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="module-modal" role="dialog" aria-modal="true" aria-label="Switch source">
            <div className="module-modal-head">
              <div>
                <div className="module-modal-title">Switch source</div>
                <div className="module-modal-sub">Choose the module that loads your catalogue.</div>
              </div>
              <button className="module-close" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>

            {videoModules.length > 0 ? (
              <div className="module-list">
                {videoModules.map((m) => {
                  const selected = m.id === activeSelectedId;
                  return (
                    <div key={m.id} className={'module-option' + (selected ? ' selected' : '') + (!m.enabled ? ' disabled' : '')}>
                      <button
                        className="module-option-main"
                        onClick={() => (m.enabled ? selectSource(m.id) : enableSource(m.id))}
                      >
                        <span className="module-option-icon">
                          {m.iconUrl ? <img src={m.iconUrl} alt="" /> : '🧩'}
                        </span>
                        <span className="module-option-text">
                          <span className="module-option-name">{m.name}</span>
                          <span className="module-option-meta">
                            {[m.version ? `v${m.version}` : '', m.enabled ? 'Active' : 'Disabled'].filter(Boolean).join('  •  ')}
                          </span>
                        </span>
                        {selected ? (
                          <span className="module-check" aria-label="Selected">✓</span>
                        ) : !m.enabled ? (
                          <span className="module-enable">Enable</span>
                        ) : null}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="module-empty">
                <p>No video modules installed.</p>
              </div>
            )}

            <div className="module-modal-foot">
              <button className="btn ghost small" onClick={() => { setOpen(false); navigate('/modules'); }}>Manage modules</button>
              <button className="btn small" onClick={() => setOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
