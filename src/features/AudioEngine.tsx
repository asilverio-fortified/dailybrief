import { useEffect, useRef, useState } from 'react';
import type { LiveAudio, LiveMedia } from '../types';
import { useApp } from '../store/store';
import { useMediaUrl } from '../store/mediaStore';
import { useMediaSync } from '../engine/mediaSync';
import { clipEnd, clipLength, clipStart, hasEnded, msUntilEnd, pause } from '../lib/playback';
import { fadeGain, overlapSeconds, stepPlaylist } from '../lib/audio';

/** How a voice's loudness moves: up from silence when it starts, or down to silence as it leaves. */
interface Fade {
  to: 0 | 1;
  seconds: number;
}

/**
 * One sound source. The operator's computer is the only place sound comes
 * from: output windows stay silent, so nothing echoes however many are open,
 * and browsers never block them for trying to play audio unprompted.
 */
function Voice({ slot, media, fade }: { slot: 'media' | 'audio' | 'audio-tail'; media: LiveMedia; fade?: Fade }) {
  const { item, playback } = media;
  const ref = useRef<HTMLAudioElement>(null);
  const url = useMediaUrl(item.id);
  const silent = item.muted;
  const start = clipStart(item);
  const end = clipEnd(item);
  // A silent item is only loaded for its length; it never plays here.
  useMediaSync(ref, playback, { loop: item.loop, hold: silent, src: url, start, end });

  // 0–1 along the fade curve. A voice that fades in starts from silence.
  const level = useRef(fade && fade.to === 1 && fade.seconds > 0 ? 0 : 1);
  const base = Math.min(1, Math.max(0, item.volume ?? 1));
  const to = fade?.to ?? 1;
  const seconds = fade?.seconds ?? 0;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => {
      el.volume = Math.min(1, Math.max(0, base * fadeGain(level.current)));
      el.dataset.level = level.current.toFixed(2);
    };
    if (!(seconds > 0) || level.current === to) {
      level.current = to;
      return set();
    }
    set();
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const step = (now - last) / 1000 / seconds;
      last = now;
      level.current = to > level.current ? Math.min(to, level.current + step) : Math.max(to, level.current - step);
      set();
      if (level.current === to) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [base, to, seconds, url]);

  if (!url) return null;
  return (
    <audio
      ref={ref}
      src={url}
      data-slot={slot}
      data-media={item.id}
      // A trimmed loop is turned round by the sync, at the out point; an untrimmed one by the element, seamlessly.
      loop={item.loop && start === 0 && (end === undefined || end === item.duration)}
      muted={silent}
      preload={silent ? 'metadata' : 'auto'}
      onLoadedMetadata={(e) => useApp.getState().setMediaInfo(item.id, { duration: e.currentTarget.duration })}
    />
  );
}

/** Ends a non-looping video when it runs out: clear its layer, or hold on the last frame. */
function useEndOfVideo(media: LiveMedia | null) {
  useEffect(() => {
    if (!media) return;
    const { item, playback, key } = media;
    const ms = msUntilEnd(playback, clipLength(item), item.loop, Date.now());
    if (ms === null) return;
    const timer = setTimeout(() => {
      const s = useApp.getState();
      if (s.live.media?.key !== key) return;
      if (item.endAction === 'hold') {
        useApp.setState((st) => {
          const cur = st.live.media;
          if (cur) cur.playback = pause(cur.playback, clipLength(item), false, Date.now());
        });
      } else s.clear('media');
    }, ms + 30);
    return () => clearTimeout(timer);
  }, [media]);
}

/**
 * Ends a track, or hands over to the next one in its playlist — early enough
 * for the two to cross over when the playlist has a crossfade.
 */
function useEndOfAudio(audio: LiveAudio | null) {
  const playlists = useApp((s) => s.doc.audioPlaylists);
  const tracks = useApp((s) => s.doc.media);
  useEffect(() => {
    if (!audio) return;
    const { item, playback, key, playlist: at } = audio;
    const ms = msUntilEnd(playback, clipLength(item), item.loop, Date.now());
    if (ms === null) return;
    const playlist = at && playlists.find((p) => p.id === at.id);
    const spot = playlist && at ? stepPlaylist(at, item.id, playlist, tracks, 1) : null;
    const next = spot ? tracks.find((m) => m.id === spot.order[spot.index]) : undefined;
    const overlap = playlist && next ? overlapSeconds(playlist.crossfade, item, next) : 0;
    const timer = setTimeout(() => {
      const s = useApp.getState();
      if (s.live.audio?.key !== key) return;
      if (at) s.audioStep(1, true);
      else s.clear('audio');
    }, Math.max(0, ms - overlap * 1000) + (overlap ? 0 : 30));
    return () => clearTimeout(timer);
  }, [audio, playlists, tracks]);
}

interface Tail {
  media: LiveAudio;
  seconds: number;
  until: number;
}

/**
 * The audio track, plus the ones on their way out: a track that is stopped
 * or replaced keeps sounding while it fades, so music never just cuts.
 */
function useAudioVoices(audio: LiveAudio | null): Tail[] {
  const [prev, setPrev] = useState(audio);
  const [tails, setTails] = useState<Tail[]>([]);
  // Worked out while rendering, so the outgoing voice is never unmounted between the two states.
  if (prev !== audio) {
    setPrev(audio);
    if (prev && prev.key !== audio?.key) {
      const now = Date.now();
      const seconds = audio ? (audio.fadeIn ?? 0) : useApp.getState().doc.settings.audio.fade;
      const sounding = prev.playback.playing && !prev.item.muted && !hasEnded(prev.playback, clipLength(prev.item), prev.item.loop, now);
      if (seconds > 0 && sounding) setTails([...tails.filter((t) => t.media.key !== prev.key), { media: prev, seconds, until: now + seconds * 1000 + 80 }]);
    }
  }
  useEffect(() => {
    if (!tails.length) return;
    const soonest = Math.min(...tails.map((t) => t.until));
    const timer = setTimeout(() => setTails((list) => list.filter((t) => t.until > Date.now())), Math.max(0, soonest - Date.now()) + 10);
    return () => clearTimeout(timer);
  }, [tails]);
  return tails;
}

export function AudioEngine() {
  const media = useApp((s) => s.live.media);
  const audio = useApp((s) => s.live.audio);
  const video = media?.item.kind === 'video' ? media : null;
  const tails = useAudioVoices(audio);
  useEndOfVideo(video);
  useEndOfAudio(audio);
  return (
    <div className="audio-engine" hidden>
      {video && <Voice key={video.key} slot="media" media={video} />}
      {tails.map((t) => (
        <Voice key={t.media.key} slot="audio-tail" media={t.media} fade={{ to: 0, seconds: t.seconds }} />
      ))}
      {audio && !tails.some((t) => t.media.key === audio.key) && (
        <Voice key={audio.key} slot="audio" media={audio} fade={{ to: 1, seconds: audio.fadeIn ?? 0 }} />
      )}
    </div>
  );
}
