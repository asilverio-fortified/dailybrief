import { Pause, Play, Repeat, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useApp } from '../store/store';
import { useNow } from '../engine/Stage';
import { formatTime, positionAt } from '../lib/playback';

/** Play / pause / scrub / volume for the live video or the audio track. */
export function Transport({ slot }: { slot: 'media' | 'audio' }) {
  const cur = useApp((s) => s.live[slot]);
  const { transport, edit } = useApp.getState();
  const timed = !!cur && (cur.item.kind === 'video' || cur.item.kind === 'audio');
  const now = useNow(timed && cur.playback.playing, 200);
  if (!cur || !timed) return null;

  const { item, playback } = cur;
  const duration = item.duration;
  const pos = positionAt(playback, duration, item.loop, playback.playing ? now : playback.at);
  const ended = !item.loop && !!duration && pos >= duration;
  const playing = playback.playing && !ended;
  const label = slot === 'audio' ? 'Audio' : 'Video';
  const patch = (p: Partial<typeof item>) => edit((d) => void Object.assign(d.media.find((m) => m.id === item.id) ?? {}, p), `media-${item.id}`);

  return (
    <div className={`media-transport ${slot}`} aria-label={`${label} transport`}>
      <div className="transport-head">
        <span className="panel-sub">{label}</span>
        <span className="ellipsis">{item.name}</span>
        <span className="transport-time">
          {formatTime(pos)}
          {duration ? <em> / {formatTime(duration)}</em> : null}
        </span>
      </div>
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
        <button className="icon-btn" title="Back to the start" aria-label={`Restart ${label.toLowerCase()}`} onClick={() => transport(slot, { type: 'restart' })}>
          <RotateCcw size={15} />
        </button>
        <button
          className="btn transport-play"
          title={playing ? 'Pause' : 'Play'}
          aria-label={playing ? `Pause ${label.toLowerCase()}` : `Play ${label.toLowerCase()}`}
          onClick={() => transport(slot, { type: 'toggle' })}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <button
          className={`icon-btn ${item.loop ? 'on' : ''}`}
          title={item.loop ? 'Looping — click to play once' : 'Plays once — click to loop'}
          aria-label="Loop"
          aria-pressed={item.loop}
          onClick={() => patch({ loop: !item.loop })}
        >
          <Repeat size={15} />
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
