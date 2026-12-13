import { describe, expect, it } from 'vitest';
import { formatTime, hasEnded, msUntilEnd, pause, play, playbackFrom, positionAt, seek } from '../playback';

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
