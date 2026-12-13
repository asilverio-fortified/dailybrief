// Scripture lookup over the bundled public-domain translations.

export interface Bible {
  id: string;
  name: string;
  language: string;
  /** books[book][chapter][verse] */
  books: string[][][];
}

export interface TranslationInfo {
  id: string;
  name: string;
  abbr: string;
  language: 'en' | 'es';
}

export const TRANSLATIONS: TranslationInfo[] = [
  { id: 'kjv', name: 'King James Version', abbr: 'KJV', language: 'en' },
  { id: 'asv', name: 'American Standard Version', abbr: 'ASV', language: 'en' },
  { id: 'rv1909', name: 'Reina-Valera 1909', abbr: 'RV1909', language: 'es' },
];

// [English name, Spanish name, ...aliases]
const BOOKS: string[][] = [
  ['Genesis', 'Génesis', 'gen', 'gn'], ['Exodus', 'Éxodo', 'ex', 'exod'], ['Leviticus', 'Levítico', 'lev', 'lv'],
  ['Numbers', 'Números', 'num', 'nm'], ['Deuteronomy', 'Deuteronomio', 'deut', 'dt'], ['Joshua', 'Josué', 'josh', 'jos'],
  ['Judges', 'Jueces', 'judg', 'jdg', 'jue'], ['Ruth', 'Rut', 'ru'], ['1 Samuel', '1 Samuel', '1sam', '1sa', '1sm'],
  ['2 Samuel', '2 Samuel', '2sam', '2sa', '2sm'], ['1 Kings', '1 Reyes', '1kgs', '1ki', '1re'],
  ['2 Kings', '2 Reyes', '2kgs', '2ki', '2re'], ['1 Chronicles', '1 Crónicas', '1chr', '1ch', '1cr'],
  ['2 Chronicles', '2 Crónicas', '2chr', '2ch', '2cr'], ['Ezra', 'Esdras', 'ezr', 'esd'], ['Nehemiah', 'Nehemías', 'neh'],
  ['Esther', 'Ester', 'esth', 'est'], ['Job', 'Job', 'jb'], ['Psalms', 'Salmos', 'psalm', 'ps', 'psa', 'sal', 'salmo'],
  ['Proverbs', 'Proverbios', 'prov', 'pr', 'prv'], ['Ecclesiastes', 'Eclesiastés', 'eccl', 'ecc', 'ec', 'qoh'],
  ['Song of Solomon', 'Cantares', 'song', 'sos', 'songofsongs', 'cant', 'canticles'], ['Isaiah', 'Isaías', 'isa', 'is'],
  ['Jeremiah', 'Jeremías', 'jer'], ['Lamentations', 'Lamentaciones', 'lam'], ['Ezekiel', 'Ezequiel', 'ezek', 'eze', 'ez'],
  ['Daniel', 'Daniel', 'dan', 'dn'], ['Hosea', 'Oseas', 'hos', 'os'], ['Joel', 'Joel', 'jl'], ['Amos', 'Amós', 'am'],
  ['Obadiah', 'Abdías', 'obad', 'ob', 'abd'], ['Jonah', 'Jonás', 'jon'], ['Micah', 'Miqueas', 'mic', 'miq'],
  ['Nahum', 'Nahúm', 'nah', 'na'], ['Habakkuk', 'Habacuc', 'hab'], ['Zephaniah', 'Sofonías', 'zeph', 'zep', 'sof'],
  ['Haggai', 'Hageo', 'hag'], ['Zechariah', 'Zacarías', 'zech', 'zec', 'zac'], ['Malachi', 'Malaquías', 'mal'],
  ['Matthew', 'Mateo', 'matt', 'mt', 'mat'], ['Mark', 'Marcos', 'mk', 'mrk', 'mar'], ['Luke', 'Lucas', 'lk', 'luk', 'luc'],
  ['John', 'Juan', 'jn', 'jhn', 'joh'], ['Acts', 'Hechos', 'ac', 'act', 'hch'], ['Romans', 'Romanos', 'rom', 'rm', 'ro'],
  ['1 Corinthians', '1 Corintios', '1cor', '1co'], ['2 Corinthians', '2 Corintios', '2cor', '2co'],
  ['Galatians', 'Gálatas', 'gal', 'ga'], ['Ephesians', 'Efesios', 'eph', 'ef'], ['Philippians', 'Filipenses', 'phil', 'php', 'fil'],
  ['Colossians', 'Colosenses', 'col'], ['1 Thessalonians', '1 Tesalonicenses', '1thess', '1th', '1ts'],
  ['2 Thessalonians', '2 Tesalonicenses', '2thess', '2th', '2ts'], ['1 Timothy', '1 Timoteo', '1tim', '1ti'],
  ['2 Timothy', '2 Timoteo', '2tim', '2ti'], ['Titus', 'Tito', 'tit'], ['Philemon', 'Filemón', 'phlm', 'phm', 'flm'],
  ['Hebrews', 'Hebreos', 'heb'], ['James', 'Santiago', 'jas', 'jm', 'stg'], ['1 Peter', '1 Pedro', '1pet', '1pe', '1pt'],
  ['2 Peter', '2 Pedro', '2pet', '2pe', '2pt'], ['1 John', '1 Juan', '1jn', '1jo', '1jhn'],
  ['2 John', '2 Juan', '2jn', '2jo', '2jhn'], ['3 John', '3 Juan', '3jn', '3jo', '3jhn'], ['Jude', 'Judas', 'jud'],
  ['Revelation', 'Apocalipsis', 'rev', 'rv', 'apoc', 'ap', 'revelations'],
];

export const BOOK_COUNT = BOOKS.length;

export function bookName(book: number, language: string = 'en'): string {
  return BOOKS[book][language === 'es' ? 1 : 0];
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/^(first|1st|i)\s+(?=[a-z])/, '1')
    .replace(/^(second|2nd|ii)\s+(?=[a-z])/, '2')
    .replace(/^(third|3rd|iii)\s+(?=[a-z])/, '3')
    .replace(/[\s.]/g, '');
}

const BOOK_KEYS: string[][] = BOOKS.map((names) => [...new Set(names.map(norm))]);

/** Resolve a typed book name/abbreviation to its index, or -1. */
export function findBook(query: string): number {
  const q = norm(query);
  if (!q) return -1;
  // exact name or alias
  for (let i = 0; i < BOOK_KEYS.length; i++) if (BOOK_KEYS[i].includes(q)) return i;
  // unambiguous-enough prefix: first book (canonical order) whose full name starts with the query
  for (let i = 0; i < BOOK_KEYS.length; i++) {
    if (BOOK_KEYS[i][0].startsWith(q) || BOOK_KEYS[i][1].startsWith(q)) return i;
  }
  return -1;
}

export interface Reference {
  book: number;
  chapter: number; // 1-based
  verse: number | null; // 1-based; null = whole chapter
  endChapter: number;
  endVerse: number | null; // null = to end of endChapter
}

/**
 * Parses references such as "John 3:16", "jn 3.16-18", "Ps 23",
 * "1 Cor 13:4-7", "Genesis 1:1-2:3", "Romans 8".
 */
export function parseReference(input: string): Reference | null {
  const m = input
    .trim()
    .replace(/[–—]/g, '-')
    .match(/^(.+?)\s*(\d+)(?:\s*[:.]\s*(\d+))?(?:\s*-\s*(\d+)(?:\s*[:.]\s*(\d+))?)?\s*$/);
  if (!m) return null;
  const book = findBook(m[1]);
  if (book < 0) return null;
  const chapter = Number(m[2]);
  const verse = m[3] ? Number(m[3]) : null;
  let endChapter = chapter;
  let endVerse: number | null = verse;
  if (m[4]) {
    if (m[5]) {
      endChapter = Number(m[4]);
      endVerse = Number(m[5]);
    } else if (verse === null) {
      endChapter = Number(m[4]); // "Psalm 23-24"
      endVerse = null;
    } else {
      endVerse = Number(m[4]); // "John 3:16-18"
    }
  }
  if (chapter < 1 || endChapter < chapter) return null;
  if (endChapter === chapter && verse !== null && endVerse !== null && endVerse < verse) return null;
  return { book, chapter, verse, endChapter, endVerse };
}

export interface Verse {
  book: number;
  chapter: number;
  verse: number;
  text: string;
}

export function getVerses(bible: Bible, ref: Reference): Verse[] {
  const chapters = bible.books[ref.book];
  if (!chapters) return [];
  const out: Verse[] = [];
  for (let c = ref.chapter; c <= ref.endChapter; c++) {
    const verses = chapters[c - 1];
    if (!verses) break;
    const from = c === ref.chapter && ref.verse !== null ? ref.verse : 1;
    const to = c === ref.endChapter && ref.endVerse !== null ? ref.endVerse : verses.length;
    for (let v = from; v <= Math.min(to, verses.length); v++) {
      out.push({ book: ref.book, chapter: c, verse: v, text: verses[v - 1] });
    }
  }
  return out;
}

export function formatReference(verses: Verse[], language = 'en'): string {
  if (!verses.length) return '';
  const a = verses[0];
  const b = verses[verses.length - 1];
  const name = bookName(a.book, language);
  if (a.chapter === b.chapter) {
    return a.verse === b.verse ? `${name} ${a.chapter}:${a.verse}` : `${name} ${a.chapter}:${a.verse}-${b.verse}`;
  }
  return `${name} ${a.chapter}:${a.verse}-${b.chapter}:${b.verse}`;
}

export interface ScriptureSlide {
  text: string;
  reference: string;
}

/** Groups verses into slides, keeping each slide under a comfortable length. */
export function buildScriptureSlides(
  verses: Verse[],
  opts: { versesPerSlide: number; maxChars: number; verseNumbers: boolean; language?: string },
): ScriptureSlide[] {
  const slides: ScriptureSlide[] = [];
  let bucket: Verse[] = [];
  let chars = 0;
  const flush = () => {
    if (!bucket.length) return;
    const text = bucket.map((v) => (opts.verseNumbers ? `${v.verse} ${v.text}` : v.text)).join(' ');
    slides.push({ text, reference: formatReference(bucket, opts.language) });
    bucket = [];
    chars = 0;
  };
  for (const v of verses) {
    if (bucket.length && (bucket.length >= opts.versesPerSlide || chars + v.text.length > opts.maxChars)) flush();
    bucket.push(v);
    chars += v.text.length;
  }
  flush();
  return slides;
}

const cache = new Map<string, Promise<Bible>>();

export function loadBible(id: string): Promise<Bible> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}bibles/${id}.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not load translation "${id}"`);
      return r.json() as Promise<Bible>;
    });
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

/** Simple full-text search; returns the first `limit` verses containing every word. */
export function searchBible(bible: Bible, query: string, limit = 60): Verse[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const out: Verse[] = [];
  for (let b = 0; b < bible.books.length; b++) {
    const chapters = bible.books[b];
    for (let c = 0; c < chapters.length; c++) {
      const verses = chapters[c];
      for (let v = 0; v < verses.length; v++) {
        const lower = verses[v].toLowerCase();
        if (words.every((w) => lower.includes(w))) {
          out.push({ book: b, chapter: c + 1, verse: v + 1, text: verses[v] });
          if (out.length >= limit) return out;
        }
      }
    }
  }
  return out;
}
