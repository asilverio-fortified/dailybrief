import { memo, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { MediaItem, Playback, Slide, SlideElement, TextStyle } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { hasLiveTokens, resolveTokens, type TokenContext } from '../lib/timers';
import { useMediaUrl } from '../store/mediaStore';
import { useFontsVersion, useNow } from './Stage';
import { useMediaSync } from './mediaSync';
import { clipEnd, clipStart } from '../lib/playback';

export function textCss(style: TextStyle): CSSProperties {
  return {
    fontFamily: `"${style.fontFamily}", system-ui, sans-serif`,
    fontWeight: style.fontWeight,
    fontStyle: style.italic ? 'italic' : 'normal',
    textTransform: style.uppercase ? 'uppercase' : 'none',
    color: style.color,
    textAlign: style.align,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    textShadow: style.shadow.enabled
      ? `${style.shadow.x}px ${style.shadow.y}px ${style.shadow.blur}px ${style.shadow.color}`
      : 'none',
    WebkitTextStroke: style.stroke.enabled ? `${style.stroke.width * 2}px ${style.stroke.color}` : undefined,
    paintOrder: 'stroke fill',
  };
}

const V_ALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const;

/** Text that shrinks (never grows) until it fits inside its box. */
function FitText({ text, style, w, h }: { text: string; style: TextStyle; w: number; h: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const fonts = useFontsVersion();
  const styleKey = `${style.fontFamily}|${style.fontSize}|${style.fontWeight}|${style.italic}|${style.uppercase}|${style.lineHeight}|${style.letterSpacing}|${style.autoFit}`;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fits = () => el.offsetHeight <= h + 1 && el.scrollWidth <= w + 1;
    el.style.fontSize = `${style.fontSize}px`;
    if (!style.autoFit || fits()) return;
    let lo = 0.15;
    let hi = 1;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      el.style.fontSize = `${style.fontSize * mid}px`;
      if (fits()) lo = mid;
      else hi = mid;
    }
    el.style.fontSize = `${style.fontSize * lo}px`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, styleKey, w, h, fonts]);

  return (
    <div ref={ref} className="slide-text" style={{ ...textCss(style), width: w }}>
      {text}
    </div>
  );
}

function ImageElement({ el }: { el: SlideElement }) {
  const url = useMediaUrl(el.mediaId);
  if (!url) return <div className="slide-image-missing" />;
  return <img src={url} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: el.fit ?? 'contain' }} />;
}

export function ElementView({ el, text }: { el: SlideElement; text?: string }) {
  const box: CSSProperties = {
    position: 'absolute',
    left: el.x,
    top: el.y,
    width: el.w,
    height: el.h,
    opacity: el.opacity,
  };
  if (el.type === 'shape') {
    return <div style={{ ...box, background: el.fill ?? '#ffffff', borderRadius: el.cornerRadius ?? 0 }} />;
  }
  if (el.type === 'image') {
    return (
      <div style={{ ...box, borderRadius: el.cornerRadius ?? 0, overflow: 'hidden' }}>
        <ImageElement el={el} />
      </div>
    );
  }
  const style = el.style!;
  return (
    <div
      style={{
        ...box,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: V_ALIGN[style.vAlign],
        background: el.fill,
        borderRadius: el.cornerRadius ?? 0,
      }}
    >
      <FitText text={text ?? el.text ?? ''} style={style} w={el.w} h={el.h} />
    </div>
  );
}

interface SlideViewProps {
  slide: Slide;
  /** Supply to resolve {clock}/{timer:…} tokens live; omit for static thumbnails. */
  tokens?: Omit<TokenContext, 'now'>;
  /** Hide one element (the editor draws the one being edited itself). */
  hideElementId?: string | null;
}

/** Renders one slide at native 1920×1080; wrap in a scaled stage. */
export const SlideView = memo(function SlideView({ slide, tokens, hideElementId }: SlideViewProps) {
  const live = !!tokens && slide.elements.some((e) => hasLiveTokens(e.text));
  const now = useNow(live);
  return (
    <div className="slide" style={{ width: STAGE_W, height: STAGE_H, background: slide.background ?? 'transparent' }}>
      {slide.elements.map((el) =>
        el.id === hideElementId ? null : (
          <ElementView
            key={el.id}
            el={el}
            text={live && el.text ? resolveTokens(el.text, { ...tokens!, now }) : undefined}
          />
        ),
      )}
    </div>
  );
});

/** A media item filling the stage: generated backdrop, image or video. */
/** A video kept on the shared playback position. Pictures never carry sound: the operator's computer plays it. */
function VideoView({ item, url, playback, paused }: { item: MediaItem; url: string; playback?: Playback; paused: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const start = clipStart(item);
  const end = clipEnd(item);
  useMediaSync(ref, playback, { loop: item.loop, hold: paused, src: url, start, end });
  return (
    <video
      ref={ref}
      className="media-fill"
      src={url}
      // Without a playback (thumbnails, pickers) the video simply plays.
      autoPlay={!playback && !paused}
      // A trimmed loop is turned round by the sync, at the out point; an untrimmed one by the element, seamlessly.
      loop={item.loop && start === 0 && (end === undefined || end === item.duration)}
      muted
      playsInline
      style={{ objectFit: item.fit }}
    />
  );
}

export function MediaView({ item, playback, paused = false }: { item: MediaItem; playback?: Playback; paused?: boolean }) {
  const url = useMediaUrl(item.kind === 'generated' || item.kind === 'audio' ? null : item.id);
  if (item.kind === 'generated') {
    return (
      <div className="media-fill">
        <div
          className={`media-generated ${item.animation && !paused ? `anim-${item.animation}` : ''}`}
          style={{ background: item.css }}
        />
      </div>
    );
  }
  if (!url || item.kind === 'audio') return <div className="media-fill" />;
  if (item.kind === 'image') {
    return <img className="media-fill" src={url} alt="" draggable={false} style={{ objectFit: item.fit }} />;
  }
  return <VideoView item={item} url={url} playback={playback} paused={paused} />;
}

/** Small static preview of a media item for bins and pickers. */
export function MediaThumb({ item }: { item: MediaItem }) {
  if (item.kind === 'generated') return <div className="media-thumb" style={{ background: item.css }} />;
  if (item.thumb) return <img className="media-thumb" src={item.thumb} alt="" draggable={false} />;
  return <div className="media-thumb media-thumb-empty">{item.kind}</div>;
}
