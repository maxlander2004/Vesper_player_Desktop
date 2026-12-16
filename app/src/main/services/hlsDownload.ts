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
  segmentsDone?: number;
  segmentsTotal?: number;
  quality?: string;
}

export interface StreamSizeProbe {
  bytes: number;
  duration: number;
}

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

function cleanStreamHeaders(headers: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'range' || v == null || String(v).length === 0) continue;
    out[k] = String(v);
  }
  if (!Object.keys(out).some((k) => k.toLowerCase() === 'user-agent')) out['User-Agent'] = DEFAULT_UA;
  if (!Object.keys(out).some((k) => k.toLowerCase() === 'accept')) out.Accept = '*/*';
  return out;
}

// Rough bitrate for a quality height. Used only when the playlist does not declare BANDWIDTH.
function bitrateForQuality(quality?: string, height?: number): number {
  const match = String(quality || '').match(/(\d{3,4})p/i);
  const h = height || (match ? parseInt(match[1], 10) : 0);
  const table: Array<[number, number]> = [
    [360, 800000], [480, 1400000], [720, 2800000], [1080, 5000000], [1440, 9000000], [2160, 16000000],
  ];
  if (h > 0) {
    return table.reduce((best, row) => (Math.abs(row[0] - h) < Math.abs(best[0] - h) ? row : best), table[0])[1];
  }
  return 2000000;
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

function heightForBitrate(bandwidth: number): number {
  if (!bandwidth || bandwidth <= 0) return 0;
  const table: Array<[number, number]> = [
    [360, 800000], [480, 1400000], [720, 2800000], [1080, 5000000], [1440, 9000000], [2160, 16000000],
  ];
  return table.reduce((best, row) =>
    Math.abs(row[1] - bandwidth) < Math.abs(best[1] - bandwidth) ? row : best,
  )[0];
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
    // The master playlist has no RESOLUTION. Use BANDWIDTH to match the requested quality
    // instead of picking the highest variant every time.
    const withBandwidth = variants.filter((v) => v.bandwidth > 0);
    if (withBandwidth.length > 0) {
      const targetBitrate = bitrateForQuality(quality, target);
      return withBandwidth.reduce((best, v) =>
        Math.abs(v.bandwidth - targetBitrate) < Math.abs(best.bandwidth - targetBitrate) ? v : best,
      );
    }
  }
  return variants.reduce((best, v) => (v.bandwidth > best.bandwidth ? v : best));
}

function variantQualityLabel(variant: Variant | null): string | undefined {
  if (!variant) return undefined;
  const height = variant.height > 0 ? variant.height : heightForBitrate(variant.bandwidth);
  return height > 0 ? `${height}p` : undefined;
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

async function fetchText(url: string, headers: Record<string, string>, signal: AbortSignal, attempts = 3): Promise<string> {
  let lastError: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetchWithTimeout(url, headers, signal);
      if (res.ok) return await res.text();
      const err = new Error(`HTTP ${res.status} for playlist`);
      try { await res.body?.cancel(); } catch {}
      // A 4xx answer will not get better by itself. Fail now so the link can be refreshed.
      if (res.status >= 400 && res.status < 500) throw Object.assign(err, { permanent: true });
      throw err;
    } catch (e: any) {
      lastError = e;
      if (signal.aborted) throw new Error('Aborted');
      if (e?.permanent || i === attempts) break;
      if (i < attempts) await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
  throw lastError || new Error('Playlist download failed');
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
  onSegment?: (duration: number) => void,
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
      onSegment?.(seg.duration || 0);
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
  const cleanHeaders = cleanStreamHeaders(headers);

  let playlistUrl = url;
  let playlistText = await fetchText(url, cleanHeaders, signal);
  if (!playlistText.includes('#EXTM3U')) throw new Error('The stream link did not return an HLS playlist.');
  let videoBitrate = 0;
  let chosenHeight = 0;
  let audioPlaylistUrl: string | null = null;
  let selectedQuality: string | undefined;

  if (playlistText.includes('#EXT-X-STREAM-INF')) {
    const { variants, audio } = parseMaster(playlistText, url);
    const chosen = pickVariant(variants, quality);
    if (!chosen) throw new Error('The HLS playlist has no playable video stream.');
    playlistUrl = chosen.url;
    videoBitrate = chosen.bandwidth;
    chosenHeight = chosen.height;
    selectedQuality = variantQualityLabel(chosen);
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

  const totalDuration = videoPlaylist.totalDuration + (audioPlaylist?.totalDuration || 0);
  const bitrate = videoBitrate > 0 ? videoBitrate : bitrateForQuality(quality, chosenHeight);
  let estimate = Math.round(
    (bitrate > 0 && videoPlaylist.totalDuration > 0 ? (bitrate / 8) * videoPlaylist.totalDuration : 0) +
    (audioPlaylist ? (128000 / 8) * audioPlaylist.totalDuration : 0),
  );
  const segmentsTotal = videoPlaylist.segments.length + (audioPlaylist?.segments.length || 0);
  let segmentsDone = 0;
  let processedDuration = 0;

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
    // Once some segments are done, use their real byte rate to make the total size estimate accurate.
    if (processedDuration > 0.2 && totalDuration > 0 && downloaded > 0) {
      const dynamic = Math.round(downloaded * (totalDuration / processedDuration));
      if (dynamic > 0) estimate = dynamic;
    }
    const eta = estimate > 0 && speed > 0 ? Math.max(0, (estimate - downloaded) / (speed * 1024 * 1024)) : 0;
    onProgress?.({ downloadedBytes: downloaded, totalBytes: estimate, speedMBps: speed, eta, segmentsDone, segmentsTotal, quality: selectedQuality });
  };
  const onBytes = (n: number) => {
    downloaded += n;
    report(false);
  };
  const onSegment = (duration: number) => {
    segmentsDone += 1;
    processedDuration += duration;
    report(false);
  };

  report(true);
  try {
    await downloadPlaylist(videoPlaylist, cleanHeaders, signal, videoPath, onBytes, onSegment);
    if (audioPlaylist && audioPath) {
      await downloadPlaylist(audioPlaylist, cleanHeaders, signal, audioPath, onBytes, onSegment);
    }
    segmentsDone = segmentsTotal;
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
    return { downloadedBytes: downloaded, totalBytes: estimate, speedMBps: 0, eta: 0, segmentsDone: segmentsTotal, segmentsTotal, quality: selectedQuality };
  } finally {
    for (const p of [videoPath, audioPath].filter(Boolean) as string[]) {
      try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch {}
    }
  }
}

async function probeHlsSize(url: string, headers: Record<string, string>, quality: string | undefined, signal: AbortSignal): Promise<StreamSizeProbe> {
  let playlistUrl = url;
  let bandwidth = 0;
  let height = 0;
  let audioUrl: string | null = null;
  let text = await fetchText(url, headers, signal, 1);
  if (!text.includes('#EXTM3U')) return { bytes: 0, duration: 0 };
  if (text.includes('#EXT-X-STREAM-INF')) {
    const { variants, audio } = parseMaster(text, url);
    const chosen = pickVariant(variants, quality);
    if (!chosen) return { bytes: 0, duration: 0 };
    playlistUrl = chosen.url;
    bandwidth = chosen.bandwidth;
    height = chosen.height;
    if (chosen.audioGroup) {
      const inGroup = audio.filter((a) => a.group === chosen.audioGroup);
      const picked = inGroup.find((a) => a.isDefault) || inGroup[0];
      if (picked) audioUrl = picked.uri;
    }
    text = await fetchText(playlistUrl, headers, signal, 1);
  }
  const media = parseMediaPlaylist(text, playlistUrl);
  if (media.segments.length === 0 || media.totalDuration <= 0) return { bytes: 0, duration: 0 };
  let audioDuration = 0;
  if (audioUrl) {
    try {
      const audioText = await fetchText(audioUrl, headers, signal, 1);
      audioDuration = parseMediaPlaylist(audioText, audioUrl).totalDuration;
    } catch {}
  }
  // Measure the first segment to get a close size when the playlist has no BANDWIDTH.
  let measuredBitrate = 0;
  const firstSegment = media.segments[0];
  if (firstSegment && firstSegment.duration > 0) {
    try {
      const segRes = await fetchWithTimeout(firstSegment.url, { ...headers, Range: 'bytes=0-0' }, signal, 10000);
      let segBytes = 0;
      const cr = segRes.headers.get('content-range') || '';
      const crMatch = cr.match(/\/(\d+)/);
      if (crMatch) segBytes = parseInt(crMatch[1], 10) || 0;
      if (!segBytes) {
        const len = segRes.headers.get('content-length');
        if (len) segBytes = parseInt(len, 10) || 0;
      }
      try { await segRes.body?.cancel(); } catch {}
      if (segRes.ok && segBytes > 0) measuredBitrate = (segBytes * 8) / firstSegment.duration;
    } catch {}
  }
  const videoBitrate = bandwidth > 0 ? bandwidth : (measuredBitrate > 0 ? measuredBitrate : bitrateForQuality(quality, height));
  const audioBitrate = audioDuration > 0 ? 128000 : 0;
  const bytes = Math.round((videoBitrate / 8) * media.totalDuration + (audioBitrate / 8) * audioDuration);
  return { bytes, duration: media.totalDuration + audioDuration };
}

/** Estimate the size of a stream in bytes without downloading the video. */
export async function probeStreamSize(opts: {
  url: string;
  headers?: Record<string, string>;
  quality?: string;
  signal?: AbortSignal;
}): Promise<StreamSizeProbe> {
  const { url, quality } = opts;
  if (!url) return { bytes: 0, duration: 0 };
  const headers = cleanStreamHeaders(opts.headers || {});
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  if (opts.signal) {
    if (opts.signal.aborted) return { bytes: 0, duration: 0 };
    opts.signal.addEventListener('abort', onAbort, { once: true });
  }
  const signal = ctl.signal;
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    if (/\.m3u8($|[?#])/i.test(url)) return await probeHlsSize(url, headers, quality, signal);
    // Direct file: ask for only one byte to read the total size from Content-Range.
    const res = await fetchWithTimeout(url, { ...headers, Range: 'bytes=0-0' }, signal, 20000);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const contentRange = res.headers.get('content-range') || '';
    const rangeMatch = contentRange.match(/\/(\d+)/);
    let bytes = rangeMatch ? parseInt(rangeMatch[1], 10) : 0;
    if (!bytes) {
      const len = res.headers.get('content-length');
      if (len) bytes = parseInt(len, 10) || 0;
    }
    const mpegurl = contentType.includes('mpegurl');
    try { await res.body?.cancel(); } catch {}
    if (!mpegurl && bytes > 0 && !contentType.includes('text/html')) return { bytes, duration: 0 };
    return await probeHlsSize(url, headers, quality, signal);
  } catch {
    return { bytes: 0, duration: 0 };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}
