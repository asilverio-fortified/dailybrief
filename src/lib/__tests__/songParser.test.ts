import { describe, expect, it } from 'vitest';
import { parseLabel, parseSong, serializeSong } from '../songParser';

describe('parseLabel', () => {
  it('recognises common section labels in several notations', () => {
    expect(parseLabel('Verse 1')).toBe('Verse 1');
    expect(parseLabel('[chorus]')).toBe('Chorus');
    expect(parseLabel('CHORUS 2:')).toBe('Chorus 2');
    expect(parseLabel('Pre Chorus')).toBe('Pre-Chorus');
    expect(parseLabel('(Bridge)')).toBe('Bridge');
    expect(parseLabel('Chorus (x2)')).toBe('Chorus');
    expect(parseLabel('[Point 1]')).toBe('Point 1');
  });

  it('does not mistake lyrics for labels', () => {
    expect(parseLabel('Verse by verse we sing')).toBeNull();
    expect(parseLabel('Bridge over troubled water')).toBeNull();
    expect(parseLabel('')).toBeNull();
  });
});

describe('parseSong', () => {
  it('splits labelled sections into groups and blank lines into slides', () => {
    const song = parseSong('Verse 1\nA\nB\n\nC\nD\n\nChorus\nE\nF\n');
    expect(song.groups).toEqual([
      { name: 'Verse 1', slides: ['A\nB', 'C\nD'] },
      { name: 'Chorus', slides: ['E\nF'] },
    ]);
  });

  it('detects a title line and SongSelect-style footer metadata', () => {
    const song = parseSong(
      'How Great\n\nVerse 1\nLine\n\nCCLI Song # 4348399\nSome Author | Other Author\n© 2004 Publisher\nFor use solely with the SongSelect Terms of Use.\nCCLI License # 123',
    );
    expect(song.title).toBe('How Great');
    expect(song.songNumber).toBe('4348399');
    expect(song.author).toBe('Some Author | Other Author');
    expect(song.copyright).toBe('© 2004 Publisher');
    expect(song.groups).toEqual([{ name: 'Verse 1', slides: ['Line'] }]);
  });

  it('turns unlabelled stanzas into numbered verses', () => {
    const song = parseSong('one\ntwo\n\nthree\nfour');
    expect(song.title).toBeNull();
    expect(song.groups.map((g) => g.name)).toEqual(['Verse 1', 'Verse 2']);
  });

  it('honours lines-per-slide without leaving a lonely last line', () => {
    const two = parseSong('Verse 1\na\nb\nc\nd', { linesPerSlide: 2 });
    expect(two.groups[0].slides).toEqual(['a\nb', 'c\nd']);
    const three = parseSong('Verse 1\na\nb\nc\nd', { linesPerSlide: 3 });
    expect(three.groups[0].slides).toEqual(['a\nb', 'c\nd']);
  });

  it('keeps an empty labelled section as one blank slide', () => {
    const song = parseSong('Verse 1\na\n\nInstrumental\n\nVerse 2\nb');
    expect(song.groups.map((g) => [g.name, g.slides.length])).toEqual([
      ['Verse 1', 1], ['Instrumental', 1], ['Verse 2', 1],
    ]);
    expect(song.groups[1].slides).toEqual(['']);
  });

  it('round-trips through the reflow text format', () => {
    const groups = [
      { name: 'Verse 1', slides: ['a\nb', 'c'] },
      { name: 'Chorus', slides: ['d'] },
    ];
    expect(parseSong(serializeSong(groups), { detectTitle: false }).groups).toEqual(groups);
  });
});
