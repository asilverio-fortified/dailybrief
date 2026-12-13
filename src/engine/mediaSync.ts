import { useEffect, type RefObject } from 'react';
import type { Playback } from '../types';
import { positionAt } from '../lib/playback';
import { liveNow } from './Stage';

/**
 * Keeps a <video>/<audio> element on the shared playback position: plays or
 * pauses it to match, and seeks when it has drifted. Small drift is left
 * alone — a seek is more visible than a few frames of offset.
 */
export function useMediaSync(
  ref: RefObject<HTMLMediaElement | null>,
  playback: Playback | undefined,
  opts: { loop: boolean; hold?: boolean; src: string | null },
): void {
  const { loop, hold = false, src } = opts;
  useEffect(() => {
    const el = ref.current;
    if (!el || !playback || !src) return;
    const apply = () => {
      const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined;
      const target = positionAt(playback, duration, loop, liveNow());
      const atEnd = !loop && duration !== undefined && target >= duration - 0.03;
      const tolerance = playback.playing && !atEnd ? 0.2 : 0.04;
      if (el.readyState >= 1 && Math.abs(el.currentTime - target) > tolerance) {
        el.currentTime = duration !== undefined ? Math.min(target, duration) : target;
      }
      if (playback.playing && !atEnd && !hold) {
        if (el.paused) el.play().catch(() => {});
      } else if (!el.paused) el.pause();
    };
    apply();
    const timer = setInterval(apply, 500);
    el.addEventListener('loadedmetadata', apply);
    el.addEventListener('canplay', apply);
    return () => {
      clearInterval(timer);
      el.removeEventListener('loadedmetadata', apply);
      el.removeEventListener('canplay', apply);
    };
  }, [ref, playback, loop, hold, src]);
}
