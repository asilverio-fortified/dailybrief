import { useEffect, useRef, useState } from 'react';
import type { LiveAudio, LiveMedia } from '../types';
import { useApp } from '../store/store';
import { useMediaUrl } from '../store/mediaStore';
import { useMediaSync } from '../engine/mediaSync';
import { clipEnd, clipLength, clipStart, hasEnded, msUntilEnd, pause } from '../lib/playback';
import { fadeGain, overlapSeconds, stepPlaylist } from '../lib/audio';
import { mediaAt, mediaSlots, type MediaSlot, type MediaTarget } from '../lib/scenes';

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
function Voice({ slot, media, fade, screen }: { slot: 'media' | 'screen-media' | 'audio' | 'audio-tail'; media: LiveMedia; fade?: Fade; screen?: string }) {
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
      data-screen={screen}
      data-media={item.id}
      // A trimmed loop is turned round by the sync, at the out point; an untrimmed one by the element, seamlessly.
      loop={item.loop && start === 0 && (end === undefined || end === item.duration)}
      muted={silent}
      preload={silent ? 'metadata' : 'auto'}
      onLoadedMetadata={(e) => useApp.getState().setMediaInfo(item.id, { duration: e.currentTarget.duration })}
    />
  );
}

/** Ends a non-looping video when it runs out: clear it from where it plays, or hold on the last frame. */
function useEndOfVideo(target: MediaTarget, media: LiveMedia) {
  useEffect(() => {
    const { item, playback, key } = media;
    const ms = msUntilEnd(playback, clipLength(item), item.loop, Date.now());
    if (ms === null) return;
    const timer = setTimeout(() => {
      const s = useApp.getState();
      if (mediaAt(s.live, target)?.key !== key) return;
      if (item.endAction === 'hold') {
        useApp.setState((st) => {
          const cur = mediaAt(st.live, target);
          if (cur) cur.playback = pause(cur.playback, clipLength(item), false, Date.now());
        });
      } else s.clearMediaAt(target);
    }, ms + 30);
    return () => clearTimeout(timer);
  }, [target, media]);
}

/** A live video: its sound, and what happens when it ends. One per place a video plays. */
function VideoVoice({ slot }: { slot: MediaSlot }) {
  useEndOfVideo(slot.target, slot.media);
  return <Voice slot={slot.screenId ? 'screen-media' : 'media'} screen={slot.screenId ?? undefined} media={slot.media} />;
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
  const screenMedia = useApp((s) => s.live.screenMedia);
  const audio = useApp((s) => s.live.audio);
  // Every video on the media layer: the one all screens share, and each screen's own.
  const videos = mediaSlots({ media, screenMedia }).filter((v) => v.media.item.kind === 'video');
  const tails = useAudioVoices(audio);
  useEndOfAudio(audio);
  return (
    <div className="audio-engine" hidden>
      {videos.map((v) => (
        <VideoVoice key={v.media.key} slot={v} />
      ))}
      {tails.map((t) => (
        <Voice key={t.media.key} slot="audio-tail" media={t.media} fade={{ to: 0, seconds: t.seconds }} />
      ))}
      {audio && !tails.some((t) => t.media.key === audio.key) && (
        <Voice key={audio.key} slot="audio" media={audio} fade={{ to: 1, seconds: audio.fadeIn ?? 0 }} />
      )}
    </div>
  );
}
