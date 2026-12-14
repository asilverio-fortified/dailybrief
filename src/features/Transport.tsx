import { Pause, Play, Repeat, RotateCcw, Scissors, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { useApp } from '../store/store';
import { useNow } from '../engine/Stage';
import { clipLength, formatTime, isTrimmed, positionAt } from '../lib/playback';
import { mediaAt, type MediaTarget } from '../lib/scenes';

/**
 * Play / pause / scrub / volume for a live video or the audio track. `slot` is
 * "media" for the video every screen shares, "screen:<id>" for a screen's own.
 */
export function Transport({ slot, where }: { slot: MediaTarget | 'audio'; where?: string }) {
  const cur = useApp((s) => (slot === 'audio' ? s.live.audio : mediaAt(s.live, slot)));
  const playlist = useApp((s) => (slot === 'audio' ? s.live.audio?.playlist : undefined));
  const { transport, edit, audioStep, setUI } = useApp.getState();
  const timed = !!cur && (cur.item.kind === 'video' || cur.item.kind === 'audio');
  const now = useNow(timed && cur.playback.playing, 200);
  if (!cur || !timed) return null;

  const { item, playback } = cur;
  // Times are those of the clip: the part of the file between its in and out points.
  const duration = clipLength(item);
  const pos = positionAt(playback, duration, item.loop, playback.playing ? now : playback.at);
  const ended = !item.loop && !!duration && pos >= duration;
  const playing = playback.playing && !ended;
  // A screen's own video is named for its screen, so two transports can be told apart.
  const label = slot === 'audio' ? 'Audio' : where ? `${where} video` : 'Video';
  const patch = (p: Partial<typeof item>) => edit((d) => void Object.assign(d.media.find((m) => m.id === item.id) ?? {}, p), `media-${item.id}`);

  return (
    <div className={`media-transport ${slot === 'audio' ? 'audio' : 'media'}`} aria-label={`${label} transport`} data-target={slot}>
      <div className="transport-head">
        <span className="panel-sub">{label}</span>
        <span className="ellipsis">{item.name}</span>
        <span className="transport-time">
          {formatTime(pos)}
          {duration ? <em> / {formatTime(duration)}</em> : null}
        </span>
      </div>
      {playlist && (
        <div className="transport-playlist" title="Playing from an audio playlist">
          <span className="ellipsis">{playlist.name}</span>
          <span>{playlist.index + 1} of {playlist.order.length}</span>
        </div>
      )}
      <input
        type="range"
        className="scrub"
        aria-label={`${label} position`}
        min={0}
        max={duration ?? Math.max(pos, 1)}
        step={0.05}
        value={Math.min(pos, duration ?? pos)}
        disabled={!duration}
        onChange={(e) => transport(slot, { type: 'seek', time: Number(e.target.value) })}
      />
      <div className="transport-buttons">
        {playlist ? (
          <button className="icon-btn" title="Previous track (or back to the start of this one)" aria-label="Previous track" onClick={() => audioStep(-1)}>
            <SkipBack size={15} />
          </button>
        ) : (
          <button className="icon-btn" title="Back to the start" aria-label={`Restart ${label.toLowerCase()}`} onClick={() => transport(slot, { type: 'restart' })}>
            <RotateCcw size={15} />
          </button>
        )}
        <button
          className="btn transport-play"
          title={playing ? 'Pause' : 'Play'}
          aria-label={playing ? `Pause ${label.toLowerCase()}` : `Play ${label.toLowerCase()}`}
          onClick={() => transport(slot, { type: 'toggle' })}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        {playlist ? (
          <button className="icon-btn" title="Next track" aria-label="Next track" onClick={() => audioStep(1)}>
            <SkipForward size={15} />
          </button>
        ) : (
          <button
            className={`icon-btn ${item.loop ? 'on' : ''}`}
            title={item.loop ? 'Looping — click to play once' : 'Plays once — click to loop'}
            aria-label="Loop"
            aria-pressed={item.loop}
            onClick={() => patch({ loop: !item.loop })}
          >
            <Repeat size={15} />
          </button>
        )}
        <button
          className={`icon-btn ${isTrimmed(item) ? 'on' : ''}`}
          title={isTrimmed(item) ? 'Trimmed — click to change its start and end' : 'Trim: play only part of this file'}
          aria-label={`Trim ${label.toLowerCase()}`}
          onClick={() => setUI({ dialog: 'trim', mediaId: item.id })}
        >
          <Scissors size={15} />
        </button>
        <span className="grow" />
        <button
          className="icon-btn"
          title={item.muted ? 'Sound is off — click to turn it on' : 'Mute'}
          aria-label={item.muted ? 'Unmute' : 'Mute'}
          aria-pressed={!item.muted}
          onClick={() => patch({ muted: !item.muted })}
        >
          {item.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <input
          type="range"
          className="volume"
          aria-label={`${label} volume`}
          min={0}
          max={1}
          step={0.05}
          value={item.muted ? 0 : (item.volume ?? 1)}
          onChange={(e) => {
            const v = Number(e.target.value);
            patch({ volume: v, muted: v === 0 });
          }}
        />
      </div>
    </div>
  );
}
