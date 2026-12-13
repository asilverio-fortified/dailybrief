// ChordPro (.cho, .chopro, .chordpro, .pro text files, OnSong-style): lyrics
// with [chords] inline and {directives}. We keep the words.
import { parseLabel } from '../songParser';
import { ImportError, type ImportedGroup, type ImportedPresentation } from './types';

const START: Record<string, string> = {
  start_of_chorus: 'Chorus', soc: 'Chorus', start_of_verse: 'Verse', sov: 'Verse',
  start_of_bridge: 'Bridge', sob: 'Bridge',
};
const SKIP_BLOCK = /^(start_of_tab|sot|start_of_grid|sog|start_of_abc|start_of_ly)$/;
const END_SKIP = /^(end_of_tab|eot|end_of_grid|eog|end_of_abc|end_of_ly)$/;

export function looksLikeChordPro(text: string): boolean {
  return /^\s*\{\s*(title|t|subtitle|st|artist|start_of_\w+|so[cvb]|comment|c|key|ccli)\b[^}]*\}/im.test(text);
}

export function parseChordPro(text: string, fallbackTitle: string): ImportedPresentation {
  const lines = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  let author = '';
  let copyright = '';
  let songNumber = '';
  const groups: ImportedGroup[] = [];
  let current: ImportedGroup | null = null;
  let block: string[] = [];
  let skipping = false;
  const counts: Record<string, number> = {};

  const flush = () => {
    if (block.length) {
      current ??= open('Verse');
      current.slides.push({ text: block.join('\n') });
      block = [];
    }
  };
  function open(name: string, numbered = true): ImportedGroup {
    let label = name;
    if (numbered && !/\d/.test(name) && /^(verse|bridge)$/i.test(name)) {
      counts[name] = (counts[name] ?? 0) + 1;
      label = `${name} ${counts[name]}`;
    }
    // A repeated chorus is the same group, not a second copy.
    const existing = groups.find((g) => g.name === label && /chorus/i.test(label));
    const g = existing ?? { name: label, slides: [] };
    if (!existing) groups.push(g);
    return g;
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('#')) continue;
    const d = /^\{\s*([^:}\s]+)\s*:?\s*([^}]*)\}$/.exec(line);
    if (d) {
      const name = d[1].toLowerCase();
      const value = d[2].trim();
      if (SKIP_BLOCK.test(name)) skipping = true;
      else if (END_SKIP.test(name)) skipping = false;
      else if (name === 'title' || name === 't') title ||= value;
      else if (name === 'artist' || name === 'composer' || name === 'lyricist' || name === 'subtitle' || name === 'st') author ||= value;
      else if (name === 'copyright') copyright ||= value;
      else if (name === 'ccli') songNumber ||= value;
      else if (START[name]) {
        flush();
        const repeat = current && /chorus/i.test(START[name]) && groups.some((g) => g.name === (value || 'Chorus') && g.slides.length);
        current = open(value || START[name]);
        // A chorus written out again adds nothing new.
        skipping = !!repeat;
      } else if (/^end_of_|^eo[cvb]$/.test(name)) {
        flush();
        current = null;
        skipping = false;
      } else if (name === 'comment' || name === 'c' || name === 'ci' || name === 'comment_italic') {
        const label = parseLabel(value.replace(/:$/, ''));
        if (label) {
          flush();
          current = open(label, false);
        }
      } else if (name === 'chorus') {
        flush();
        current = null; // "play the chorus here": order is for arrangements, not new slides
      }
      continue;
    }
    if (skipping) continue;
    const words = raw.replace(/\[[^\]]*\]/g, '').replace(/[ \t]+/g, ' ').trim();
    if (!words) {
      // A line that held only chords is not a break; an empty line is.
      if (!line) flush();
      continue;
    }
    const label = parseLabel(words);
    if (label) {
      flush();
      current = open(label, false);
      continue;
    }
    block.push(words);
  }
  flush();

  const filled = groups.filter((g) => g.slides.length);
  if (!filled.length) throw new ImportError('No lyrics were found in this file');
  return {
    title: title || fallbackTitle,
    category: 'song',
    groups: filled,
    ccli: { songNumber: songNumber || undefined, author: author || undefined, copyright: copyright || undefined },
  };
}
