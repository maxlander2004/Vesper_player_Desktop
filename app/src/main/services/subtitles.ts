import fs from 'node:fs';
import path from 'node:path';
import { writeFileSafe, safeUnlink, safeRename } from './fileUtils';
import { spawn } from 'node:child_process';
import { subtitleLanguage, type SubtitleSource } from '../../shared/subtitles';

export interface SavedSubtitle {
  path: string;
  label: string;
  code: string;
}

function safeLabel(label: string): string {
  return String(label || 'Subtitle')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'Subtitle';
}

function timestampToSrt(value: string): string {
  let v = value.trim();
  if (/^\d{2}:\d{2}\.\d{3}$/.test(v)) v = '00:' + v; // WebVTT may omit hours
  if (/^\d{1,2}:\d{2}\.\d{3}$/.test(v)) v = v.padStart(9, '0');
  return v.replace('.', ',');
}

// Convert WebVTT to SRT. External players load SRT reliably, and ffmpeg embeds it cleanly.
export function vttToSrt(input: string): string {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n{2,}/);
  const cues: string[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    if (lines.length === 0) continue;
    if (/^WEBVTT/i.test(lines[0])) {
      const rest = lines.slice(1).filter((l) => l.trim());
      if (rest.length === 0) continue;
      lines.splice(0, lines.length, ...rest);
    }
    if (/^(NOTE|STYLE|REGION)\b/i.test(lines[0])) continue;
    const timeIndex = lines.findIndex((l) => l.includes('-->'));
    if (timeIndex < 0) continue;
    const match = lines[timeIndex].match(/(\d{1,2}:)?\d{2}:\d{2}\.\d{3}\s*-->\s*(\d{1,2}:)?\d{2}:\d{2}\.\d{3}/);
    let timeLine = lines[timeIndex];
    if (match) {
      const parts = match[0].split('-->').map((p) => p.trim());
      timeLine = `${timestampToSrt(parts[0])} --> ${timestampToSrt(parts[1])}`;
    } else {
      timeLine = timeLine.replace(/,/g, '.').replace(/(\d{2}:\d{2}\.\d{3})/g, '00:$1');
    }
    const body = lines.slice(timeIndex + 1).filter((l) => !/^(NOTE|STYLE|REGION)\b/i.test(l));
    if (body.length === 0) continue;
    cues.push(`${cues.length + 1}\n${timeLine}\n${body.join('\n')}`);
  }
  return cues.join('\n\n') + (cues.length ? '\n' : '');
}

async function fetchSubtitleText(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<string> {
  let lastError: any;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers, signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e: any) {
      if (signal?.aborted) throw new Error('Aborted');
      lastError = e;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  throw lastError || new Error('Subtitle download failed');
}

// Save each subtitle next to the video with a clear language label:
// "Movie [720p].English.srt", "Movie [720p].Arabic.srt".
export async function downloadSubtitleFiles(opts: {
  subtitles: SubtitleSource[];
  baseHeaders?: Record<string, string>;
  baseUrl?: string;
  videoPath: string;
  signal?: AbortSignal;
}): Promise<{ files: SavedSubtitle[]; errors: string[] }> {
  const { subtitles, baseHeaders = {}, baseUrl, videoPath, signal } = opts;
  const dir = path.dirname(videoPath);
  const base = path.basename(videoPath).replace(/\.[^.]+$/, '');
  const files: SavedSubtitle[] = [];
  const errors: string[] = [];
  const usedLabels: string[] = [];

  for (const sub of subtitles) {
    try {
      if (!sub?.url) continue;
      const url = baseUrl ? new URL(sub.url, baseUrl).toString() : sub.url;
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries({ ...baseHeaders, ...(sub.headers || {}) })) {
        if (k.toLowerCase() === 'range' || v == null || String(v).length === 0) continue;
        headers[k] = String(v);
      }
      let text = (await fetchSubtitleText(url, headers, signal)).replace(/^\uFEFF/, '').trim();
      if (!text) throw new Error('The subtitle file is empty.');
      if (/^WEBVTT/i.test(text)) {
        text = vttToSrt(text).trim();
      } else if (!text.includes('-->')) {
        throw new Error('The link did not return a subtitle file.');
      }
      if (!text) throw new Error('The subtitle file has no readable cues.');

      const lang = subtitleLanguage(sub);
      let label = safeLabel(lang.name);
      let suffix = 2;
      while (usedLabels.includes(label)) label = `${safeLabel(lang.name)} (${suffix++})`;
      usedLabels.push(label);

      const dest = path.join(dir, `${base}.${label}.srt`);
      await writeFileSafe(dest, text + '\n', 'utf8');
      files.push({ path: dest, label, code: lang.code });
    } catch (e: any) {
      errors.push(String(e?.message || e));
    }
  }
  return { files, errors };
}

// Add subtitles inside the MP4 as selectable, labeled tracks (English, Arabic, ...).
export async function embedSubtitlesInVideo(opts: {
  ffmpegPath: string;
  videoPath: string;
  files: SavedSubtitle[];
  signal?: AbortSignal;
}): Promise<void> {
  const { ffmpegPath, videoPath, files, signal } = opts;
  if (files.length === 0) return;
  const tmp = videoPath + '.subembed.mp4';
  await safeUnlink(tmp).catch(() => {});

  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-i', videoPath];
  for (const file of files) args.push('-i', file.path);
  args.push('-map', '0:v?', '-map', '0:a?');
  files.forEach((_, i) => args.push('-map', `${i + 1}:0`));
  args.push('-c', 'copy', '-c:s', 'mov_text');
  files.forEach((file, i) => {
    args.push(`-metadata:s:s:${i}`, `language=${file.code}`);
    args.push(`-metadata:s:s:${i}`, `title=${file.label}`);
  });
  args.push('-movflags', '+faststart', '-f', 'mp4', tmp);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { windowsHide: true });
    let stderr = '';
    let settled = false;
    const onAbort = () => { try { child.kill('SIGKILL'); } catch {} };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      fn();
    };
    child.stderr.on('data', (d) => { stderr = (stderr + String(d)).slice(-2000); });
    child.on('error', (err) => done(() => reject(new Error(`Could not start the video converter: ${err.message}`))));
    child.on('close', (code, sig) => {
      if (signal?.aborted) return done(() => reject(new Error('Aborted')));
      if (code === 0) return done(resolve);
      const reason = stderr.trim().split(/\r?\n/).slice(-2).join(' ') || `exit code ${code ?? sig}`;
      done(() => reject(new Error(`Could not add subtitles to the video: ${reason}`)));
    });
  });

  try {
    if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) throw new Error('The subtitled video file was not created.');
    await safeUnlink(videoPath).catch(() => {});
    await safeRename(tmp, videoPath);
  } catch (e: any) {
    await safeUnlink(tmp).catch(() => {});
    throw new Error(`Could not save the subtitled video: ${e?.message || e}`);
  }
}
