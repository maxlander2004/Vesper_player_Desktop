import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
// mux.js has no type declarations. It converts MPEG-TS segments to MP4 without a native demuxer.
const muxjs = require('mux.js') as any;

export interface HlsProgress {
  downloadedBytes: number;
  totalBytes: number;
  speedMBps: number;
  eta: number;
}

export interface HlsDownloadOptions {
  url: string;
  headers?: Record<string, string>;
  quality?: string;
  signal: AbortSignal;
  ffmpegPath: string | null;
  outputPath: string;
  onProgress?: (p: HlsProgress) => void;
}

interface Variant {
  url: string;
  bandwidth: number;
  height: number;
  audioGroup?: string;
}

interface AudioRendition {
  group: string;
  uri: string;
  isDefault: boolean;
}

interface KeyInfo {
  uri: string;
  iv?: Buffer;
}

interface Segment {
  url: string;
  duration: number;
  sequence: number;
  key: KeyInfo | null;
}

interface MediaPlaylist {
  segments: Segment[];
  initUrl?: string;
  totalDuration: number;
}

function parseAttributes(line: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    attrs[m[1]] = m[3] !== undefined ? m[3] : m[2];
  }
  return attrs;
}

function resolveUrl(base: string, rel: string): string {
  return new URL(rel, base).toString();
}

function parseMaster(text: string, baseUrl: string): { variants: Variant[]; audio: AudioRendition[] } {
  const lines = text.split(/\r?\n/);
  const variants: Variant[] = [];
  const audio: AudioRendition[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('#EXT-X-MEDIA:')) {
      const attrs = parseAttributes(line);
      if (attrs['TYPE'] === 'AUDIO' && attrs['URI']) {
        audio.push({
          group: attrs['GROUP-ID'] || '',
          uri: resolveUrl(baseUrl, attrs['URI']),
          isDefault: attrs['DEFAULT'] === 'YES',
        });
      }
    } else if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const attrs = parseAttributes(line);
      let uri = '';
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j].trim();
        if (!next) continue;
        if (!next.startsWith('#')) { uri = next; break; }
      }
      if (!uri) continue;
      const resolution = attrs['RESOLUTION'] || '';
      const heightMatch = resolution.match(/x(\d+)/i);
      variants.push({
        url: resolveUrl(baseUrl, uri),
        bandwidth: Number(attrs['BANDWIDTH'] || 0),
        height: heightMatch ? parseInt(heightMatch[1], 10) : 0,
        audioGroup: attrs['AUDIO'],
      });
    }
  }
  return { variants, audio };
}

function parseMediaPlaylist(text: string, baseUrl: string): MediaPlaylist {
  const lines = text.split(/\r?\n/);
  const segments: Segment[] = [];
  let initUrl: string | undefined;
  let currentKey: KeyInfo | null = null;
  let pendingDuration = 0;
  let sequence = 0;
  let totalDuration = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
      sequence = parseInt(line.slice('#EXT-X-MEDIA-SEQUENCE:'.length), 10) || 0;
    } else if (line.startsWith('#EXT-X-KEY:')) {
      const attrs = parseAttributes(line);
      const method = (attrs['METHOD'] || 'NONE').toUpperCase();
      if (method === 'NONE') {
        currentKey = null;
      } else if (method === 'AES-128' && attrs['URI']) {
        let iv: Buffer | undefined;
        if (attrs['IV']) {
          const hex = attrs['IV'].replace(/^0x/i, '').padStart(32, '0').slice(-32);
          iv = Buffer.from(hex, 'hex');
        }
        currentKey = { uri: resolveUrl(baseUrl, attrs['URI']), iv };
      } else {
        throw new Error(`This HLS stream uses unsupported encryption (${method}).`);
      }
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const attrs = parseAttributes(line);
      if (attrs['URI']) initUrl = resolveUrl(baseUrl, attrs['URI']);
    } else if (line.startsWith('#EXTINF:')) {
      pendingDuration = parseFloat(line.slice('#EXTINF:'.length)) || 0;
    } else if (!line.startsWith('#')) {
      segments.push({
        url: resolveUrl(baseUrl, line),
        duration: pendingDuration,
        sequence,
        key: currentKey,
      });
      totalDuration += pendingDuration;
      pendingDuration = 0;
      sequence++;
    }
  }
  return { segments, initUrl, totalDuration };
}

function pickVariant(variants: Variant[], quality?: string): Variant | null {
  if (variants.length === 0) return null;
  const targetMatch = String(quality || '').match(/(\d{3,4})p/i);
  const target = targetMatch ? parseInt(targetMatch[1], 10) : 0;
  if (target > 0) {
    const withHeight = variants.filter((v) => v.height > 0);
    if (withHeight.length > 0) {
      return withHeight.reduce((best, v) =>
        Math.abs(v.height - target) < Math.abs(best.height - target) ? v : best,
      );
    }
  }
  return variants.reduce((best, v) => (v.bandwidth > best.bandwidth ? v : best));
}

async function fetchWithTimeout(url: string, headers: Record<string, string>, signal: AbortSignal, timeoutMs = 30000): Promise<Response> {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  if (signal.aborted) throw new Error('Aborted');
  signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctl.signal });
    if (signal.aborted) throw new Error('Aborted');
    return res;
  } catch (e: any) {
    if (signal.aborted) throw new Error('Aborted');
    if (ctl.signal.aborted) throw new Error('The connection timed out.');
    throw e;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

async function fetchText(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<string> {
  const res = await fetchWithTimeout(url, headers, signal);
  if (!res.ok) throw new Error(`HTTP ${res.status} for playlist`);
  return res.text();
}

async function fetchBufferWithRetry(url: string, headers: Record<string, string>, signal: AbortSignal, attempts = 3): Promise<Buffer> {
  let lastError: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetchWithTimeout(url, headers, signal);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e: any) {
      lastError = e;
      if (signal.aborted) throw new Error('Aborted');
      if (i < attempts) await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
  throw lastError || new Error('Segment download failed');
}

function sequenceIv(sequence: number): Buffer {
  const iv = Buffer.alloc(16);
  iv.writeUInt32BE(Math.floor(sequence / 0x100000000), 8);
  iv.writeUInt32BE(sequence >>> 0, 12);
  return iv;
}

async function writeBuffer(stream: fs.WriteStream, buf: Buffer): Promise<void> {
  if (!stream.write(buf)) {
    await new Promise<void>((resolve, reject) => {
      const onDrain = () => { stream.off('error', onError); resolve(); };
      const onError = (err: Error) => { stream.off('drain', onDrain); reject(err); };
      stream.once('drain', onDrain);
      stream.once('error', onError);
    });
  }
}

async function downloadPlaylist(
  playlist: MediaPlaylist,
  headers: Record<string, string>,
  signal: AbortSignal,
  destPath: string,
  onBytes: (n: number) => void,
): Promise<number> {
  try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
  const stream = fs.createWriteStream(destPath, { flags: 'w' });
  const keyCache = new Map<string, Buffer>();
  let written = 0;
  try {
    if (playlist.initUrl) {
      const init = await fetchBufferWithRetry(playlist.initUrl, headers, signal);
      await writeBuffer(stream, init);
      written += init.length;
      onBytes(init.length);
    }
    // MPEG-TS segments are converted to fMP4 in memory before writing.
    const transmuxer = playlist.initUrl ? null : new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: true });
    let initWritten = !!playlist.initUrl;
    let sinkInit: Buffer | null = null;
    let sinkData: Buffer[] = [];
    if (transmuxer) {
      transmuxer.on('data', (out: any) => {
        if (out?.initSegment?.length) {
          sinkInit = Buffer.from(out.initSegment.buffer, out.initSegment.byteOffset, out.initSegment.byteLength);
        }
        if (out?.data?.length) {
          sinkData.push(Buffer.from(out.data.buffer, out.data.byteOffset, out.data.byteLength));
        }
      });
    }
    for (const seg of playlist.segments) {
      if (signal.aborted) throw new Error('Aborted');
      let buf = await fetchBufferWithRetry(seg.url, headers, signal);
      if (seg.key) {
        let key = keyCache.get(seg.key.uri);
        if (!key) {
          key = await fetchBufferWithRetry(seg.key.uri, headers, signal);
          keyCache.set(seg.key.uri, key);
        }
        const iv = seg.key.iv || sequenceIv(seg.sequence);
        const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
        buf = Buffer.concat([decipher.update(buf), decipher.final()]);
      }
      if (transmuxer) {
        sinkInit = null;
        sinkData = [];
        transmuxer.push(new Uint8Array(buf));
        transmuxer.flush();
        const initOut = sinkInit as Buffer | null;
        if (initOut && !initWritten) {
          await writeBuffer(stream, initOut);
          written += initOut.length;
          initWritten = true;
        }
        for (const out of sinkData) {
          await writeBuffer(stream, out);
          written += out.length;
        }
      } else {
        await writeBuffer(stream, buf);
        written += buf.length;
      }
      onBytes(buf.length);
    }
    stream.end();
    await new Promise<void>((resolve, reject) => {
      stream.once('finish', () => resolve());
      stream.once('error', reject);
    });
    return written;
  } catch (e) {
    try { stream.destroy(); } catch {}
    try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
    throw e;
  }
}

async function remuxLocal(ffmpeg: string, videoPath: string, audioPath: string | null, isFmp4: boolean, outputPath: string, signal: AbortSignal): Promise<void> {
  try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-i', videoPath];
  if (audioPath) {
    args.push('-i', audioPath, '-map', '0:v:0?', '-map', '1:a:0?');
  }
  args.push('-c', 'copy');
  if (!isFmp4) args.push('-bsf:a', 'aac_adtstoasc');
  args.push('-movflags', '+faststart', '-f', 'mp4', outputPath);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpeg, args, { windowsHide: true });
    let stderr = '';
    let settled = false;
    const onAbort = () => { try { child.kill('SIGKILL'); } catch {} };
    signal.addEventListener('abort', onAbort, { once: true });
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      fn();
    };
    child.stderr.on('data', (d) => { stderr = (stderr + String(d)).slice(-2000); });
    child.on('error', (err) => done(() => reject(new Error(`Could not start the video converter: ${err.message}`))));
    child.on('close', (code, sig) => {
      if (signal.aborted) return done(() => reject(new Error('Aborted')));
      if (code === 0) return done(resolve);
      const reason = stderr.trim().split(/\r?\n/).slice(-2).join(' ') || `exit code ${code ?? sig}`;
      done(() => reject(new Error(`Could not join the video: ${reason}`)));
    });
  });
}

/**
 * Download an HLS stream (.m3u8) and save it as one playable MP4 file.
 * Segments are fetched in order, decrypted if needed, then joined with ffmpeg.
 */
export async function downloadHlsStream(opts: HlsDownloadOptions): Promise<HlsProgress> {
  const { url, headers = {}, quality, signal, ffmpegPath, outputPath, onProgress } = opts;
  const cleanHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'range' || v == null || String(v).length === 0) continue;
    cleanHeaders[k] = String(v);
  }

  let playlistUrl = url;
  let playlistText = await fetchText(url, cleanHeaders, signal);
  if (!playlistText.includes('#EXTM3U')) throw new Error('The stream link did not return an HLS playlist.');
  let videoBitrate = 0;
  let audioPlaylistUrl: string | null = null;

  if (playlistText.includes('#EXT-X-STREAM-INF')) {
    const { variants, audio } = parseMaster(playlistText, url);
    const chosen = pickVariant(variants, quality);
    if (!chosen) throw new Error('The HLS playlist has no playable video stream.');
    playlistUrl = chosen.url;
    videoBitrate = chosen.bandwidth;
    if (chosen.audioGroup) {
      const inGroup = audio.filter((a) => a.group === chosen.audioGroup);
      const picked = inGroup.find((a) => a.isDefault) || inGroup[0];
      if (picked) audioPlaylistUrl = picked.uri;
    }
    playlistText = await fetchText(playlistUrl, cleanHeaders, signal);
  }

  const videoPlaylist = parseMediaPlaylist(playlistText, playlistUrl);
  if (videoPlaylist.segments.length === 0) throw new Error('The HLS playlist has no video segments.');
  const audioPlaylist = audioPlaylistUrl ? parseMediaPlaylist(await fetchText(audioPlaylistUrl, cleanHeaders, signal), audioPlaylistUrl) : null;

  const estimate = Math.round(
    (videoBitrate > 0 ? (videoBitrate / 8) * videoPlaylist.totalDuration : 0) +
    (audioPlaylist ? (128000 / 8) * audioPlaylist.totalDuration : 0),
  );

  const baseTmp = outputPath + '.hls';
  // Both native fMP4 playlists and converted TS playlists produce an fMP4 temp file.
  const videoPath = baseTmp + '.video.mp4';
  const audioPath = audioPlaylist ? baseTmp + '.audio.mp4' : null;

  let downloaded = 0;
  let lastBytes = 0;
  let lastTime = Date.now();
  let lastEmit = 0;
  const report = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 400) return;
    lastEmit = now;
    const dt = (now - lastTime) / 1000;
    let speed = 0;
    if (dt >= 0.4) {
      speed = Math.max(0, (downloaded - lastBytes) / dt / (1024 * 1024));
      lastBytes = downloaded;
      lastTime = now;
    }
    const eta = estimate > 0 && speed > 0 ? Math.max(0, (estimate - downloaded) / (speed * 1024 * 1024)) : 0;
    onProgress?.({ downloadedBytes: downloaded, totalBytes: estimate, speedMBps: speed, eta });
  };
  const onBytes = (n: number) => {
    downloaded += n;
    report(false);
  };

  report(true);
  try {
    await downloadPlaylist(videoPlaylist, cleanHeaders, signal, videoPath, onBytes);
    if (audioPlaylist && audioPath) {
      await downloadPlaylist(audioPlaylist, cleanHeaders, signal, audioPath, onBytes);
    }
    report(true);

    if (!ffmpegPath) {
      if (!audioPlaylist) {
        if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
        fs.renameSync(videoPath, outputPath);
      } else {
        throw new Error('The video converter is missing from this build. Please install the latest version.');
      }
    } else {
      // Both temp inputs are fMP4, so no ADTS-to-ASC bitstream filter is needed.
      await remuxLocal(ffmpegPath, videoPath, audioPath, true, outputPath, signal);
    }
    return { downloadedBytes: downloaded, totalBytes: estimate, speedMBps: 0, eta: 0 };
  } finally {
    for (const p of [videoPath, audioPath].filter(Boolean) as string[]) {
      try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch {}
    }
  }
}
