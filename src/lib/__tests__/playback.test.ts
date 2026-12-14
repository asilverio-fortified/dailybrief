import { describe, expect, it } from 'vitest';
import { clipEnd, clipLength, clipStart, formatTenths, formatTime, hasEnded, isTrimmed, msUntilEnd, parseTime, pause, play, playbackFrom, positionAt, seek, trimPoints } from '../playback';

const T = 1_000_000;

describe('playback', () => {
  it('advances with the clock while playing and holds while paused', () => {
    const pb = playbackFrom(T);
    expect(positionAt(pb, 60, false, T)).toBe(0);
    expect(positionAt(pb, 60, false, T + 2500)).toBe(2.5);
    const paused = pause(pb, 60, false, T + 2500);
    expect(paused).toEqual({ playing: false, at: T + 2500, offset: 2.5 });
    expect(positionAt(paused, 60, false, T + 9000)).toBe(2.5);
    const resumed = play(paused, 60, false, T + 9000);
    expect(positionAt(resumed, 60, false, T + 10000)).toBe(3.5);
  });

  it('wraps when looping and stops at the end otherwise', () => {
    const pb = playbackFrom(T);
    expect(positionAt(pb, 10, true, T + 23_000)).toBeCloseTo(3);
    expect(positionAt(pb, 10, false, T + 23_000)).toBe(10);
    expect(hasEnded(pb, 10, false, T + 9_999)).toBe(false);
    expect(hasEnded(pb, 10, false, T + 10_000)).toBe(true);
    expect(hasEnded(pb, 10, true, T + 99_000)).toBe(false);
    // Unknown length: keep counting, never "ended".
    expect(positionAt(pb, undefined, false, T + 23_000)).toBe(23);
    expect(hasEnded(pb, undefined, false, T + 23_000)).toBe(false);
  });

  it('knows when a playing item will end', () => {
    const pb = playbackFrom(T, 4);
    expect(msUntilEnd(pb, 10, false, T + 1000)).toBe(5000);
    expect(msUntilEnd(pb, 10, true, T)).toBeNull();
    expect(msUntilEnd(pause(pb, 10, false, T), 10, false, T)).toBeNull();
    expect(msUntilEnd(pb, undefined, false, T)).toBeNull();
    expect(msUntilEnd(pb, 10, false, T + 60_000)).toBe(0);
  });

  it('seeks within bounds and keeps the playing state', () => {
    const pb = playbackFrom(T);
    expect(seek(pb, 30, 60, T + 500)).toEqual({ playing: true, at: T + 500, offset: 30 });
    expect(seek(pb, 99, 60, T).offset).toBe(60);
    expect(seek(pb, -5, 60, T).offset).toBe(0);
    expect(seek(pause(pb, 60, false, T), 12, 60, T + 1).playing).toBe(false);
  });

  it('starts over when played from the end', () => {
    const ended = pause(playbackFrom(T), 10, false, T + 20_000);
    expect(ended.offset).toBe(10);
    expect(play(ended, 10, false, T + 30_000)).toEqual({ playing: true, at: T + 30_000, offset: 0 });
    // A looping item paused mid-way resumes where it was, wrapped.
    const loop = pause(playbackFrom(T), 10, true, T + 23_000);
    expect(loop.offset).toBeCloseTo(3);
  });

  it('formats elapsed and remaining time', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65.9)).toBe('1:05');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(-12.2)).toBe('-0:13');
    expect(formatTime(-60)).toBe('-1:00');
  });
});

describe('trimmed clips', () => {
  it('works out the part of the file that plays', () => {
    expect(clipStart({ duration: 60 })).toBe(0);
    expect(clipEnd({ duration: 60 })).toBe(60);
    expect(clipLength({ duration: 60 })).toBe(60);
    expect(clipLength({})).toBeUndefined();
    const clip = { duration: 60, inPoint: 10, outPoint: 25 };
    expect([clipStart(clip), clipEnd(clip), clipLength(clip)]).toEqual([10, 25, 15]);
    expect(clipLength({ duration: 60, inPoint: 10 })).toBe(50);
    expect(clipLength({ duration: 60, outPoint: 25 })).toBe(25);
    // Before the file's length is known, an out point still gives the clip a length.
    expect(clipLength({ inPoint: 4, outPoint: 9 })).toBe(5);
    expect(clipLength({ inPoint: 4 })).toBeUndefined();
  });

  it('ignores points that make no sense for the file', () => {
    expect(clipEnd({ duration: 60, outPoint: 500 })).toBe(60);
    expect(clipStart({ duration: 60, inPoint: 500 })).toBeCloseTo(59.95);
    // An out point at or before the in point is no out point.
    expect(clipEnd({ duration: 60, inPoint: 30, outPoint: 20 })).toBe(60);
    expect(clipStart({ duration: 60, inPoint: -5 })).toBe(0);
  });

  it('knows whether an item is trimmed at all', () => {
    expect(isTrimmed({ duration: 60 })).toBe(false);
    expect(isTrimmed({ duration: 60, inPoint: 0, outPoint: 60 })).toBe(false);
    expect(isTrimmed({ duration: 60, inPoint: 2 })).toBe(true);
    expect(isTrimmed({ duration: 60, outPoint: 59 })).toBe(true);
    expect(isTrimmed({ duration: 60, outPoint: 0 })).toBe(false);
  });

  it('plays, loops and ends within the clip', () => {
    const clip = { duration: 60, inPoint: 10, outPoint: 25 };
    const len = clipLength(clip)!;
    const pb = playbackFrom(T);
    expect(positionAt(pb, len, false, T + 4000)).toBe(4);
    expect(hasEnded(pb, len, false, T + 15_000)).toBe(true);
    expect(msUntilEnd(pb, len, false, T + 5000)).toBe(10_000);
    expect(positionAt(pb, len, true, T + 17_000)).toBe(2);
  });

  it('makes typed-in points safe', () => {
    expect(trimPoints(10, 25, 60)).toEqual({ inPoint: 10, outPoint: 25 });
    expect(trimPoints(0, 60, 60)).toEqual({});
    expect(trimPoints(undefined, undefined, 60)).toEqual({});
    expect(trimPoints(-3, 999, 60)).toEqual({});
    expect(trimPoints(12.3456, undefined, 60)).toEqual({ inPoint: 12.35 });
    // The end is kept after the start, and the start inside the file.
    expect(trimPoints(30, 20, 60)).toEqual({ inPoint: 30, outPoint: 30.2 });
    expect(trimPoints(100, undefined, 60)).toEqual({ inPoint: 59.8 });
    expect(trimPoints(5, 9, undefined)).toEqual({ inPoint: 5, outPoint: 9 });
  });

  it('reads and writes times to the tenth', () => {
    expect(formatTenths(0)).toBe('0:00.0');
    expect(formatTenths(65.34)).toBe('1:05.3');
    expect(formatTenths(59.96)).toBe('1:00.0');
    expect(parseTime('1:05.3')).toBeCloseTo(65.3);
    expect(parseTime('65.3')).toBeCloseTo(65.3);
    expect(parseTime(' 2:00 ')).toBe(120);
    expect(parseTime('0:07,5')).toBe(7.5);
    expect(parseTime('abc')).toBeNull();
    expect(parseTime('')).toBeNull();
    expect(parseTime('1:2:3')).toBeNull();
  });
});
