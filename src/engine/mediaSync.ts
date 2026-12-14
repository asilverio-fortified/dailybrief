import { useEffect, type RefObject } from 'react';
import type { Playback } from '../types';
import { positionAt } from '../lib/playback';
import { liveNow } from './Stage';

/**
 * Keeps a <video>/<audio> element on the shared playback position: plays or
 * pauses it to match, and seeks when it has drifted. Small drift is left
 * alone — a seek is more visible than a few frames of offset.
 *
 * `start` and `end` trim the file to a clip (seconds into the file). The
 * playback position counts from the start of the clip.
 */
export function useMediaSync(
  ref: RefObject<HTMLMediaElement | null>,
  playback: Playback | undefined,
  opts: { loop: boolean; hold?: boolean; src: string | null; start?: number; end?: number },
): void {
  const { loop, hold = false, src, start = 0, end } = opts;
  useEffect(() => {
    const el = ref.current;
    if (!el || !playback || !src) return;
    let edge: ReturnType<typeof setTimeout> | null = null;
    const apply = () => {
      const fileEnd = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined;
      const stop = end !== undefined && (fileEnd === undefined || end < fileEnd) ? end : fileEnd;
      const length = stop !== undefined ? Math.max(0, stop - start) : undefined;
      const now = liveNow();
      const pos = positionAt(playback, length, loop, now);
      const target = start + pos;
      const atEnd = !loop && length !== undefined && pos >= length - 0.03;
      const tolerance = playback.playing && !atEnd ? 0.2 : 0.04;
      if (el.readyState >= 1 && Math.abs(el.currentTime - target) > tolerance) {
        el.currentTime = stop !== undefined ? Math.min(target, stop) : target;
      }
      if (playback.playing && !atEnd && !hold) {
        if (el.paused) el.play().catch(() => {});
      } else if (!el.paused) el.pause();
      // Be there when the clip reaches its end: to stop on the out point, or to loop back to the in point.
      if (edge) clearTimeout(edge);
      edge = null;
      if (playback.playing && !atEnd && length) edge = setTimeout(apply, Math.max(20, (length - pos) * 1000));
    };
    apply();
    const timer = setInterval(apply, 500);
    el.addEventListener('loadedmetadata', apply);
    el.addEventListener('canplay', apply);
    el.addEventListener('ended', apply);
    return () => {
      clearInterval(timer);
      if (edge) clearTimeout(edge);
      el.removeEventListener('loadedmetadata', apply);
      el.removeEventListener('canplay', apply);
      el.removeEventListener('ended', apply);
    };
  }, [ref, playback, loop, hold, src, start, end]);
}
