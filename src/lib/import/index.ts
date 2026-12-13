// Bringing libraries over from other programs. Each reader turns a file into
// an ImportedPresentation (words, sections, order, song details); this module
// picks the reader, and builds our presentations with the chosen theme.
import { unzipSync } from 'fflate';
import type { Arrangement, Group, Playlist, Presentation, Theme } from '../../types';
import { newPresentation } from '../presentation';
import { parseSong } from '../songParser';
import { assignHotkeys, colorForGroup, makeSlide, PALETTE, uid } from '../util';
import { looksLikeChordPro, parseChordPro } from './chordpro';
import { parseOpenLyrics } from './openlyrics';
import { parsePptx } from './pptx';
import { parsePro6 } from './propresenter6';
import { parsePro7, parsePro7Playlists } from './propresenter7';
import { looksLikeRtf, rtfToText } from './rtf';
import { looksLikeUsr, parseSongSelectUsr } from './songselect';
import { ImportError, type ImportedPlaylist, type ImportedPresentation } from './types';

export { ImportError } from './types';
export type { ImportedPlaylist, ImportedPresentation } from './types';

export interface SourceFile {
  name: string;
  bytes: Uint8Array;
}

export interface ImportOutcome {
  presentations: { source: string; format: string; data: ImportedPresentation }[];
  playlists: ImportedPlaylist[];
  /** Pictures, videos and audio found inside bundles. */
  media: SourceFile[];
  skipped: { name: string; reason: string }[];
}

/** File types the import dialog offers. */
export const IMPORT_ACCEPT =
  '.pro,.pro6,.pro5,.pro4,.probundle,.pro6x,.proplaylist,.pro6plx,.xml,.cho,.chopro,.chordpro,.crd,.onsong,.usr,.txt,.rtf,.pptx,.zip';

const MEDIA_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|mp4|m4v|mov|webm|mp3|wav|m4a|aac|ogg|flac)$/i;
const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  svg: 'image/svg+xml', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac',
};

export const mimeForName = (name: string): string => MIME[name.split('.').pop()!.toLowerCase()] ?? '';

const baseName = (name: string) => name.split(/[\\/]/).pop()!;
const stem = (name: string) => baseName(name).replace(/\.[^.]+$/, '');
const ext = (name: string) => (/\.([^.\\/]+)$/.exec(name)?.[1] ?? '').toLowerCase();

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\ufeff/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);

function fromPlainText(text: string, title: string): ImportedPresentation {
  const song = parseSong(text);
  if (!song.groups.length) throw new ImportError('No text was found in this file');
  return {
    title: song.title ?? title,
    category: 'song',
    groups: song.groups.map((g) => ({ name: g.name, slides: g.slides.map((t) => ({ text: t })) })),
    ccli: { songNumber: song.songNumber ?? undefined, author: song.author ?? undefined, copyright: song.copyright ?? undefined },
  };
}

function readText(name: string, bytes: Uint8Array): { format: string; data: ImportedPresentation } {
  const text = decodeText(bytes);
  const title = stem(name);
  if (/^\s*<\?xml|^\s*</.test(text)) {
    if (/<RVPresentationDocument[\s>]/.test(text)) return { format: 'ProPresenter', data: parsePro6(text, title) };
    if (/<song[\s>]/.test(text)) return { format: 'OpenLyrics', data: parseOpenLyrics(text, title) };
    throw new ImportError('This XML file is not a song or presentation we recognise');
  }
  if (looksLikeUsr(text)) return { format: 'SongSelect', data: parseSongSelectUsr(text, title) };
  if (looksLikeChordPro(text) || /^(cho|chopro|chordpro|crd|onsong)$/.test(ext(name))) {
    return { format: 'ChordPro', data: parseChordPro(text, title) };
  }
  if (looksLikeRtf(text)) return { format: 'Rich text', data: fromPlainText(rtfToText(text), title) };
  return { format: 'Text', data: fromPlainText(text, title) };
}

/** Printable share of a buffer's start — tells a text ".pro" (ChordPro) from a ProPresenter 7 document. */
function isMostlyText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 512);
  let odd = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0 || (b < 9) || (b > 13 && b < 32)) odd++;
  }
  return n > 0 && odd / n < 0.02;
}

function readOne(file: SourceFile, out: ImportOutcome, depth = 0): void {
  const { name, bytes } = file;
  const e = ext(name);
  if (!bytes.length) throw new ImportError('The file is empty');

  if (isZip(bytes)) {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(bytes);
    } catch {
      throw new ImportError('The archive could not be opened');
    }
    if (files['ppt/presentation.xml']) {
      out.presentations.push({ source: name, format: 'PowerPoint', data: parsePptx(files, stem(name)) });
      return;
    }
    if (depth > 1) throw new ImportError('Archives nested this deep are not read');
    let found = 0;
    for (const [path, data] of Object.entries(files)) {
      if (path.endsWith('/') || !data.length || /(^|\/)(__MACOSX\/|\._|\.DS_Store)/.test(path)) continue;
      const inner = baseName(path);
      if (MEDIA_EXT.test(inner)) {
        out.media.push({ name: inner, bytes: data });
        found++;
      } else if (inner === 'data' || /\.(proplaylist|pro6pl)$/i.test(inner)) {
        // A ProPresenter 7 playlist archive keeps its list in an entry called "data".
        try {
          out.playlists.push(...parsePro7Playlists(data));
          found++;
        } catch {
          /* not a playlist */
        }
      } else if (/\.(pro|pro6|pro5|pro4|xml|cho|chopro|chordpro|usr|txt|pptx|probundle)$/i.test(inner)) {
        try {
          readOne({ name: inner, bytes: data }, out, depth + 1);
          found++;
        } catch (err) {
          out.skipped.push({ name: inner, reason: (err as Error).message });
          found++;
        }
      }
    }
    if (!found) throw new ImportError('Nothing we can import was found in this archive');
    return;
  }

  if (MEDIA_EXT.test(name)) {
    out.media.push(file);
    return;
  }
  if (e === 'pro' && !isMostlyText(bytes)) {
    out.presentations.push({ source: name, format: 'ProPresenter 7', data: parsePro7(bytes, stem(name)) });
    return;
  }
  if (!isMostlyText(bytes)) throw new ImportError('This file type is not supported');
  out.presentations.push({ source: name, ...readText(name, bytes) });
}

/** Reads every file it can; problems are reported per file rather than stopping the batch. */
export function readImportFiles(files: SourceFile[]): ImportOutcome {
  const out: ImportOutcome = { presentations: [], playlists: [], media: [], skipped: [] };
  for (const file of files) {
    try {
      readOne(file, out);
    } catch (err) {
      out.skipped.push({
        name: file.name,
        reason: err instanceof ImportError ? err.message : 'The file could not be read (it may be damaged)',
      });
    }
  }
  for (const p of out.presentations) {
    p.data.groups = p.data.groups.filter((g) => g.slides.length);
  }
  const empty = out.presentations.filter((p) => !p.data.groups.length);
  out.presentations = out.presentations.filter((p) => p.data.groups.length);
  for (const p of empty) out.skipped.push({ name: p.source, reason: 'No slides were found' });
  return out;
}

export interface BuildOptions {
  theme: Theme | null;
  /** Re-split slides to this many lines; 0 keeps the slides as they were. */
  linesPerSlide?: number;
}

function resplit(texts: string[], per: number): string[] {
  if (per <= 0) return texts;
  const out: string[] = [];
  for (const text of texts) {
    const lines = text.split('\n');
    if (lines.length <= per) {
      out.push(text);
      continue;
    }
    for (let i = 0; i < lines.length; i += per) out.push(lines.slice(i, i + per).join('\n'));
    // Avoid a lonely last line where the slide before it can spare one.
    const last = out[out.length - 1].split('\n');
    const prev = out[out.length - 2]?.split('\n');
    if (last.length === 1 && prev && prev.length > 2 && lines.length > per) {
      last.unshift(prev.pop()!);
      out[out.length - 2] = prev.join('\n');
      out[out.length - 1] = last.join('\n');
    }
  }
  return out;
}

/** Builds one of our presentations from imported content, styled with the given theme. */
export function buildPresentation(src: ImportedPresentation, opts: BuildOptions): Presentation {
  const p = newPresentation(src.title.trim() || 'Untitled', opts.theme, src.category);
  const per = opts.linesPerSlide ?? 0;
  const idByKey = new Map<string, string>();
  const groups: Group[] = src.groups.map((g) => {
    const id = uid();
    if (g.key) idByKey.set(g.key, id);
    const slides = per > 0
      ? resplit(g.slides.map((s) => s.text), per).map((t) => makeSlide(t, opts.theme))
      : g.slides.map((s) => {
          const slide = makeSlide(s.text, opts.theme);
          slide.notes = s.notes ?? '';
          slide.enabled = s.enabled !== false;
          return slide;
        });
    if (per > 0) {
      // Notes cannot follow a re-split one to one; keep them on the first slide.
      const notes = g.slides.map((s) => s.notes).filter(Boolean).join('\n');
      if (notes && slides[0]) slides[0].notes = notes;
    }
    const known = colorForGroup(g.name);
    return { id, name: g.name, color: known !== '#64748b' ? known : (g.color ?? known), slides };
  });
  assignHotkeys(groups);
  p.groups = groups;

  const arrangements: Arrangement[] = [];
  for (const a of src.arrangements ?? []) {
    const groupIds = a.groupKeys.map((k) => idByKey.get(k)).filter((id): id is string => !!id);
    if (!groupIds.length) continue;
    const arr = { id: uid(), name: a.name, groupIds };
    arrangements.push(arr);
    if (a.selected) p.activeArrangementId = arr.id;
  }
  p.arrangements = arrangements;
  p.ccli = { ...src.ccli };
  return p;
}

export interface PlanOptions extends BuildOptions {
  /** Presentations already in the library. */
  existing: Presentation[];
  /** Leave out presentations whose title is already in the library. */
  skipExisting: boolean;
  makePlaylists: boolean;
}

export interface ImportPlan {
  presentations: Presentation[];
  playlists: Playlist[];
  /** Left out because the library already has that title. */
  duplicates: string[];
  /** Playlist entries whose presentation was neither imported nor in the library. */
  unmatched: string[];
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Decides what an import adds to the library — without touching it. */
export function planImport(outcome: ImportOutcome, opts: PlanOptions): ImportPlan {
  const byTitle = new Map<string, Presentation>();
  for (const p of opts.existing) byTitle.set(norm(p.title), p);
  const plan: ImportPlan = { presentations: [], playlists: [], duplicates: [], unmatched: [] };
  // Playlists refer to documents by file name, which need not match the title inside.
  const bySource = new Map<string, Presentation>();

  for (const item of outcome.presentations) {
    const key = norm(item.data.title);
    const already = byTitle.get(key);
    if (already && opts.skipExisting) {
      plan.duplicates.push(item.data.title);
      bySource.set(norm(stem(item.source)), already);
      continue;
    }
    const p = buildPresentation(item.data, opts);
    plan.presentations.push(p);
    bySource.set(norm(stem(item.source)), p);
    if (!already) byTitle.set(key, p);
  }

  if (opts.makePlaylists) {
    outcome.playlists.forEach((src, n) => {
      const playlist: Playlist = { id: uid(), name: src.name, items: [] };
      for (const item of src.items) {
        if ('header' in item) {
          playlist.items.push({ id: uid(), type: 'header', title: item.header, color: PALETTE[(n + playlist.items.length) % PALETTE.length] });
          continue;
        }
        const p = bySource.get(norm(item.presentation)) ?? byTitle.get(norm(item.presentation));
        if (p) playlist.items.push({ id: uid(), type: 'presentation', presentationId: p.id });
        else plan.unmatched.push(item.presentation);
      }
      if (playlist.items.some((i) => i.type === 'presentation')) plan.playlists.push(playlist);
    });
  }
  return plan;
}
