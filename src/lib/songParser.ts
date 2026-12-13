// Turns pasted lyrics (plain text, labelled sections, or a CCLI SongSelect
// lyric export) into groups of slides, and back again for the Reflow editor.

export interface ParsedGroup {
  name: string;
  slides: string[];
}

export interface ParsedSong {
  title: string | null;
  author: string | null;
  copyright: string | null;
  songNumber: string | null;
  groups: ParsedGroup[];
}

export interface ParseOptions {
  /** Split blocks longer than this many lines into several slides. 0 = never. */
  linesPerSlide?: number;
  /** Treat a leading stand-alone line as the song title. */
  detectTitle?: boolean;
}

const SECTION_WORDS = [
  'verse', 'chorus', 'pre-chorus', 'pre chorus', 'prechorus', 'bridge', 'tag', 'intro', 'outro',
  'ending', 'interlude', 'refrain', 'instrumental', 'vamp', 'turnaround', 'hook', 'coda', 'blank',
  'misc', 'spoken', 'post-chorus', 'post chorus',
];

const LABEL_RE = new RegExp(
  `^[\\[(]?\\s*(${SECTION_WORDS.join('|')})\\s*(\\d+[a-z]?)?\\s*(?:\\(?x\\s*\\d+\\)?|\\(?\\d+\\s*x\\)?)?\\s*[\\])]?\\s*:?$`,
  'i',
);

const BRACKET_RE = /^\[([^\]]{1,40})\]$/;

function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** Returns the normalised section name if the line is a section label. */
export function parseLabel(line: string): string | null {
  const t = line.trim();
  if (!t) return null;
  const m = t.match(LABEL_RE);
  if (m) {
    let word = m[1].toLowerCase();
    if (word === 'pre chorus' || word === 'prechorus') word = 'pre-chorus';
    if (word === 'post chorus') word = 'post-chorus';
    const num = m[2] ? ` ${m[2]}` : '';
    return titleCase(word) + num;
  }
  // Anything in square brackets is an explicit label, e.g. "[Point 1]".
  const b = t.match(BRACKET_RE);
  if (b) return b[1].trim();
  return null;
}

const NOISE_RE = /^(for use solely|ccli licen[cs]e|www\.ccli\.com|all rights reserved|note: reproduction)/i;

function splitBlock(lines: string[], per: number): string[][] {
  if (per <= 0 || lines.length <= per) return [lines];
  const chunks: string[][] = [];
  for (let i = 0; i < lines.length; i += per) chunks.push(lines.slice(i, i + per));
  // Avoid a lonely single trailing line: pull one line down from the previous chunk.
  const last = chunks[chunks.length - 1];
  const prev = chunks[chunks.length - 2];
  if (chunks.length > 1 && last.length === 1 && prev.length > 2) {
    last.unshift(prev.pop()!);
  }
  return chunks;
}

export function parseSong(input: string, opts: ParseOptions = {}): ParsedSong {
  const { linesPerSlide = 0, detectTitle = true } = opts;
  const rawLines = input.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));

  const song: ParsedSong = { title: null, author: null, copyright: null, songNumber: null, groups: [] };

  // --- metadata footer (SongSelect style) ---------------------------------
  const lines: string[] = [];
  let inFooter = false;
  for (const line of rawLines) {
    const t = line.trim();
    const ccli = t.match(/^ccli song\s*#?\s*(\d+)/i);
    if (ccli) {
      song.songNumber = ccli[1];
      inFooter = true;
      continue;
    }
    if (/^(©|\(c\)|copyright\b)/i.test(t)) {
      song.copyright = t.replace(/^\(c\)/i, '©');
      inFooter = true;
      continue;
    }
    if (NOISE_RE.test(t)) continue;
    if (inFooter) {
      if (t && !song.author) song.author = t;
      continue;
    }
    lines.push(line);
  }

  // --- title ---------------------------------------------------------------
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start++;
  if (detectTitle && start < lines.length) {
    const first = lines[start].trim();
    const second = lines[start + 1]?.trim() ?? '';
    let k = start + 1;
    while (k < lines.length && !lines[k].trim()) k++;
    const nextIsLabel = k < lines.length && parseLabel(lines[k]) !== null;
    if (!parseLabel(first) && second === '' && nextIsLabel) {
      song.title = first;
      start = start + 1;
    }
  }

  // --- body ----------------------------------------------------------------
  const hasLabels = lines.slice(start).some((l) => parseLabel(l) !== null);
  let current: ParsedGroup | null = null;
  let block: string[] = [];
  let unlabelled = 0;

  const flushBlock = () => {
    if (!block.length) return;
    if (!current) {
      unlabelled++;
      current = { name: hasLabels ? 'Intro' : `Verse ${unlabelled}`, slides: [] };
      song.groups.push(current);
    }
    for (const chunk of splitBlock(block, linesPerSlide)) current.slides.push(chunk.join('\n'));
    block = [];
    if (!hasLabels) current = null; // every stanza is its own group
  };

  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const label = parseLabel(line);
    if (label !== null) {
      flushBlock();
      current = { name: label, slides: [] };
      song.groups.push(current);
      continue;
    }
    if (!line.trim()) {
      flushBlock();
      continue;
    }
    block.push(line.trim());
  }
  flushBlock();

  // Labelled-but-empty sections (e.g. "Instrumental") still get one blank slide.
  for (const g of song.groups) if (!g.slides.length) g.slides.push('');
  return song;
}

/** Inverse of parseSong for the Reflow editor. */
export function serializeSong(groups: ParsedGroup[]): string {
  return groups
    .map((g) => `[${g.name}]\n${g.slides.join('\n\n')}`)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}
