import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildScriptureSlides, findBook, formatReference, getVerses, parseReference, searchBible, type Bible } from '../bible';

const kjv = JSON.parse(readFileSync('public/bibles/kjv.json', 'utf8')) as Bible;

describe('findBook', () => {
  it('resolves names, abbreviations, ordinals and Spanish names', () => {
    expect(findBook('John')).toBe(42);
    expect(findBook('jn')).toBe(42);
    expect(findBook('1 John')).toBe(61);
    expect(findBook('First Corinthians')).toBe(45);
    expect(findBook('Ps')).toBe(18);
    expect(findBook('Salmos')).toBe(18);
    expect(findBook('Apocalipsis')).toBe(65);
    expect(findBook('Philip')).toBe(49);
    expect(findBook('Hezekiah')).toBe(-1);
  });
});

describe('parseReference', () => {
  it('parses single verses, ranges, chapters and cross-chapter ranges', () => {
    expect(parseReference('John 3:16')).toEqual({ book: 42, chapter: 3, verse: 16, endChapter: 3, endVerse: 16 });
    expect(parseReference('jn 3.16-18')).toEqual({ book: 42, chapter: 3, verse: 16, endChapter: 3, endVerse: 18 });
    expect(parseReference('Psalm 23')).toEqual({ book: 18, chapter: 23, verse: null, endChapter: 23, endVerse: null });
    expect(parseReference('Gen 1:31-2:3')).toEqual({ book: 0, chapter: 1, verse: 31, endChapter: 2, endVerse: 3 });
    expect(parseReference('1 Cor 13:4–7')?.endVerse).toBe(7);
  });

  it('rejects text that is not a reference', () => {
    expect(parseReference('love one another')).toBeNull();
    expect(parseReference('John 3:18-16')).toBeNull();
    expect(parseReference('')).toBeNull();
  });
});

describe('lookup against the bundled KJV', () => {
  it('returns the right verses', () => {
    const verses = getVerses(kjv, parseReference('John 3:16-17')!);
    expect(verses).toHaveLength(2);
    expect(verses[0].text).toMatch(/^For God so loved the world/);
    expect(formatReference(verses)).toBe('John 3:16-17');
  });

  it('spans chapters and clamps past the end of a chapter', () => {
    const verses = getVerses(kjv, parseReference('Gen 1:31-2:3')!);
    expect(verses.map((v) => `${v.chapter}:${v.verse}`)).toEqual(['1:31', '2:1', '2:2', '2:3']);
    expect(formatReference(verses)).toBe('Genesis 1:31-2:3');
    expect(getVerses(kjv, parseReference('Psalm 23')!)).toHaveLength(6);
    expect(getVerses(kjv, parseReference('Psalm 23:5-99')!)).toHaveLength(2);
    expect(getVerses(kjv, parseReference('Jude 5:1')!)).toHaveLength(0);
  });

  it('groups verses into slides with their own references', () => {
    const verses = getVerses(kjv, parseReference('Psalm 23')!);
    const slides = buildScriptureSlides(verses, { versesPerSlide: 2, maxChars: 1000, verseNumbers: true });
    expect(slides).toHaveLength(3);
    expect(slides[0].reference).toBe('Psalms 23:1-2');
    expect(slides[0].text).toMatch(/^1 .* 2 /);
    // A tight character budget overrides verses-per-slide.
    expect(buildScriptureSlides(verses, { versesPerSlide: 4, maxChars: 60, verseNumbers: false })).toHaveLength(6);
  });

  it('searches by words', () => {
    const hits = searchBible(kjv, 'jesus wept');
    expect(hits.map((v) => formatReference([v]))).toContain('John 11:35');
    expect(hits.every((v) => /jesus/i.test(v.text) && /wept/i.test(v.text))).toBe(true);
    expect(searchBible(kjv, 'xyzzy')).toEqual([]);
  });
});
