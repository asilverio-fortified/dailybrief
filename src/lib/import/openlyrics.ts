// OpenLyrics (openlyrics.org) — the interchange format written by OpenLP,
// Quelea, FreeWorship and others.
import { byName, childrenByName, parseXml } from './xml';
import { ImportError, type ImportedGroup, type ImportedPresentation } from './types';

const SECTION: Record<string, string> = {
  v: 'Verse', c: 'Chorus', b: 'Bridge', p: 'Pre-Chorus', i: 'Intro', e: 'Ending', o: 'Other', t: 'Tag',
};

/** "v1" → "Verse 1", "c" → "Chorus", "b2a" → "Bridge 2a". */
export function sectionName(code: string): string {
  const m = /^([a-z])(\d*)([a-z]?)$/i.exec(code.trim());
  if (!m || !SECTION[m[1].toLowerCase()]) return code;
  return `${SECTION[m[1].toLowerCase()]}${m[2] ? ` ${m[2]}${m[3]}` : m[3] ? ` ${m[3].toUpperCase()}` : ''}`;
}

/** Text of a <lines> element: <br/> is a line break; chords and comments are dropped. */
function linesText(node: Node): string {
  let out = '';
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) out += (child.nodeValue ?? '').replace(/\s*\n\s*/g, ' ');
    else if (child.nodeType === 1) {
      const el = child as Element;
      if (el.localName === 'br') out += '\n';
      else if (el.localName === 'chord') out += linesText(el); // OpenLyrics 0.9 wraps the sung text
      else if (el.localName !== 'comment') out += linesText(el);
    }
  }
  return out;
}

const tidy = (s: string) => s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').trim();

export function parseOpenLyrics(xml: string, fallbackTitle: string): ImportedPresentation {
  const doc = parseXml(xml);
  const root = doc.documentElement;
  if (root.localName !== 'song') throw new ImportError('This is not an OpenLyrics song');

  const groups: ImportedGroup[] = [];
  for (const verse of byName(root, 'verse')) {
    const code = verse.getAttribute('name') ?? '';
    const name = sectionName(code);
    const slides = childrenByName(verse, 'lines').map((l) => ({ text: tidy(linesText(l)) })).filter((s) => s.text);
    if (!slides.length) continue;
    // A translation repeats the same verse name with another lang; keep the first.
    if (groups.some((g) => g.key === code)) continue;
    groups.push({ key: code, name, slides });
  }
  if (!groups.length) throw new ImportError('No lyrics were found in this song');

  const first = (name: string) => byName(root, name)[0]?.textContent?.trim() ?? '';
  const order = first('verseOrder').split(/\s+/).filter(Boolean);
  const authors = byName(root, 'author').map((a) => a.textContent?.trim() ?? '').filter(Boolean);
  const known = new Set(groups.map((g) => g.key));
  const usable = order.filter((k) => known.has(k));
  return {
    title: first('title') || fallbackTitle,
    category: 'song',
    groups,
    arrangements: usable.length && usable.join(' ') !== groups.map((g) => g.key).join(' ')
      ? [{ name: 'Song order', groupKeys: usable, selected: true }]
      : [],
    ccli: {
      songNumber: first('ccliNo') || undefined,
      author: authors.join(', ') || undefined,
      copyright: first('copyright') || undefined,
    },
  };
}
