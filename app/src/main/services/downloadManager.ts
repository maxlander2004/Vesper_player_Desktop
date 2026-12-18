import { app, shell, Notification } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ffmpegStatic from 'ffmpeg-static';
import { downloadHlsStream } from './hlsDownload';
import { downloadSubtitleFiles, embedSubtitlesInVideo } from './subtitles';
import { extractSubtitles } from '../../shared/subtitles';
import { storage } from './storage';
import { moduleManager } from './moduleManager';
import type { DownloadItem } from '../../shared/types';
import { retryDelay } from '../../shared/retry';
import { findBlockingDownload, findBlockingDownloadByTitle, qualityLabelFromHeight } from '../../shared/downloads';
import { createWriteStreamSafe, safeUnlink, safeRename } from './fileUtils';

const MAX_ATTEMPTS = 12;
const STALL_TIMEOUT_MS = 30000;

function isExpiredLinkError(message: string): boolean {
  return /HTTP\s+(400|401|403|404|410)|expired|for playlist/i.test(message);
}

function resolveFfmpeg(): string | null {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [
    path.join(process.resourcesPath || '', 'ffmpeg', exe),
    ffmpegStatic || '',
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function resolveNotificationIcon(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.png'),
    path.join(app.getAppPath(), 'resources', 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.png'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function genId() { return 'dl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8); }

// Read the real video height from the finished file. ffmpeg prints stream info to stderr.
function probeVideoHeight(ffmpegPath: string, filePath: string): Promise<number | null> {
  return new Promise((resolve) => {
    let stderr = '';
    let settled = false;
    const done = (val: number | null) => { if (!settled) { settled = true; resolve(val); } };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(ffmpegPath, ['-hide_banner', '-i', filePath], { windowsHide: true });
    } catch {
      done(null);
      return;
    }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} done(null); }, 15000);
    child.stderr?.on('data', (d) => { stderr = (stderr + String(d)).slice(-4000); });
    child.on('error', () => { clearTimeout(timer); done(null); });
    child.on('close', () => {
      clearTimeout(timer);
      for (const line of stderr.split(/\r?\n/)) {
        if (!/Video:/i.test(line)) continue;
        const m = line.match(/(\d{2,5})x(\d{2,5})/);
        if (m) {
          const height = parseInt(m[2], 10);
          if (height >= 200 && height <= 4320) { done(height); return; }
        }
      }
      done(null);
    });
  });
}

class DownloadManager {
  private queue: DownloadItem[] = [];
  private active: Set<string> = new Set();
  private controllers: Map<string, AbortController> = new Map();
  private retryPending: Set<string> = new Set();
  private win: any = null;
  private timer: NodeJS.Timeout | null = null;

  setWindow(w: any) { this.win = w; }

  init() {
    const saved = storage.getDownloadQueue();
    this.queue = (saved || []).map((d: any) => {
      // Resume interrupted downloads automatically (for example after an unstable network or app restart).
      if (d.status === 'downloading' || d.status === 'queued') {
        d.status = 'queued';
        d.attempts = 0;
        d.error = undefined;
      }
      return d;
    });
    this.persist();
    this.schedule();
  }

  private persist() { storage.setDownloadQueue(this.queue); }

  private emit() {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('downloads:update', this.queue);
    }
  }

  list() { return this.queue; }

  add(item: Partial<DownloadItem>) {
    const target = {
      mediaId: item.mediaId,
      mediaType: item.mediaType,
      season: item.season,
      episode: item.episode,
      episodeHref: item.episodeHref,
    };
    let existing: any = null;
    if (item.mediaId) {
      existing = findBlockingDownload(this.queue, target);
    }
    if (!existing) {
      existing = findBlockingDownloadByTitle(this.queue, item.title, target);
    }
    if (existing) return { ...existing, duplicate: true };

    const di: DownloadItem = {
      id: genId(),
      title: item.title || 'Download',
      episodeInfo: item.episodeInfo,
      sourceModule: item.sourceModule,
      quality: item.quality || '720p',
      url: item.url!,
      headers: item.headers,
      destination: item.destination!,
      filename: item.filename!,
      totalBytes: item.totalBytes || 0,
      downloadedBytes: 0,
      status: 'queued',
      speed: 0,
      eta: 0,
      createdAt: Date.now(),
      mediaId: item.mediaId,
      mediaType: item.mediaType,
      season: item.season,
      episode: item.episode,
      episodeHref: item.episodeHref,
      lang: item.lang,
      image: item.image,
      poster: item.poster,
      segmentsDone: 0,
      segmentsTotal: 0,
      subtitles: Array.isArray(item.subtitles) ? item.subtitles : extractSubtitles(item),
    };
    // check existing partial file for resume
    const fp = path.join(di.destination, di.filename);
    const pp = fp + '.part';
    try {
      if (fs.existsSync(pp)) { di.downloadedBytes = fs.statSync(pp).size; }
      else if (fs.existsSync(fp)) { di.downloadedBytes = fs.statSync(fp).size; }
    } catch {}
    this.queue.push(di);
    this.persist();
    this.emit();
    this.schedule();
    return di;
  }

  pause(id: string) {
    this.retryPending.delete(id);
    const it = this.queue.find((d) => d.id === id);
    if (!it) return;
    const c = this.controllers.get(id);
    if (c) c.abort();
    it.status = 'paused';
    this.persist();
    this.emit();
  }

  resume(id: string) {
    const it = this.queue.find((d) => d.id === id);
    if (!it) return;
    if (it.status === 'completed' || it.status === 'cancelled') return;
    it.status = 'queued';
    it.attempts = 0;
    it.error = undefined;
    this.persist();
    this.emit();
    this.schedule();
  }

  cancel(id: string) {
    this.retryPending.delete(id);
    const it = this.queue.find((d) => d.id === id);
    if (!it) return;
    const c = this.controllers.get(id);
    if (c) c.abort();
    it.status = 'cancelled';
    // delete partial file
    const fp = path.join(it.destination, it.filename);
    const pp = fp + '.part';
    try { if (fs.existsSync(pp)) fs.unlinkSync(pp); } catch {}
    try { if (fs.existsSync(fp) && it.status === 'cancelled') fs.unlinkSync(fp); } catch {}
    this.persist();
    this.emit();
  }

  remove(id: string) {
    this.cancel(id);
    this.queue = this.queue.filter((d) => d.id !== id);
    this.persist();
    this.emit();
  }

  retry(id: string) {
    const it = this.queue.find((d) => d.id === id);
    if (!it) return;
    this.retryPending.delete(id);
    it.status = 'queued';
    it.attempts = 0;
    it.error = undefined;
    this.persist();
    this.emit();
    this.schedule();
  }

  pauseAll() {
    this.queue.forEach((d) => {
      if (d.status === 'downloading' || d.status === 'queued') {
        const c = this.controllers.get(d.id);
        if (c) c.abort();
        d.status = 'paused';
      }
    });
    this.persist();
    this.emit();
  }

  resumeAll() {
    this.queue.forEach((d) => {
      if (d.status === 'paused' || d.status === 'failed') d.status = 'queued';
    });
    this.persist();
    this.emit();
    this.schedule();
  }

  clearCompleted() {
    this.queue = this.queue.filter((d) => d.status !== 'completed');
    this.persist();
    this.emit();
  }

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.tick(); }, 50);
  }

  private tick() {
    const settings = storage.getSettings();
    const max = settings.maxConcurrentDownloads || 3;
    const activeCount = this.queue.filter((d) => d.status === 'downloading').length;
    const slots = max - activeCount;
    if (slots > 0) {
      const queued = this.queue.filter((d) => d.status === 'queued' && !this.retryPending.has(d.id)).slice(0, slots);
      queued.forEach((d) => this.start(d.id));
    }
    // reschedule if more queued and capacity
    if (this.queue.some((d) => d.status === 'queued' && !this.retryPending.has(d.id))) {
      this.schedule();
    }
  }

  private async start(id: string) {
    const it = this.queue.find((d) => d.id === id);
    if (!it || it.status !== 'queued') return;
    it.status = 'downloading';
    // Clear any old retry message as soon as the download runs again.
    it.error = undefined;
    it.attempts = (it.attempts || 0) + 1;
    this.active.add(id);
    this.persist();
    this.emit();

    const controller = new AbortController();
    this.controllers.set(id, controller);

    const destDir = it.destination;
    try { fs.mkdirSync(destDir, { recursive: true }); } catch {}
    const fp = path.join(destDir, it.filename);
    const pp = fp + '.part';
    // migrate a legacy partial file to the .part name
    try { if (fs.existsSync(fp) && !fs.existsSync(pp)) await safeRename(fp, pp); } catch {}
    try { if (fs.existsSync(pp)) it.downloadedBytes = fs.statSync(pp).size; } catch {}

    let lastBytes = it.downloadedBytes || 0;
    let lastTime = Date.now();
    let speedSamples: number[] = [];

    try {
      const headers: Record<string, string> = { ...(it.headers || {}) };
      const urlLooksHls = /\.m3u8($|\?)/i.test(it.url);
      if (it.downloadedBytes > 0 && !urlLooksHls) {
        headers['Range'] = `bytes=${it.downloadedBytes}-`;
      }
      if (urlLooksHls) {
        const finalPath = await this.downloadHls(it, controller, fp, pp, headers);
        await this.complete(it, finalPath);
        return;
      }
      // Abort the request if the connection stalls with no new data.
      let stallTimer: NodeJS.Timeout | null = null;
      const armStallTimer = () => {
        if (stallTimer) clearTimeout(stallTimer);
        stallTimer = setTimeout(() => controller.abort(), STALL_TIMEOUT_MS);
      };
      const clearStallTimer = () => { if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; } };

      armStallTimer();
      const res = await fetch(it.url, { headers, signal: controller.signal });
      clearStallTimer();
      if (res.status === 416) {
        // The partial file does not match the remote file. Restart from zero.
        it.downloadedBytes = 0;
        try { if (fs.existsSync(pp)) fs.unlinkSync(pp); } catch {}
        throw new Error('Restarting download');
      }
      if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
      // If server ignored Range and returned full content, restart file from scratch.
      if (it.downloadedBytes > 0 && res.status === 200) {
        it.downloadedBytes = 0;
        try { if (fs.existsSync(pp)) fs.unlinkSync(pp); } catch {}
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const total = res.headers.get('content-length');
      if (total) {
        const t = parseInt(total, 10);
        it.totalBytes = it.downloadedBytes > 0 ? it.downloadedBytes + t : t;
      }
      // HLS video (.m3u8) must be downloaded as segments and joined into one video file.
      if (urlLooksHls || contentType.includes('mpegurl')) {
        try { await res.body?.cancel(); } catch {}
        const finalPath = await this.downloadHls(it, controller, fp, pp, headers);
        await this.complete(it, finalPath);
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('No response body');
      armStallTimer();
      const first = await reader.read();
      clearStallTimer();
      if (first.done || !first.value?.length) throw new Error('The server returned an empty file.');
      const head = Buffer.from(first.value.slice(0, 64)).toString('utf8').trim();
      if (head.startsWith('#EXTM3U')) {
        try { await reader.cancel(); } catch {}
        const finalPath = await this.downloadHls(it, controller, fp, pp, headers);
        await this.complete(it, finalPath);
        return;
      }
      if (contentType.includes('text/html') || /^<!doctype|^<html/i.test(head)) {
        throw new Error('The server returned a web page, not a video. The stream link may be expired.');
      }

      const writer = await createWriteStreamSafe(pp, { flags: it.downloadedBytes > 0 ? 'a' : 'w' });
      // Keep write errors from becoming uncaught exceptions.
      writer.on('error', () => {});
      const downloadStart = Date.now();
      let lastEmit = 0;
      let chunk: Uint8Array | null = first.value;
      while (true) {
        let value: Uint8Array | null = chunk;
        chunk = null;
        if (!value) {
          armStallTimer();
          const next = await reader.read();
          clearStallTimer();
          if (next.done) break;
          value = next.value;
        }
        if (!value) continue;
        if (controller.signal.aborted) throw new Error('Aborted');
        if (!writer.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => writer.once('drain', () => resolve()));
        }
        it.downloadedBytes += value.length;
        // speed limit
        const settingsNow = storage.getSettings();
        if (settingsNow.downloadSpeedLimit && settingsNow.downloadSpeedLimit > 0) {
          const cap = settingsNow.downloadSpeedLimit * 1024;
          const expectedMs = (it.downloadedBytes / cap) * 1000;
          const actualMs = Date.now() - downloadStart;
          if (expectedMs > actualMs) {
            await new Promise((r) => setTimeout(r, expectedMs - actualMs));
          }
        }
        // speed calc
        const now = Date.now();
        const dt = (now - lastTime) / 1000;
        if (dt >= 0.5) {
          const db = it.downloadedBytes - lastBytes;
          const speed = db / dt / (1024 * 1024);
          speedSamples.push(speed);
          if (speedSamples.length > 5) speedSamples.shift();
          it.speed = speedSamples.reduce((a, b) => a + b, 0) / speedSamples.length;
          if (it.totalBytes > 0) {
            const remaining = it.totalBytes - it.downloadedBytes;
            it.eta = it.speed > 0 ? remaining / (it.speed * 1024 * 1024) : 0;
          }
          lastBytes = it.downloadedBytes;
          lastTime = now;
        }
        if (now - lastEmit >= 250) {
          lastEmit = now;
          this.emit();
        }
      }
      writer.end();
      await new Promise<void>((resolve, reject) => {
        writer.on('finish', () => resolve());
        writer.on('error', (err) => reject(err));
      });
      // Atomically promote the single completed .part file to the final video file.
      try {
        if (fs.existsSync(pp)) {
          await safeRename(pp, fp);
        }
      } catch {}
      await this.complete(it, fp);
    } catch (e: any) {
      const paused = (it.status as string) === 'paused';
      const cancelled = (it.status as string) === 'cancelled';
      if (paused || cancelled) {
        // user action; no retry
      } else {
        // Keep the partial file and retry with backoff. This lets downloads finish on unstable networks.
        try { if (fs.existsSync(pp)) it.downloadedBytes = fs.statSync(pp).size; } catch {}
        const rawMessage = String(e?.message || e);
        const shouldRefresh = /HTTP\s+(4\d\d|5\d\d)|expired|for playlist|timed out|fetch failed|network/i.test(rawMessage);
        let refreshed = false;
        if (shouldRefresh) {
          const previousUrl = it.url;
          await this.refreshStream(it);
          if (it.url && it.url !== previousUrl) refreshed = true;
        }
        if ((it.attempts || 0) < MAX_ATTEMPTS) {
          const delay = retryDelay(it.attempts || 1);
          it.status = 'queued';
          it.error = this.retryMessage(rawMessage, delay, refreshed);
          this.retryPending.add(id);
          this.persist();
          this.emit();
          setTimeout(() => { this.retryPending.delete(id); this.schedule(); }, delay);
        } else {
          it.status = 'failed';
          it.error = this.failedMessage(rawMessage);
          this.persist();
          this.emit();
        }
      }
    } finally {
      this.active.delete(id);
      this.controllers.delete(id);
      this.schedule();
    }
  }

  // Download clearly named subtitle files, then add them inside the video as labeled tracks.
  private async complete(it: DownloadItem, fp: string) {
    const subs = Array.isArray(it.subtitles) ? it.subtitles : [];
    if (subs.length > 0) {
      it.speed = 0;
      it.eta = 0;
      this.emit();
      const result = await downloadSubtitleFiles({
        subtitles: subs,
        baseHeaders: it.headers || {},
        baseUrl: it.url,
        videoPath: fp,
        signal: this.controllers.get(it.id)?.signal,
      });
      const warnings: string[] = [];
      if (result.files.length > 0) {
        it.subtitleLabels = result.files.map((f) => f.label);
        const ffmpeg = resolveFfmpeg();
        if (ffmpeg) {
          try {
            await embedSubtitlesInVideo({
              ffmpegPath: ffmpeg,
              videoPath: fp,
              files: result.files,
              signal: this.controllers.get(it.id)?.signal,
            });
          } catch {
            warnings.push('Subtitle files are saved next to the video, but they could not be added inside the video.');
          }
        } else {
          warnings.push('Subtitle files are saved next to the video. The converter is missing, so they are not inside the video.');
        }
      } else {
        warnings.push('Subtitles could not be downloaded.');
      }
      if (result.errors.length > 0 && result.files.length > 0) {
        warnings.push('Some subtitle tracks failed to download.');
      }
      it.subtitleWarning = warnings.length ? warnings.join(' ') : undefined;
      this.persist();
      this.emit();
    }
    fp = await this.applyActualQuality(it, fp);
    this.finish(it, fp);
  }

  // Rename the file and its quality tag when the real quality is different from the requested label.
  private async renameForQuality(it: DownloadItem, fp: string, label: string): Promise<string> {
    if (!label || label === it.quality) return fp;
    const oldLabel = it.quality;
    it.quality = label;
    const tag = `[${oldLabel}]`;
    if (it.filename.includes(tag)) {
      const nextName = it.filename.replace(tag, `[${label}]`);
      const nextPath = path.join(it.destination, nextName);
      try {
        if (nextPath !== fp && fs.existsSync(fp)) {
          await safeRename(fp, nextPath);
          fp = nextPath;
        }
        it.filename = nextName;
      } catch {}
    }
    this.persist();
    this.emit();
    return fp;
  }

  // Check the real resolution of the video and show the true quality.
  private async applyActualQuality(it: DownloadItem, fp: string): Promise<string> {
    const ffmpeg = resolveFfmpeg();
    if (!ffmpeg) return fp;
    try {
      const height = await probeVideoHeight(ffmpeg, fp);
      const label = height ? qualityLabelFromHeight(height) : null;
      if (!label) return fp;
      return await this.renameForQuality(it, fp, label);
    } catch {
      return fp;
    }
  }

  // Stream links expire. Ask the module for a fresh link before a retry.
  private async refreshStream(it: DownloadItem) {
    if (!it.sourceModule || !it.episodeHref) return;
    try {
      const rawFresh = await moduleManager.call(it.sourceModule, 'extractStreamUrl', it.episodeHref, it.lang || 'sub');
      const fresh = typeof rawFresh === 'string' ? (() => { try { return JSON.parse(rawFresh); } catch { return null; } })() : rawFresh;
      if (!fresh) return;
      const rawQualities = Array.isArray(fresh.qualities) ? fresh.qualities : [];
      const normalized = rawQualities
        .map((q: any) => ({
          label: String(q?.label || q?.quality || q?.name || ''),
          url: q?.url || q?.streamUrl || q?.src || q?.file || q?.link,
          headers: q?.headers,
        }))
        .filter((q: any) => !!q.url);
      const chosen = normalized.find((q: any) => q.label === it.quality) || normalized[0];
      const newUrl = chosen?.url || fresh.url || fresh.streamUrl || fresh.src || fresh.file || fresh.link || (typeof fresh.stream === 'string' ? fresh.stream : undefined);
      if (!newUrl || typeof newUrl !== 'string') return;
      if (newUrl !== it.url) {
        it.url = newUrl;
        it.headers = chosen?.headers || fresh.headers || it.headers;
        // Keep the already downloaded bytes so the download resumes instead of restarting.
        it.segmentsDone = 0;
        it.segmentsTotal = 0;
      }
    } catch (e) {
      console.error('Could not refresh the stream link', e);
    }
  }

  private retryMessage(rawMessage: string, delay: number, refreshed: boolean): string {
    const secs = Math.round(delay / 1000);
    if (refreshed) return `Stream link was renewed. Retrying in ${secs}s.`;
    if (/HTTP\s+(401|403|404|410)/i.test(rawMessage) || /expired|for playlist/i.test(rawMessage)) {
      return `Stream link expired. Retrying in ${secs}s.`;
    }
    if (/HTTP\s+5\d\d/i.test(rawMessage)) {
      const status = (rawMessage.match(/HTTP\s+(5\d\d)/i)?.[1]) || '522';
      return `Source server is busy (HTTP ${status}). Retrying in ${secs}s.`;
    }
    if (/timed out|fetch failed|network/i.test(rawMessage)) {
      return `Network problem. Retrying in ${secs}s.`;
    }
    return `${rawMessage} (retrying in ${secs}s)`;
  }

  private failedMessage(rawMessage: string): string {
    if (/HTTP\s+(401|403|404|410)/i.test(rawMessage) || /expired|for playlist/i.test(rawMessage)) {
      return 'Stream link expired. Retry later, or try another source.';
    }
    if (/HTTP\s+5\d\d/i.test(rawMessage)) {
      return `Source server is busy (${rawMessage.match(/HTTP\s+5\d\d/i)?.[0] || 'HTTP 522'}). Retry later.`;
    }
    return rawMessage;
  }

  private finish(it: DownloadItem, fp: string) {
    const wasCompleted = it.status === 'completed';
    try {
      const size = fs.statSync(fp).size;
      it.downloadedBytes = size;
      it.totalBytes = size;
    } catch {}
    it.status = 'completed';
    it.speed = 0;
    it.eta = 0;
    it.error = undefined;
    it.segmentsDone = it.segmentsTotal || it.segmentsDone;
    this.persist();
    this.emit();
    if (!wasCompleted) {
      try {
        if (Notification.isSupported()) {
          const body = [it.title, it.episodeInfo].filter(Boolean).join(' \u2014 ');
          const n = new Notification({ title: 'Download complete', body, icon: resolveNotificationIcon() });
          n.on('click', () => { try { shell.openPath(fp); } catch {} });
          n.show();
        }
      } catch {}
    }
  }

  // Download an HLS stream as one MP4 file. Segments are fetched in Node, then joined by ffmpeg.
  private async downloadHls(
    it: DownloadItem,
    controller: AbortController,
    fp: string,
    pp: string,
    headers: Record<string, string>,
  ): Promise<string> {
    try { fs.mkdirSync(path.dirname(fp), { recursive: true }); } catch {}
    try { if (fs.existsSync(pp)) fs.unlinkSync(pp); } catch {}
    it.downloadedBytes = 0;
    it.totalBytes = 0;
    it.segmentsDone = 0;
    it.segmentsTotal = 0;
    it.speed = 0;
    it.eta = 0;
    this.emit();
    let selectedQuality: string | undefined;
    try {
      const result = await downloadHlsStream({
        url: it.url,
        headers,
        quality: it.quality,
        signal: controller.signal,
        ffmpegPath: resolveFfmpeg(),
        outputPath: pp,
        onProgress: (p) => {
          it.downloadedBytes = p.downloadedBytes;
          if (p.totalBytes > 0) it.totalBytes = Math.max(p.totalBytes, p.downloadedBytes);
          if (p.speedMBps > 0) it.speed = p.speedMBps;
          it.eta = p.eta;
          it.segmentsDone = p.segmentsDone || 0;
          it.segmentsTotal = p.segmentsTotal || 0;
          this.emit();
        },
      });
      selectedQuality = result.quality;
    } catch (e: any) {
      try { if (fs.existsSync(pp)) fs.unlinkSync(pp); } catch {}
      throw e;
    }
    try {
      if (!fs.existsSync(pp)) throw new Error('The video file was not created.');
      await safeUnlink(fp).catch(() => {});
      await safeRename(pp, fp);
    } catch (e: any) {
      throw new Error(`Could not save the video file: ${e?.message || e}`);
    }
    if (selectedQuality) fp = await this.renameForQuality(it, fp, selectedQuality);
    return fp;
  }

  openFile(id: string) {
    const it = this.queue.find((d) => d.id === id);
    if (!it) return;
    const fp = path.join(it.destination, it.filename);
    shell.openPath(fp);
  }

  showInFolder(id: string) {
    const it = this.queue.find((d) => d.id === id);
    if (!it) return;
    const fp = path.join(it.destination, it.filename);
    shell.showItemInFolder(fp);
  }

  playInApp() {
    // handled in renderer
  }

}

export const downloadManager = new DownloadManager();
