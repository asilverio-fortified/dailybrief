// Playback of time-based media (video, audio) as shared state.
//
// Like timers, a playback is described by wall-clock anchors rather than by
// ticks, so every window — operator, outputs, other devices — works out the
// same position on its own and stays in step without a stream of updates.
import type { MediaItem, Playback } from '../types';

export const playbackFrom = (now: number, offset = 0): Playback => ({ playing: true, at: now, offset });

/** Seconds into the media at `now`. `duration` may be unknown until metadata has loaded. */
export function positionAt(pb: Playback, duration: number | undefined, loop: boolean, now: number): number {
  const raw = Math.max(0, pb.offset + (pb.playing ? (now - pb.at) / 1000 : 0));
  if (!duration || duration <= 0) return raw;
  return loop ? raw % duration : Math.min(raw, duration);
}

/** True once a non-looping playback has run to its end. */
export function hasEnded(pb: Playback, duration: number | undefined, loop: boolean, now: number): boolean {
  return !loop && !!duration && positionAt(pb, duration, loop, now) >= duration;
}

/** Milliseconds until a playing, non-looping item ends; null when that will not happen by itself. */
export function msUntilEnd(pb: Playback, duration: number | undefined, loop: boolean, now: number): number | null {
  if (loop || !duration || !pb.playing) return null;
  return Math.max(0, (duration - positionAt(pb, duration, loop, now)) * 1000);
}

export function pause(pb: Playback, duration: number | undefined, loop: boolean, now: number): Playback {
  return pb.playing ? { playing: false, at: now, offset: positionAt(pb, duration, loop, now) } : pb;
}

export function play(pb: Playback, duration: number | undefined, loop: boolean, now: number): Playback {
  if (pb.playing) return pb;
  // Play from the end starts over.
  const offset = hasEnded(pb, duration, loop, now) ? 0 : positionAt(pb, duration, loop, now);
  return { playing: true, at: now, offset };
}

export function seek(pb: Playback, time: number, duration: number | undefined, now: number): Playback {
  const offset = Math.max(0, duration ? Math.min(time, duration) : time);
  return { playing: pb.playing, at: now, offset };
}

// ---------------------------------------------------------------- clips ----
//
// An item can be trimmed to part of its file (in and out points). Playback
// positions are always counted within that part — the "clip" — so everything
// above works unchanged when it is given the clip's length; only the media
// element needs to know where in the file the clip starts.

/** Where in the file the clip starts, in seconds. */
export function clipStart(item: Pick<MediaItem, 'inPoint' | 'duration'>): number {
  const start = item.inPoint ?? 0;
  if (!(start > 0)) return 0;
  return item.duration ? Math.min(start, Math.max(0, item.duration - 0.05)) : start;
}

/** Where in the file the clip ends; undefined while the file's length is unknown and no out point is set. */
export function clipEnd(item: Pick<MediaItem, 'inPoint' | 'outPoint' | 'duration'>): number | undefined {
  const start = clipStart(item);
  const out = item.outPoint;
  if (out !== undefined && out > start) return item.duration ? Math.min(out, item.duration) : out;
  return item.duration;
}

/** How long the clip plays for, in seconds. */
export function clipLength(item: Pick<MediaItem, 'inPoint' | 'outPoint' | 'duration'>): number | undefined {
  const end = clipEnd(item);
  return end === undefined ? undefined : Math.max(0, end - clipStart(item));
}

export const isTrimmed = (item: Pick<MediaItem, 'inPoint' | 'outPoint' | 'duration'>): boolean =>
  clipStart(item) > 0 || (item.outPoint !== undefined && item.outPoint > clipStart(item) && (!item.duration || item.outPoint < item.duration));

/** A video that plays once on top of the room: with sound, without the lyrics. */
export const isForeground = (item: MediaItem): boolean => item.kind === 'video' && item.role === 'foreground';

export const isTimed = (item: MediaItem): boolean => item.kind === 'video' || item.kind === 'audio';

/** "1:05" for the transport; negative values read as remaining time ("-0:12"). */
export function formatTime(seconds: number): string {
  const neg = seconds < 0;
  const s = Math.floor(Math.abs(seconds) + (neg ? 0.999 : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return `${neg ? '-' : ''}${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${sec}`;
}

/** "1:05.3" — to the tenth of a second, for setting in and out points. */
export function formatTenths(seconds: number): string {
  const t = Math.max(0, Math.round(seconds * 10));
  const m = Math.floor(t / 600);
  return `${m}:${String(Math.floor((t % 600) / 10)).padStart(2, '0')}.${t % 10}`;
}

/** Reads "1:05.3", "65.3" or "1:05" as seconds; null when it is not a time. */
export function parseTime(text: string): number | null {
  const m = /^\s*(?:(\d+):)?(\d+(?:[.,]\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const s = Number(m[1] ?? 0) * 60 + Number(m[2].replace(',', '.'));
  return Number.isFinite(s) ? s : null;
}

/** In and out points made safe for a file: within it, in order, and absent where they change nothing. */
export function trimPoints(start: number | undefined, end: number | undefined, duration: number | undefined): { inPoint?: number; outPoint?: number } {
  const MIN = 0.2;
  let a = Math.max(0, start ?? 0);
  let b = end;
  if (duration) {
    a = Math.min(a, Math.max(0, duration - MIN));
    if (b !== undefined && b >= duration - 0.01) b = undefined;
  }
  if (b !== undefined && b < a + MIN) b = duration && a + MIN >= duration ? undefined : a + MIN;
  const round = (n: number) => Math.round(n * 100) / 100;
  return { ...(a > 0.005 ? { inPoint: round(a) } : {}), ...(b !== undefined ? { outPoint: round(b) } : {}) };
}
