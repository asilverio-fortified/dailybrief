import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { LiveState, Slide, StageElement, StageLayout } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { hasLiveTokens, resolveTokens, timerSeconds, timerText } from '../lib/timers';
import { formatClock, labelStyle, slideText } from '../lib/util';
import { clipLength, formatTime, isForeground, positionAt } from '../lib/playback';
import { defaultStageLayouts, stageKind } from '../lib/stage';
import { OutputView } from './Output';
import { mediaSlots } from '../lib/scenes';
import { VideoInputView } from './VideoInput';
import { ScaledStage, useFontsVersion, useNow } from './Stage';

function lines(slide: Slide | undefined, live: LiveState, now: number): string {
  if (!slide) return '';
  const text = slideText(slide);
  return hasLiveTokens(text) ? resolveTokens(text, { timerDefs: live.timerDefs, timers: live.timers, now }) : text;
}

/**
 * Text at `size`, shrunk until it fits a w × h box — people read a stage
 * display from across the room. With `keepLines`, a line that is a little too
 * wide makes the text smaller rather than wrapping, so lyrics keep their shape.
 */
function FitBox({ text, size, w, h, className, style, nowrap = false, keepLines = false }: {
  text: string;
  size: number;
  w: number;
  h: number;
  className?: string;
  style?: CSSProperties;
  nowrap?: boolean;
  keepLines?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const fonts = useFontsVersion();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    let top = size;
    node.style.fontSize = `${top}px`;
    if (keepLines) {
      node.style.whiteSpace = 'pre';
      const ratio = w / Math.max(1, node.scrollWidth);
      if (ratio < 1 && ratio >= 0.6) top = size * ratio * 0.995;
      node.style.whiteSpace = 'pre-wrap';
      node.style.fontSize = `${top}px`;
    }
    const fits = () => node.offsetHeight <= h + 1 && node.scrollWidth <= w + 1;
    if (fits()) return;
    let lo = 0.1;
    let hi = 1;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      node.style.fontSize = `${top * mid}px`;
      if (fits()) lo = mid;
      else hi = mid;
    }
    node.style.fontSize = `${top * lo}px`;
  }, [text, size, w, h, fonts, nowrap, keepLines]);
  return (
    <div ref={ref} className={`stage-fit ${className ?? ''}`} style={{ ...style, width: w, whiteSpace: nowrap ? 'nowrap' : 'pre-wrap' }}>
      {text}
    </div>
  );
}

const CAPTION_H = 44;

interface Ctx {
  live: LiveState;
  now: number;
  editing: boolean;
}

/** What one element draws, or null when it has nothing to show right now. */
function content(el: StageElement, { live, now, editing }: Ctx): ReactNode {
  const info = stageKind(el.kind);
  const cur = live.slide;
  const size = el.size ?? info.defaults.size ?? 48;
  const text: CSSProperties = { color: el.color ?? info.defaults.color, textAlign: el.align ?? 'left' };
  const placeholder = (words: string) => (editing ? <div className="stage-placeholder">{words}</div> : null);

  switch (el.kind) {
    case 'current':
      return <FitBox className="stage-current" text={lines(cur?.slide, live, now)} size={size} w={el.w} h={el.h} style={text} keepLines />;

    case 'next': {
      const caption = el.caption !== false;
      return (
        <>
          {caption && (
            <div className="stage-next-label" style={{ height: CAPTION_H, justifyContent: el.align === 'center' ? 'center' : el.align === 'right' ? 'flex-end' : undefined }}>
              NEXT
              {cur?.next && <span className="stage-chip" style={labelStyle(cur.next.groupColor)}>{cur.next.groupName}</span>}
            </div>
          )}
          <FitBox
            className="stage-next-text"
            text={cur?.next ? lines(cur.next.slide, live, now) : cur ? '— end —' : ''}
            size={size}
            w={el.w}
            h={el.h - (caption ? CAPTION_H : 0)}
            style={text}
            keepLines
          />
        </>
      );
    }

    case 'notes': {
      const notes = cur?.slide.notes.trim();
      if (!notes) return placeholder('Slide notes');
      return <FitBox className="stage-notes" text={notes} size={size} w={el.w} h={el.h} style={text} />;
    }

    case 'title':
      return (
        <div className="stage-title" style={{ fontSize: size, color: text.color, justifyContent: el.align === 'center' ? 'center' : el.align === 'right' ? 'flex-end' : undefined }}>
          {cur ? (
            <>
              <span className="stage-chip" style={labelStyle(cur.groupColor)}>{cur.groupName}</span>
              <span className="stage-song">{cur.presentationTitle}</span>
              <span className="stage-count">{cur.index + 1} / {cur.total}</span>
            </>
          ) : (
            <span className="stage-song stage-dim">No slide live</span>
          )}
        </div>
      );

    case 'clock':
      return <FitBox className="stage-clock" text={formatClock(new Date(now), true)} size={size} w={el.w} h={el.h} style={text} nowrap />;

    case 'timer': {
      const def = live.timerDefs.find((t) => t.id === (el.timerId ?? live.stage.timerId)) ?? null;
      if (!def) return placeholder('Timer');
      const seconds = timerSeconds(def, live.timers[def.id], now);
      const state = def.type !== 'elapsed' ? (seconds <= 0 ? 'over' : seconds <= 60 ? 'warn' : '') : '';
      const caption = el.caption !== false;
      return (
        <div className={`stage-timer ${state}`} style={text}>
          {caption && <small style={{ height: CAPTION_H - 8 }}>{def.name}</small>}
          <FitBox text={timerText(def, live.timers[def.id], now)} size={size} w={el.w} h={el.h - (caption ? CAPTION_H - 8 : 0)} nowrap />
        </div>
      );
    }

    case 'video': {
      // A video the room is watching: show the platform how long is left.
      // The one every screen shares, or failing that one sent to a single screen.
      const video = mediaSlots(live).map((v) => v.media).find((m) => isForeground(m.item) && clipLength(m.item)) ?? null;
      if (!video && !editing) return null;
      const length = video ? clipLength(video.item)! : 0;
      const left = video ? length - positionAt(video.playback, length, video.item.loop, now) : 0;
      const caption = el.caption !== false;
      return (
        <div className={`stage-timer video ${video && left <= 10 ? 'warn' : ''} ${video ? '' : 'stage-ghost'}`} style={text}>
          {caption && <small style={{ height: CAPTION_H - 8 }}>Video</small>}
          <FitBox text={formatTime(-left)} size={size} w={el.w} h={el.h - (caption ? CAPTION_H - 8 : 0)} nowrap />
        </div>
      );
    }

    case 'message': {
      const message = live.stageMessage.trim();
      if (!message) return placeholder('Stage message');
      return (
        <div className="stage-message" style={{ height: el.h }}>
          <FitBox text={message} size={size} w={el.w - 60} h={el.h - 16} style={text} />
        </div>
      );
    }

    case 'output': {
      const screen = el.screenId ? live.screens[el.screenId] : undefined;
      if (!screen || screen.kind !== 'audience') return placeholder('Screen preview');
      const width = Math.min(el.w, (el.h * STAGE_W) / STAGE_H);
      return (
        <ScaledStage width={width} className="stage-output">
          <OutputView live={live} screen={screen} />
        </ScaledStage>
      );
    }

    case 'input': {
      const input = live.videoInputs.find((v) => v.id === el.inputId);
      if (!input) return placeholder('Video input');
      return <VideoInputView input={input} status={editing} />;
    }

    case 'label':
      return <FitBox className="stage-label" text={el.text ?? ''} size={size} w={el.w} h={el.h} style={text} />;
  }
}

/**
 * A stage display (confidence monitor) drawn from a layout. With `editing`,
 * elements that have nothing to show right now draw a faint placeholder so
 * they can be seen and arranged.
 */
export function StageView({ live, layout, editing = false }: { live: LiveState; layout?: StageLayout | null; editing?: boolean }) {
  const now = useNow(true, 250);
  const shown = layout ?? Object.values(live.screens).find((s) => s.stageLayout)?.stageLayout ?? FALLBACK;
  const ctx: Ctx = { live, now, editing };
  return (
    <div className="stage-view" style={{ width: STAGE_W, height: STAGE_H, background: shown.background }}>
      {shown.elements.map((el) => (
        <div
          key={el.id}
          className={`stage-el stage-el-${el.kind}`}
          data-stage-kind={el.kind}
          style={{ left: el.x, top: el.y, width: el.w, height: el.h }}
        >
          {content(el, ctx)}
        </div>
      ))}
    </div>
  );
}

const FALLBACK = defaultStageLayouts()[0];
