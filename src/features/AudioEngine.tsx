import { useEffect, useRef } from 'react';
import type { LiveMedia } from '../types';
import { useApp } from '../store/store';
import { useMediaUrl } from '../store/mediaStore';
import { useMediaSync } from '../engine/mediaSync';
import { msUntilEnd, pause } from '../lib/playback';

/**
 * One sound source. The operator's computer is the only place sound comes
 * from: output windows stay silent, so nothing echoes however many are open,
 * and browsers never block them for trying to play audio unprompted.
 */
function Voice({ slot, media }: { slot: 'media' | 'audio'; media: LiveMedia }) {
  const { item, playback } = media;
  const ref = useRef<HTMLAudioElement>(null);
  const url = useMediaUrl(item.id);
  const silent = item.muted;
  // A silent item is only loaded for its length; it never plays here.
  useMediaSync(ref, playback, { loop: item.loop, hold: silent, src: url });

  useEffect(() => {
    if (ref.current) ref.current.volume = Math.min(1, Math.max(0, item.volume ?? 1));
  }, [item.volume, url]);

  if (!url) return null;
  return (
    <audio
      ref={ref}
      src={url}
      data-slot={slot}
      loop={item.loop}
      muted={silent}
      preload={silent ? 'metadata' : 'auto'}
      onLoadedMetadata={(e) => useApp.getState().setMediaInfo(item.id, { duration: e.currentTarget.duration })}
    />
  );
}

/** Ends a non-looping item when it runs out: clear its layer, or hold on the last frame. */
function useEndOfMedia(slot: 'media' | 'audio', media: LiveMedia | null) {
  useEffect(() => {
    if (!media) return;
    const { item, playback, key } = media;
    const ms = msUntilEnd(playback, item.duration, item.loop, Date.now());
    if (ms === null) return;
    const timer = setTimeout(() => {
      const s = useApp.getState();
      if (s.live[slot]?.key !== key) return;
      if (item.endAction === 'hold') {
        useApp.setState((st) => {
          const cur = st.live[slot];
          if (cur) cur.playback = pause(cur.playback, item.duration, false, Date.now());
        });
      } else s.clear(slot);
    }, ms + 30);
    return () => clearTimeout(timer);
  }, [slot, media]);
}

export function AudioEngine() {
  const media = useApp((s) => s.live.media);
  const audio = useApp((s) => s.live.audio);
  const video = media?.item.kind === 'video' ? media : null;
  useEndOfMedia('media', video);
  useEndOfMedia('audio', audio);
  return (
    <div className="audio-engine" hidden>
      {video && <Voice key={video.key} slot="media" media={video} />}
      {audio && <Voice key={audio.key} slot="audio" media={audio} />}
    </div>
  );
}
