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
import { Transit } from './Transit';
import { mediaOn } from '../lib/scenes';
import type { Transition } from '../types';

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

export type ScreenFeed = Pick<LiveScreen, 'layers' | 'theme' | 'background'> & { id?: LiveScreen['id']; mask?: LiveScreen['mask'] };

const QUICK: Transition = { type: 'dissolve', duration: 300 };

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
  const tokens = { timerDefs: live.timerDefs, timers: live.timers };
  const { layers, theme } = screen;

  const video = layers.video ? live.video : null;
  // A screen shows the media sent to it alone, or else what every screen shows.
  const own = screen.id ? live.screenMedia?.[screen.id] : undefined;
  const media = layers.media ? mediaOn(live, screen.id) : null;
  const foreground = !!media && isForeground(media.item);
  // A foreground video sent to this screen alone covers the slide here; the other screens keep it.
  const slide = layers.slide && !(own && foreground) ? live.slide : null;
  // A foreground video has this screen to itself; the loop returns when it ends.
  const announcement = layers.announcements && !foreground ? live.announcement : null;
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
        <Transit k={video?.key ?? null} transition={live.mediaTransition} opaque>
          {video && <VideoInputView input={video.input} status={preview} />}
        </Transit>
      </div>
      <div className="layer" data-layer="media">
        <Transit k={media?.key ?? null} transition={media?.item.transition ?? live.mediaTransition} opaque>
          {media && <MediaView item={media.item} playback={media.playback} paused={paused} />}
        </Transit>
      </div>
      <div className="layer" data-layer="slide">
        <Transit k={slide?.key ?? null} transition={slide?.transition ?? live.slideTransition}>
          {slide && (
            <>
              <SlideView slide={theme ? themedSlide(slide.slide, theme) : slide.slide} tokens={tokens} />
              {slide.copyright && !theme && <div className="copyright-line">{slide.copyright}</div>}
            </>
          )}
        </Transit>
      </div>
      <div className="layer" data-layer="announcements">
        <Transit k={announcement?.key ?? null} transition={announcement?.transition ?? live.slideTransition}>
          {announcement && <SlideView slide={announcement.slide} tokens={tokens} />}
        </Transit>
      </div>
      <div className="layer" data-layer="props">
        <Transit k={propsKey} transition={QUICK}>
          {props.map((p) => (
            <div key={p.id} className="layer-item">
              <SlideView slide={p.slide} tokens={tokens} />
            </div>
          ))}
        </Transit>
      </div>
      <div className="layer" data-layer="messages">
        <Transit k={message?.key ?? null} transition={QUICK}>
          {message && <MessageBanner live={live} />}
        </Transit>
      </div>
      </div>
    </div>
  );
}
