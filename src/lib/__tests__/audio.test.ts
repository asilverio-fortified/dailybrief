import { describe, expect, it } from 'vitest';
import { fadeGain, overlapSeconds, playOrder, playlistTracks, shuffled, stepPlaylist } from '../audio';
import type { AudioPlaylist, MediaItem } from '../../types';

const track = (id: string, duration = 180, patch: Partial<MediaItem> = {}): MediaItem =>
  ({ id, name: `Track ${id}`, kind: 'audio', fit: 'cover', loop: false, muted: false, duration, ...patch }) as MediaItem;
const media = [track('a'), track('b'), track('c'), track('d'), { ...track('pic'), kind: 'image' } as MediaItem];
const list = (patch: Partial<AudioPlaylist> = {}): AudioPlaylist => ({ id: 'p', name: 'Walk-in', trackIds: ['a', 'b', 'c', 'd'], shuffle: false, loop: false, crossfade: 3, ...patch });
/** A "random" that always picks the last candidate: reverses nothing, deterministic. */
const fixed = (values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe('audio playlists', () => {
  it('lists the tracks that still exist, duplicates included', () => {
    expect(playlistTracks(list({ trackIds: ['a', 'gone', 'pic', 'b', 'a'] }), media).map((m) => m.id)).toEqual(['a', 'b', 'a']);
  });

  it('plays in order unless shuffled', () => {
    expect(playOrder(list(), media)).toEqual(['a', 'b', 'c', 'd']);
    const order = playOrder(list({ shuffle: true }), media, { random: fixed([0.1, 0.7, 0.3]) });
    expect([...order].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(shuffled([1, 2, 3, 4], () => 0)).toEqual([2, 3, 4, 1]);
  });

  it('a shuffle starts on the chosen track, and a new pass does not repeat the last one', () => {
    for (let n = 0; n < 20; n++) {
      expect(playOrder(list({ shuffle: true }), media, { first: 'c' })[0]).toBe('c');
      expect(playOrder(list({ shuffle: true }), media, { notFirst: 'd' })[0]).not.toBe('d');
    }
  });

  it('steps forwards and back, and ends or starts over after the last track', () => {
    const order = ['a', 'b', 'c', 'd'];
    expect(stepPlaylist({ order, index: 0 }, 'a', list(), media, 1)).toEqual({ order, index: 1 });
    expect(stepPlaylist({ order, index: 2 }, 'c', list(), media, -1)).toEqual({ order, index: 1 });
    expect(stepPlaylist({ order, index: 3 }, 'd', list(), media, 1)).toBeNull();
    expect(stepPlaylist({ order, index: 3 }, 'd', list({ loop: true }), media, 1)).toEqual({ order, index: 0 });
    expect(stepPlaylist({ order, index: 0 }, 'a', list(), media, -1)).toEqual({ order, index: 0 });
    expect(stepPlaylist({ order, index: 0 }, 'a', list({ loop: true }), media, -1)).toEqual({ order, index: 3 });
    expect(stepPlaylist({ order, index: 0 }, 'a', list({ trackIds: [] }), media, 1)).toBeNull();
  });

  it('a shuffled playlist keeps its order for the pass and mixes again for the next', () => {
    const order = ['c', 'a', 'd', 'b'];
    const shuffle = list({ shuffle: true, loop: true });
    expect(stepPlaylist({ order, index: 1 }, 'a', shuffle, media, 1)).toEqual({ order, index: 2 });
    for (let n = 0; n < 20; n++) {
      const next = stepPlaylist({ order, index: 3 }, 'b', shuffle, media, 1)!;
      expect(next.index).toBe(0);
      expect([...next.order].sort()).toEqual(['a', 'b', 'c', 'd']);
      expect(next.order[0]).not.toBe('b');
    }
  });

  it('follows edits made while it plays', () => {
    const order = ['a', 'b', 'c', 'd'];
    // A track added at the end is reached.
    const longer = list({ trackIds: ['a', 'b', 'c', 'd', 'a'] });
    expect(stepPlaylist({ order, index: 3 }, 'd', longer, media, 1)).toEqual({ order: longer.trackIds, index: 4 });
    // The playing track is removed: next is what took its place.
    expect(stepPlaylist({ order, index: 1 }, 'b', list({ trackIds: ['a', 'c', 'd'] }), media, 1)).toEqual({ order: ['a', 'c', 'd'], index: 1 });
    // Reordered: carry on from where the playing track now sits.
    expect(stepPlaylist({ order, index: 0 }, 'a', list({ trackIds: ['d', 'c', 'a', 'b'] }), media, 1)).toEqual({ order: ['d', 'c', 'a', 'b'], index: 3 });
    // A deleted track is skipped over in a shuffle, and a new one joins the end of the pass.
    const some = [track('a'), track('c'), track('e')];
    expect(stepPlaylist({ order: ['c', 'b', 'a'], index: 0 }, 'c', list({ shuffle: true, trackIds: ['a', 'b', 'c', 'e'] }), some, 1)).toEqual({ order: ['c', 'a', 'e'], index: 1 });
  });

  it('never overlaps tracks by more than half of the shorter one', () => {
    expect(overlapSeconds(3, track('a', 180), track('b', 200))).toBe(3);
    expect(overlapSeconds(8, track('a', 180), track('b', 10))).toBe(5);
    expect(overlapSeconds(8, track('a', 4), track('b', 200))).toBe(2);
    expect(overlapSeconds(0, track('a'), track('b'))).toBe(0);
    // Trimmed tracks count by what actually plays.
    expect(overlapSeconds(8, track('a', 180, { inPoint: 170 }), track('b'))).toBe(5);
    expect(overlapSeconds(3, track('a', 180))).toBe(3);
  });

  it('fades on an equal-power curve', () => {
    expect(fadeGain(0)).toBe(0);
    expect(fadeGain(1)).toBe(1);
    expect(fadeGain(0.5)).toBeCloseTo(Math.SQRT1_2);
    // Out and in together stay at an even loudness.
    for (const t of [0.1, 0.35, 0.8]) expect(fadeGain(t) ** 2 + fadeGain(1 - t) ** 2).toBeCloseTo(1);
    expect(fadeGain(-1)).toBe(0);
    expect(fadeGain(2)).toBe(1);
  });
});
