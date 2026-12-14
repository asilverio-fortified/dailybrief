import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useApp } from '../store/store';
import { useMediaUrl } from '../store/mediaStore';
import { clipEnd, clipLength, clipStart, formatTenths, isTrimmed, parseTime, trimPoints } from '../lib/playback';
import { Modal } from './ui';

/** A time that can be typed ("1:05.3" or seconds); commits when left or on Enter. */
function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (seconds: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const v = draft === null ? null : parseTime(draft);
    if (v !== null) onCommit(v);
    setDraft(null);
  };
  return (
    <label className="field trim-field">
      <span>{label}</span>
      <input
        aria-label={label}
        value={draft ?? formatTenths(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

/**
 * In and out points: play only part of a video or audio file. The file is
 * not changed, and the points can be moved or removed at any time.
 */
export function TrimDialog() {
  const id = useApp((s) => s.ui.mediaId);
  const item = useApp((s) => s.doc.media.find((m) => m.id === id));
  const { edit, setUI, setMediaInfo } = useApp.getState();
  const url = useMediaUrl(item && (item.kind === 'video' || item.kind === 'audio') ? item.id : null);
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [time, setTime] = useState(() => (item ? clipStart(item) : 0));
  const [playing, setPlaying] = useState(false);
  const close = () => setUI({ dialog: null, mediaId: null });

  const duration = item?.duration;
  const start = item ? clipStart(item) : 0;
  const end = item ? clipEnd(item) : undefined;

  // The preview plays the clip as it will be shown: it stops at the out point.
  useEffect(() => {
    const el = ref.current;
    if (!el || !playing) return;
    const timer = setInterval(() => {
      setTime(el.currentTime);
      if (end !== undefined && el.currentTime >= end - 0.02) {
        el.pause();
        el.currentTime = end;
        setTime(end);
      }
    }, 50);
    return () => clearInterval(timer);
  }, [playing, end]);

  if (!item || (item.kind !== 'video' && item.kind !== 'audio')) return null;

  const set = (a: number | undefined, b: number | undefined) =>
    edit((d) => {
      const m = d.media.find((x) => x.id === item.id);
      if (!m) return;
      const points = trimPoints(a, b, m.duration);
      if (points.inPoint === undefined) delete m.inPoint;
      else m.inPoint = points.inPoint;
      if (points.outPoint === undefined) delete m.outPoint;
      else m.outPoint = points.outPoint;
    }, `trim-${item.id}`);
  const seek = (t: number) => {
    const el = ref.current;
    const to = Math.max(0, duration ? Math.min(t, duration) : t);
    if (el) el.currentTime = to;
    setTime(to);
  };
  const toggle = () => {
    const el = ref.current;
    if (!el) return;
    if (!el.paused) return el.pause();
    // From outside the clip, or from its end, play starts at the in point.
    if (el.currentTime < start - 0.02 || (end !== undefined && el.currentTime >= end - 0.05)) el.currentTime = start;
    void el.play().catch(() => {});
  };

  const pct = (t: number) => (duration ? `${(Math.min(Math.max(t, 0), duration) / duration) * 100}%` : '0%');
  const length = clipLength(item);
  const media = {
    ref,
    src: url ?? undefined,
    preload: 'auto' as const,
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      setMediaInfo(item.id, { duration: e.currentTarget.duration });
      e.currentTarget.currentTime = start;
    },
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onSeeked: (e: React.SyntheticEvent<HTMLMediaElement>) => setTime(e.currentTarget.currentTime),
  };

  return (
    <Modal title={`Trim — ${item.name}`} onClose={close} width={640} footer={<button className="btn primary" onClick={close}>Done</button>}>
      {item.kind === 'video' ? <video className="trim-preview" playsInline {...media} /> : <audio {...media} />}
      {!url && <p className="hint">Loading…</p>}

      <div className="trim-bar" aria-hidden>
        <i className="trim-keep" style={{ left: pct(start), right: duration && end !== undefined ? `${100 - (end / duration) * 100}%` : 0 }} />
        <i className="trim-head" style={{ left: pct(time) }} />
      </div>
      <input
        type="range"
        className="scrub trim-scrub"
        aria-label="Position in the file"
        min={0}
        max={duration ?? 1}
        step={0.05}
        value={Math.min(time, duration ?? time)}
        disabled={!duration}
        onChange={(e) => seek(Number(e.target.value))}
      />

      <div className="row wrap trim-tools">
        <button className="btn transport-play" onClick={toggle} disabled={!url} aria-label={playing ? 'Pause preview' : 'Play preview'}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <span className="trim-time" aria-label="Preview position">{formatTenths(time)}{duration ? <em> / {formatTenths(duration)}</em> : null}</span>
        <span className="grow" />
        <button className="btn" disabled={!duration} onClick={() => set(time, end !== undefined && duration && end < duration ? end : undefined)} title="Start playing from where the preview is now">
          Start here
        </button>
        <button className="btn" disabled={!duration || time <= start} onClick={() => set(start, time)} title="Stop playing where the preview is now">
          End here
        </button>
      </div>

      <div className="row wrap trim-points">
        <TimeField
          label="Start"
          value={start}
          onCommit={(v) => {
            set(v, item.outPoint);
            // Show the frame (or the moment) the clip now starts on.
            seek(v);
          }}
        />
        <TimeField
          label="End"
          value={end ?? 0}
          onCommit={(v) => {
            set(start, v);
            seek(v);
          }}
        />
        <div className="field trim-field">
          <span>Plays for</span>
          <output aria-label="Length of the clip">{length !== undefined ? formatTenths(length) : '—'}</output>
        </div>
        <span className="grow" />
        <button className="btn subtle" disabled={!isTrimmed(item)} onClick={() => set(undefined, undefined)}>
          <RotateCcw size={13} /> Whole file
        </button>
      </div>
      <p className="hint">
        Only the part between Start and End plays, and a loop runs between them. The file itself is not changed.
        {item.kind === 'audio' || !item.muted ? ' The preview is heard through this computer, like any other sound.' : ''}
      </p>
    </Modal>
  );
}
