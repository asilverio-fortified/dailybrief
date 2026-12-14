import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LiveScreen, LiveState } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { hasLiveTokens, resolveTokens } from '../lib/timers';
import { isForeground } from '../lib/playback';
import { ALL_LAYERS, themedSlide } from '../lib/looks';
import { maskStyle } from '../lib/mask';
import { useMediaUrl } from '../store/mediaStore';
import { VideoInputView } from './VideoInput';
import { MediaView, SlideView } from './SlideView';
import { useNow } from './Stage';

interface Leaving {
  key: string;
  node: ReactNode;
}

/**
 * Transitions between keyed content.
 *  - mode "cross": outgoing fades out while incoming fades in (text over video)
 *  - mode "over":  incoming fades in on top of the outgoing, which is removed
 *                  afterwards (full-frame media, avoids a dip to black)
 */
export function CrossFade({ k, duration, mode = 'cross', children }: {
  k: string | null;
  duration: number;
  mode?: 'cross' | 'over';
  children: ReactNode;
}) {
  const [cur, setCur] = useState(k);
  const [leaving, setLeaving] = useState<Leaving[]>([]);
  const lastNode = useRef<ReactNode>(null);

  if (k !== cur) {
    const out = cur !== null && duration > 0 ? [{ key: cur, node: lastNode.current }] : [];
    setCur(k);
    // Content can leave, return and leave again within one fade; keep one copy of each.
    const still = leaving.slice(-1).filter((l) => l.key !== cur && l.key !== k);
    setLeaving(duration > 0 ? [...still, ...out] : []);
  }

  useEffect(() => {
    lastNode.current = children;
  });

  useEffect(() => {
    if (!leaving.length) return;
    const t = setTimeout(() => setLeaving([]), duration + 60);
    return () => clearTimeout(t);
  }, [leaving, duration]);

  const anim = { animationDuration: `${duration}ms` };
  // Outgoing content only fades when nothing opaque is arriving on top of it.
  const fadeOut = mode === 'cross' || k === null;
  // One keyed list, so content moving from "current" to "leaving" keeps its DOM
  // node (a playing video must not restart when it becomes the outgoing item).
  const items = leaving
    .filter((l) => l.key !== k)
    .map((l) => (
      <div key={l.key} className={`layer-item ${fadeOut ? 'fade-out' : ''}`} style={anim}>
        {l.node}
      </div>
    ));
  if (k !== null) {
    items.push(
      <div key={k} className={`layer-item ${duration > 0 ? 'fade-in' : ''}`} style={anim}>
        {children}
      </div>,
    );
  }
  return <>{items}</>;
}

function MessageBanner({ live }: { live: LiveState }) {
  const msg = live.message!;
  const ticking = hasLiveTokens(msg.text);
  const now = useNow(ticking);
  const text = ticking ? resolveTokens(msg.text, { timerDefs: live.timerDefs, timers: live.timers, now }) : msg.text;
  return (
    <div className={`message-banner message-${msg.def.position}`}>
      <div
        className="message-pill"
        style={{ background: msg.def.background, color: msg.def.color, fontSize: msg.def.fontSize }}
      >
        {text}
      </div>
    </div>
  );
}

export type ScreenFeed = Pick<LiveScreen, 'layers' | 'theme' | 'background'> & { mask?: LiveScreen['mask'] };

const EVERYTHING: ScreenFeed = { layers: ALL_LAYERS, theme: null, background: 'black' };

/**
 * The composited audience output: video input → media → slide → announcements
 * → props → messages, with the screen's mask over all of them. `screen` is that screen's
 * routing from the active look: which layers it receives, an optional theme
 * override for slide text, a mask, and its base (black, chroma green, or
 * transparent for keying over video).
 */
export function OutputView({ live, screen = EVERYTHING, paused = false, preview = false }: {
  live: LiveState;
  screen?: ScreenFeed;
  paused?: boolean;
  /** Operator preview: draw a checkerboard where the output is transparent. */
  preview?: boolean;
}) {
  const st = live.slideTransition;
  const mt = live.mediaTransition;
  const slideMs = st.type === 'cut' ? 0 : st.duration;
  const mediaMs = mt.type === 'cut' ? 0 : mt.duration;
  const tokens = { timerDefs: live.timerDefs, timers: live.timers };
  const { layers, theme } = screen;

  const video = layers.video ? live.video : null;
  const media = layers.media ? live.media : null;
  const slide = layers.slide ? live.slide : null;
  // A foreground video has this screen to itself; the loop returns when it ends.
  const announcement = layers.announcements && !(media && isForeground(media.item)) ? live.announcement : null;
  const props = layers.props ? live.props : [];
  const message = layers.messages ? live.message : null;
  const propsKey = props.length ? props.map((p) => p.id).join('+') : null;
  const mask = screen.mask ?? null;
  const maskImage = useMediaUrl(mask?.shape === 'image' ? mask.mediaId : null);

  return (
    <div
      className={`output bg-${screen.background} ${preview && screen.background === 'transparent' ? 'checker-full' : ''}`}
      style={{ width: STAGE_W, height: STAGE_H }}
    >
      <div className={`layers ${mask ? 'masked' : ''}`} style={maskStyle(mask, maskImage)}>
      <div className="layer" data-layer="video">
        <CrossFade k={video?.key ?? null} duration={mediaMs} mode="over">
          {video && <VideoInputView input={video.input} status={preview} />}
        </CrossFade>
      </div>
      <div className="layer" data-layer="media">
        <CrossFade k={media?.key ?? null} duration={mediaMs} mode="over">
          {media && <MediaView item={media.item} playback={media.playback} paused={paused} />}
        </CrossFade>
      </div>
      <div className="layer" data-layer="slide">
        <CrossFade k={slide?.key ?? null} duration={slideMs}>
          {slide && (
            <>
              <SlideView slide={theme ? themedSlide(slide.slide, theme) : slide.slide} tokens={tokens} />
              {slide.copyright && !theme && <div className="copyright-line">{slide.copyright}</div>}
            </>
          )}
        </CrossFade>
      </div>
      <div className="layer" data-layer="announcements">
        <CrossFade k={announcement?.key ?? null} duration={slideMs}>
          {announcement && <SlideView slide={announcement.slide} tokens={tokens} />}
        </CrossFade>
      </div>
      <div className="layer" data-layer="props">
        <CrossFade k={propsKey} duration={300}>
          {props.map((p) => (
            <div key={p.id} className="layer-item">
              <SlideView slide={p.slide} tokens={tokens} />
            </div>
          ))}
        </CrossFade>
      </div>
      <div className="layer" data-layer="messages">
        <CrossFade k={message?.key ?? null} duration={300}>
          {message && <MessageBanner live={live} />}
        </CrossFade>
      </div>
      </div>
    </div>
  );
}
