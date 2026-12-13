import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { STAGE_H, STAGE_W } from '../types';

/** A 1920×1080 canvas scaled down to an explicit pixel width (thumbnails). */
export function ScaledStage({ width, children, className, style }: {
  width: number;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const scale = width / STAGE_W;
  return (
    <div
      className={`stage-frame ${className ?? ''}`}
      style={{ width, height: Math.round(width * (STAGE_H / STAGE_W)), ...style }}
    >
      <div className="stage-canvas" style={{ transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

/** Measures an element's content box. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** A 1920×1080 canvas letterboxed to fill whatever space its parent gives it. */
export function FitStage({ children, className, padding = 0 }: {
  children: ReactNode | ((scale: number) => ReactNode);
  className?: string;
  padding?: number;
}) {
  const [ref, size] = useSize<HTMLDivElement>();
  const scale = Math.max(0.01, Math.min((size.w - padding * 2) / STAGE_W, (size.h - padding * 2) / STAGE_H));
  const w = STAGE_W * scale;
  const h = STAGE_H * scale;
  return (
    <div ref={ref} className={`fit-stage ${className ?? ''}`}>
      {size.w > 0 && (
        <div
          className="stage-frame"
          style={{ width: w, height: h, left: (size.w - w) / 2, top: (size.h - h) / 2, position: 'absolute' }}
        >
          <div className="stage-canvas" style={{ transform: `scale(${scale})` }}>
            {typeof children === 'function' ? children(scale) : children}
          </div>
        </div>
      )}
    </div>
  );
}

let clockOffset = 0;

/**
 * Network outputs run on other devices whose clocks may be seconds off. The
 * operator's clock is the reference: timers and the stage clock are rendered
 * at "local time + offset". Small corrections are ignored to avoid jitter.
 */
export function setClockOffset(ms: number): void {
  if (Math.abs(ms - clockOffset) > 150) clockOffset = ms;
}

/** The current time on the operator's clock. */
export function liveNow(): number {
  return Date.now() + clockOffset;
}

/** Re-renders on an interval while `active`; returns the current time. */
export function useNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(liveNow);
  useEffect(() => {
    if (!active) return;
    setNow(liveNow());
    const t = setInterval(() => setNow(liveNow()), intervalMs);
    return () => clearInterval(t);
  }, [active, intervalMs]);
  return now;
}

let fontsVersion = 0;
const fontListeners = new Set<() => void>();
if (typeof document !== 'undefined' && document.fonts) {
  const bump = () => {
    fontsVersion++;
    fontListeners.forEach((fn) => fn());
  };
  document.fonts.ready.then(bump);
  document.fonts.addEventListener?.('loadingdone', bump);
}

/** Changes whenever web fonts finish loading, so text can be re-measured. */
export function useFontsVersion(): number {
  const [v, setV] = useState(fontsVersion);
  useEffect(() => {
    const fn = () => setV(fontsVersion);
    fontListeners.add(fn);
    fn();
    return () => void fontListeners.delete(fn);
  }, []);
  return v;
}
