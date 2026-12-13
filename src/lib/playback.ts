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
