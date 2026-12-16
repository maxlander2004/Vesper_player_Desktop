export interface SubtitleSource {
  url: string;
  label?: string;
  lang?: string;
  language?: string;
  headers?: Record<string, string>;
}

export interface SubtitleLanguage {
  name: string;
  code: string; // ISO 639-2 code for MP4 metadata (eng, ara, ...)
}

// [names and codes, ISO 639-2 code]
const LANGUAGES: Array<[string, string, string]> = [
  ['english', 'en', 'eng'],
  ['arabic', 'ar', 'ara'],
  ['french', 'fr', 'fre'],
  ['spanish', 'es', 'spa'],
  ['german', 'de', 'ger'],
  ['italian', 'it', 'ita'],
  ['portuguese', 'pt', 'por'],
  ['russian', 'ru', 'rus'],
  ['japanese', 'ja', 'jpn'],
  ['korean', 'ko', 'kor'],
  ['hindi', 'hi', 'hin'],
  ['urdu', 'ur', 'urd'],
  ['turkish', 'tr', 'tur'],
  ['chinese', 'zh', 'chi'],
  ['dutch', 'nl', 'dut'],
  ['polish', 'pl', 'pol'],
  ['indonesian', 'id', 'ind'],
  ['thai', 'th', 'tha'],
  ['vietnamese', 'vi', 'vie'],
  ['swedish', 'sv', 'swe'],
  ['hebrew', 'he', 'heb'],
  ['persian', 'fa', 'per'],
  ['bengali', 'bn', 'ben'],
  ['tamil', 'ta', 'tam'],
  ['telugu', 'te', 'tel'],
  ['malayalam', 'ml', 'mal'],
  ['filipino', 'tl', 'fil'],
  ['tagalog', 'tl', 'tgl'],
  ['greek', 'el', 'gre'],
  ['romanian', 'ro', 'rum'],
  ['ukrainian', 'uk', 'ukr'],
  ['czech', 'cs', 'cze'],
  ['hungarian', 'hu', 'hun'],
  ['norwegian', 'no', 'nor'],
  ['danish', 'da', 'dan'],
  ['finnish', 'fi', 'fin'],
  ['malay', 'ms', 'may'],
  ['albanian', 'sq', 'alb'],
  ['serbian', 'sr', 'srp'],
  ['croatian', 'hr', 'hrv'],
  ['bulgarian', 'bg', 'bul'],
];

const LOOKUP = new Map<string, SubtitleLanguage>();
for (const [name, two, three] of LANGUAGES) {
  const entry: SubtitleLanguage = { name: name.charAt(0).toUpperCase() + name.slice(1), code: three };
  LOOKUP.set(name, entry);
  LOOKUP.set(two, entry);
  LOOKUP.set(three, entry);
}

function cleanToken(value: string): string {
  return value.toLowerCase().replace(/[_.]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Return a clear language name and an ISO 639-2 code for subtitle labels and MP4 metadata.
export function subtitleLanguage(sub: Partial<SubtitleSource>): SubtitleLanguage {
  const rawLabel = String(sub.label || '').trim();
  const rawCode = String(sub.lang || sub.language || '').trim();
  const candidates = [rawLabel, rawCode, ...rawLabel.split(/[\s\-–—/|()[\]]+/), ...rawCode.split(/[\s\-–—/|()[\]]+/)]
    .map(cleanToken)
    .filter(Boolean);
  for (const candidate of candidates) {
    const found = LOOKUP.get(candidate);
    if (found) return found;
  }
  if (rawLabel) {
    // Use a readable label when the language is unknown, for example "English SDH".
    const base = rawLabel.replace(/\.(srt|vtt|ass|ssa)$/i, '').trim();
    if (base) return { name: base.charAt(0).toUpperCase() + base.slice(1), code: 'und' };
  }
  if (rawCode) {
    const code = rawCode.toLowerCase().replace(/[^a-z]/g, '').slice(0, 3) || 'und';
    return { name: rawCode.toUpperCase(), code };
  }
  return { name: 'Subtitle', code: 'und' };
}

// Read subtitle links from any stream shape returned by a module.
export function extractSubtitles(stream: any): SubtitleSource[] {
  const raw = Array.isArray(stream?.subtitles) ? stream.subtitles : [];
  const out: SubtitleSource[] = [];
  const seen = new Set<string>();
  for (const s of raw) {
    if (!s) continue;
    const url = s.url || s.streamUrl || s.src || s.file || s.link;
    if (!url) continue;
    const label = s.label || s.name || s.title || s.lang || s.language || '';
    const key = `${String(url)}|${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      url: String(url),
      label: s.label || s.name || s.title || label || undefined,
      lang: s.lang || s.code || undefined,
      language: s.language || undefined,
      headers: s.headers,
    });
  }
  return out;
}

// Clear, unique labels such as "English", "Arabic" for the download dialog.
export function subtitleLabelList(stream: any): string[] {
  const used = new Map<string, number>();
  return extractSubtitles(stream).map((s) => {
    const base = subtitleLanguage(s).name;
    const count = (used.get(base) || 0) + 1;
    used.set(base, count);
    return count > 1 ? `${base} (${count})` : base;
  });
}
