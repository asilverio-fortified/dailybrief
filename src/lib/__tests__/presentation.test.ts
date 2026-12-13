import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { parseSong } from '../songParser';
import {
  addSlide, applyTheme, copyrightLine, flatten, nudgeSlide, presentationFromSong, reflowGroups, removeSlide, startGroupAt,
  toParsedGroups,
} from '../presentation';
import { defaultTextStyle, primaryText } from '../util';
import type { Theme } from '../../types';

const song = () =>
  presentationFromSong(parseSong('My Song\n\nVerse 1\na\n\nb\n\nChorus\nc\n\nVerse 2\nd'), 'Untitled', null);

describe('presentation model', () => {
  it('builds groups with colours and hotkeys from parsed lyrics', () => {
    const p = song();
    expect(p.title).toBe('My Song');
    expect(p.groups.map((g) => [g.name, g.hotkey, g.slides.length])).toEqual([
      ['Verse 1', '1', 2], ['Chorus', 'c', 1], ['Verse 2', '2', 1],
    ]);
  });

  it('flattens in arrangement order, repeating groups', () => {
    const p = song();
    expect(flatten(p).map((f) => primaryText(f.slide))).toEqual(['a', 'b', 'c', 'd']);
    const [v1, ch, v2] = p.groups.map((g) => g.id);
    p.arrangements.push({ id: 'arr', name: 'Live', groupIds: [ch, v1, ch, v2, ch] });
    p.activeArrangementId = 'arr';
    const flat = flatten(p);
    expect(flat.map((f) => primaryText(f.slide))).toEqual(['c', 'a', 'b', 'c', 'd', 'c']);
    expect(flat.filter((f) => f.firstOfGroup).map((f) => f.index)).toEqual([0, 1, 3, 4, 5]);
  });

  it('splits a group, keeping arrangements in step', () => {
    const p = song();
    const [v1] = p.groups;
    p.arrangements.push({ id: 'arr', name: 'Live', groupIds: [v1.id, v1.id] });
    startGroupAt(p, v1.slides[1].id, 'Bridge');
    expect(p.groups.map((g) => g.name)).toEqual(['Verse 1', 'Bridge', 'Chorus', 'Verse 2']);
    const bridge = p.groups[1];
    expect(bridge.hotkey).toBe('b');
    expect(p.arrangements[0].groupIds).toEqual([v1.id, bridge.id, v1.id, bridge.id]);
  });

  it('adds, moves and removes slides, dropping emptied groups', () => {
    const p = song();
    const id = addSlide(p, p.groups[0].slides[0].id, null);
    expect(p.groups[0].slides.map((s) => s.id)[1]).toBe(id);
    expect(primaryText(p.groups[0].slides[1])).toBe('');

    const chorus = p.groups[1];
    p.arrangements.push({ id: 'arr', name: 'Live', groupIds: [chorus.id] });
    nudgeSlide(p, chorus.slides[0].id, 1); // moves into Verse 2, emptying Chorus
    expect(p.groups.map((g) => g.name)).toEqual(['Verse 1', 'Verse 2']);
    expect(p.arrangements[0].groupIds).toEqual([]);
    expect(flatten({ ...p, activeArrangementId: null }).map((f) => primaryText(f.slide))).toEqual(['a', '', 'b', 'c', 'd']);

    removeSlide(p, id);
    expect(p.groups[0].slides).toHaveLength(2);
  });

  it('reflows text while preserving slide ids, styling and notes', () => {
    const p = song();
    const first = p.groups[0].slides[0];
    first.notes = 'watch the band';
    first.elements[0].style!.fontSize = 123;
    const parsed = toParsedGroups(p);
    parsed[0].slides[0] = 'a changed';
    parsed[0].slides.push('extra');
    parsed.push({ name: 'Bridge', slides: ['new'] });

    const groups = reflowGroups(p, parsed, null);
    expect(groups.map((g) => g.name)).toEqual(['Verse 1', 'Chorus', 'Verse 2', 'Bridge']);
    expect(groups[0].id).toBe(p.groups[0].id);
    expect(groups[0].slides[0].id).toBe(first.id);
    expect(groups[0].slides[0].notes).toBe('watch the band');
    expect(primaryText(groups[0].slides[0])).toBe('a changed');
    expect(groups[0].slides[2].elements[0].style!.fontSize).toBe(123);
    expect(groups[0].slides[2].notes).toBe('');
    expect(new Set(groups.flatMap((g) => g.slides.map((s) => s.id))).size).toBe(6);
  });

  it('works on immer drafts (as used inside store edits)', () => {
    const p = song();
    const next = produce(p, (draft) => {
      draft.groups = reflowGroups(draft, [{ name: 'Verse 1', slides: ['x', 'y', 'z'] }], null);
      addSlide(draft, draft.groups[0].slides[0].id, null);
    });
    expect(next.groups[0].slides).toHaveLength(4);
    expect(p.groups).toHaveLength(3);
  });

  it('applies a theme to the main text box only', () => {
    const p = song();
    const theme: Theme = {
      id: 't', name: 'T', background: '#123456', box: { x: 1, y: 2, w: 3, h: 4 },
      style: defaultTextStyle({ fontSize: 55, uppercase: true }),
    };
    applyTheme(p, theme);
    const s = p.groups[0].slides[0];
    expect(s.background).toBe('#123456');
    expect(s.elements[0]).toMatchObject({ x: 1, y: 2, w: 3, h: 4 });
    expect(s.elements[0].style).toMatchObject({ fontSize: 55, uppercase: true });
    expect(p.themeId).toBe('t');
  });

  it('builds a credit line only for songs that have credits', () => {
    const p = song();
    expect(copyrightLine(p, '')).toBeNull();
    p.ccli = { author: 'A. Writer', copyright: '© 2020 Pub', songNumber: '99' };
    expect(copyrightLine(p, '555')).toBe('“My Song”  ·  A. Writer  ·  © 2020 Pub  ·  CCLI Song #99  ·  CCLI License #555');
    p.category = 'sermon';
    expect(copyrightLine(p, '555')).toBeNull();
  });
});
