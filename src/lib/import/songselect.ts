// CCLI SongSelect lyric files (.usr): an INI-style file whose Fields= and
// Words= lines hold the sections, separated by "/t", with "/n" for line breaks.
import { parseLabel } from '../songParser';
import { ImportError, type ImportedPresentation } from './types';

export function looksLikeUsr(text: string): boolean {
  return /^\[File\]/im.test(text) && /^Words=/im.test(text) && /^Fields=/im.test(text);
}

export function parseSongSelectUsr(text: string, fallbackTitle: string): ImportedPresentation {
  const values: Record<string, string> = {};
  for (const line of text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const m = /^([A-Za-z]+)=(.*)$/.exec(line);
    if (m) values[m[1].toLowerCase()] = m[2];
  }
  if (!values.words) throw new ImportError('No lyrics were found in this SongSelect file');

  const names = (values.fields ?? '').split('/t');
  const groups = values.words
    .split('/t')
    .map((block, i) => {
      // Parenthesised lines are repeat marks such as "(REPEAT)", not lyrics.
      const text = block.split('/n').map((l) => l.trim()).filter((l) => l && !/^\(.*\)$/.test(l)).join('\n');
      const name = parseLabel(names[i] ?? '') ?? (names[i]?.trim() || `Verse ${i + 1}`);
      return { name, slides: text ? [{ text }] : [] };
    })
    .filter((g) => g.slides.length);
  if (!groups.length) throw new ImportError('No lyrics were found in this SongSelect file');

  // The section header carries the CCLI song number: [S A1234567]
  const songNumber = /^\[S A(\d+)\]/m.exec(text)?.[1];
  return {
    title: values.title?.trim() || fallbackTitle,
    category: 'song',
    groups,
    ccli: {
      songNumber,
      author: values.author?.replace(/\s*\|\s*/g, ', ').trim() || undefined,
      copyright: values.copyright?.replace(/\s*\|\s*/g, '; ').trim() || undefined,
    },
  };
}
