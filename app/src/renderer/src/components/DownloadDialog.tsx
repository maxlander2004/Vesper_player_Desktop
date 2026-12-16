import React, { useEffect, useState } from 'react';
import { pickQuality } from '../lib/quality';
import { availableQualities, QUALITY_ORDER } from '../lib/downloads';
import { subtitleLabelList } from '../../../shared/subtitles';

export interface DownloadChoice {
  quality: string;
  dir: string;
}

interface Props {
  open: boolean;
  title: string;
  isSeries: boolean;
  count: number;
  firstStream: any;
  defaultQuality: string;
  downloadDir: string;
  onClose: () => void;
  onConfirm: (choice: DownloadChoice) => void | Promise<void>;
}

function fmtSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export default function DownloadDialog({ open, title, isSeries, count, firstStream, defaultQuality, downloadDir, onClose, onConfirm }: Props) {
  const available = availableQualities(firstStream);
  const initial = pickQuality(firstStream?.qualities || [], defaultQuality, 'closest');
  const initialLabel = initial?.label || defaultQuality;
  const [quality, setQuality] = useState(initialLabel);
  const [dir, setDir] = useState(downloadDir || '');
  const [busy, setBusy] = useState(false);
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [probing, setProbing] = useState(false);
  const subtitleLabels = subtitleLabelList(firstStream);

  useEffect(() => {
    if (!open) return;
    setQuality(initialLabel);
    setBusy(false);
    if (downloadDir) {
      setDir(downloadDir);
    } else {
      window.api.downloads.defaultDir().then((d: string) => {
        if (d) setDir((cur) => cur || d);
      }).catch(() => {});
    }
  }, [open, initialLabel, downloadDir]);

  // Ask the main process for an estimated size of each quality before the download starts.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSizes({});
    if (!firstStream || !window.api?.downloads?.probeSizes) {
      setProbing(false);
      return;
    }
    const raw = Array.isArray(firstStream.qualities) ? firstStream.qualities : [];
    const entries = raw
      .map((q: any) => ({
        label: String(q?.label || q?.quality || q?.name || ''),
        url: q?.url || q?.streamUrl || q?.src || q?.file || q?.link,
        headers: q?.headers || firstStream.headers,
      }))
      .filter((e: any) => e.label && e.url);
    if (entries.length === 0 && (firstStream.url || firstStream.streamUrl || firstStream.src)) {
      entries.push({
        label: initialLabel,
        url: firstStream.url || firstStream.streamUrl || firstStream.src,
        headers: firstStream.headers,
      });
    }
    if (entries.length === 0) {
      setProbing(false);
      return;
    }
    setProbing(true);
    window.api.downloads.probeSizes(entries)
      .then((res: any[]) => {
        if (cancelled) return;
        const map: Record<string, number> = {};
        (res || []).forEach((r: any) => {
          if (r?.label && r.bytes > 0) map[r.label] = r.bytes;
        });
        setSizes(map);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setProbing(false); });
    return () => { cancelled = true; };
  }, [open, firstStream, initialLabel]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  // If the default quality is not available, show the next available one.
  const missingPreferred = available.length > 0 && !available.includes(defaultQuality);
  const options = available.length > 0
    ? available
    : QUALITY_ORDER.filter((q) => q !== '360p');

  const selectedSize = sizes[quality] || 0;
  const anySizes = Object.keys(sizes).length > 0;

  const browse = async () => {
    const d = await window.api.dialog.selectDir();
    if (d) setDir(d);
  };

  const confirm = async () => {
    if (!dir.trim()) { alert('Choose a download folder first.'); return; }
    setBusy(true);
    try {
      await onConfirm({ quality, dir: dir.trim() });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="download-modal" role="dialog" aria-modal="true" aria-label="Download options">
        <div className="module-modal-head">
          <div>
            <div className="module-modal-title">Download {isSeries ? 'episodes' : 'movie'}</div>
            <div className="module-modal-sub">
              {title}{isSeries ? ` • ${count} episode${count === 1 ? '' : 's'}` : ''}
            </div>
          </div>
          <button className="module-close" disabled={busy} onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="download-field">
          <label>Download quality</label>
          <select className="input" value={quality} onChange={(e) => setQuality(e.target.value)} disabled={busy}>
            {options.map((q) => (
              <option key={q} value={q}>
                {q}{sizes[q] ? ` — about ${fmtSize(sizes[q])}` : ''}
              </option>
            ))}
          </select>
          {probing ? (
            <div className="download-hint">Checking the size of each quality…</div>
          ) : selectedSize > 0 ? (
            <div className="download-hint">
              Estimated size{isSeries ? ' per episode' : ''}: about {fmtSize(selectedSize)}. The final size can be a little different.
            </div>
          ) : (
            <div className="download-hint">
              {anySizes ? 'Size is not known for this quality. It will show while downloading.' : 'Check the available qualities and their size here.'}{' '}
              The real size will show while downloading.
            </div>
          )}
          {missingPreferred ? (
            <div className="download-hint">
              {defaultQuality} is not available for this title. It will use {initialLabel} instead.
            </div>
          ) : (
            <div className="download-hint">
              If the chosen quality is not available, the next best quality is used.
            </div>
          )}
        </div>

        <div className="download-field">
          <label>Save to folder</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" value={dir} onChange={(e) => setDir(e.target.value)} placeholder="Choose a folder" disabled={busy} />
            <button className="btn" onClick={browse} disabled={busy}>Browse</button>
          </div>
        </div>

        <div className="download-note">
          The download is saved as one complete video file. It keeps going and resumes if the network drops.
          {subtitleLabels.length > 0
            ? ` Subtitles will be added inside the video and saved as labeled files: ${subtitleLabels.join(', ')}.`
            : ' No subtitles are available for this stream.'}
        </div>

        <div className="module-modal-foot">
          <button className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn primary" onClick={confirm} disabled={busy || !dir.trim()}>
            {busy ? 'Starting…' : 'Start Download'}
          </button>
        </div>
      </div>
    </div>
  );
}
