import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Image, MessageSquare, Music, Pause, Pencil, Play, Plus, Repeat, RotateCcw, Shapes, Square, Trash2, Upload, Video, Zap } from 'lucide-react';
import type { MediaItem, MessageDef, TimerDef, VideoInput } from '../types';
import { useApp, type DockTab } from '../store/store';
import { deleteBlob, importMediaFile } from '../store/mediaStore';
import { cameraError, cameraLabel, camerasAvailable, listCameras, type CameraDevice } from '../store/camera';
import { VideoInputView } from '../engine/VideoInput';
import { ScaledStage, useNow } from '../engine/Stage';
import { MediaThumb, SlideView } from '../engine/SlideView';
import { messageFields, timerSeconds, timerText } from '../lib/timers';
import { makeSlide, makeTextElement, uid } from '../lib/util';
import { formatTime, isForeground } from '../lib/playback';
import { describeAction, MEDIA_DRAG } from '../lib/actions';
import { InlineEdit, useContextMenu } from './ui';

// ---------------------------------------------------------------- media ----

function MediaBin() {
  const all = useApp((s) => s.doc.media);
  const media = all.filter((m) => m.kind !== 'audio');
  const liveMediaId = useApp((s) => s.live.media?.item.id ?? null);
  const { edit, triggerMedia, clear } = useApp.getState();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [openMenu, menuEl] = useContextMenu();

  const importFiles = async (files: FileList | File[]) => {
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        const item = await importMediaFile(file);
        if (item) edit((d) => void d.media.push(item));
      }
    } finally {
      setBusy(false);
    }
  };

  const patch = (id: string, p: Partial<MediaItem>) =>
    edit((d) => void Object.assign(d.media.find((m) => m.id === id)!, p));

  return (
    <div
      className={`dock-body media-bin ${over ? 'drag-over' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files);
      }}
    >
      <button className="media-cell import" onClick={() => fileRef.current?.click()} disabled={busy}>
        <Upload size={20} />
        <span>{busy ? 'Importing…' : 'Import media'}</span>
        <small>or drop images / videos</small>
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void importFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {media.map((m) => (
        <button
          key={m.id}
          className={`media-cell ${liveMediaId === m.id ? 'live' : ''}`}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(MEDIA_DRAG, m.id);
            e.dataTransfer.effectAllowed = 'copy';
          }}
          onClick={() => (liveMediaId === m.id ? clear('media') : triggerMedia(m.id))}
          onContextMenu={(e) =>
            openMenu(e, [
              { label: `Scale: ${m.fit === 'cover' ? 'Fill ✓' : 'Fill'}`, onClick: () => patch(m.id, { fit: 'cover' }) },
              { label: `Scale: ${m.fit === 'contain' ? 'Fit ✓' : 'Fit'}`, onClick: () => patch(m.id, { fit: 'contain' }) },
              ...(m.kind === 'video'
                ? [
                    { label: '', separator: true },
                    {
                      label: `Background — loops silently under slides${isForeground(m) ? '' : ' ✓'}`,
                      onClick: () => patch(m.id, { role: 'background', loop: true, muted: true }),
                    },
                    {
                      label: `Foreground — plays once with sound${isForeground(m) ? ' ✓' : ''}`,
                      onClick: () => patch(m.id, { role: 'foreground', loop: false, muted: false }),
                    },
                    { label: '', separator: true },
                    { label: m.loop ? 'Loop ✓' : 'Loop', onClick: () => patch(m.id, { loop: !m.loop }) },
                    { label: m.muted ? 'Sound off ✓' : 'Sound off', onClick: () => patch(m.id, { muted: !m.muted }) },
                    {
                      label: `At the end: ${m.endAction === 'hold' ? 'hold the last frame ✓' : 'hold the last frame'}`,
                      onClick: () => patch(m.id, { endAction: m.endAction === 'hold' ? 'clear' : 'hold' }),
                    },
                  ]
                : []),
              { label: '', separator: true },
              {
                label: 'Delete',
                danger: true,
                onClick: () => {
                  edit((d) => void (d.media = d.media.filter((x) => x.id !== m.id)));
                  if (m.kind !== 'generated') void deleteBlob(m.id);
                },
              },
            ])
          }
          title={m.name}
        >
          <MediaThumb item={m} />
          <span className="media-name ellipsis">{m.name}</span>
          {m.kind === 'video' && (
            <span className={`media-kind ${isForeground(m) ? 'fg' : ''}`}>
              {isForeground(m) ? 'FOREGROUND' : 'VIDEO'}{m.duration ? ` ${formatTime(m.duration)}` : ''}
            </span>
          )}
        </button>
      ))}
      {menuEl}
    </div>
  );
}

// --------------------------------------------------------- video inputs ----

function VideoBin() {
  const inputs = useApp((s) => s.doc.videoInputs);
  const liveId = useApp((s) => s.live.video?.input.id ?? null);
  const { edit, triggerVideo, clear } = useApp.getState();
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const available = camerasAvailable();

  useEffect(() => {
    if (!available) return;
    let alive = true;
    const refresh = () => void listCameras().then((list) => alive && setDevices(list), () => {});
    refresh();
    navigator.mediaDevices.addEventListener?.('devicechange', refresh);
    return () => {
      alive = false;
      navigator.mediaDevices.removeEventListener?.('devicechange', refresh);
    };
  }, [available]);

  const patch = (id: string, p: Partial<VideoInput>) =>
    edit((d) => void Object.assign(d.videoInputs.find((v) => v.id === id)!, p));

  const add = async () => {
    setBusy(true);
    setProblem(null);
    try {
      // Asks for camera access the first time; names are hidden until then.
      const list = await listCameras(true);
      setDevices(list);
      if (!list.length) {
        setProblem('No camera or capture device was found on this computer.');
        return;
      }
      const used = new Set(useApp.getState().doc.videoInputs.map((v) => v.deviceId));
      const device = list.find((d) => !used.has(d.deviceId)) ?? list[0];
      const label = cameraLabel(device.label);
      edit((d) => void d.videoInputs.push({ id: uid(), name: label || `Camera ${d.videoInputs.length + 1}`, deviceId: device.deviceId, deviceLabel: label, fit: 'cover', mirror: false }));
    } catch (err) {
      setProblem(`${cameraError(err)}. Allow camera access for this app, then try again.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dock-body video-bin">
      {inputs.map((v) => {
        const live = liveId === v.id;
        // The stored id can be out of date (see camera.ts); the device is then found by its name.
        const device = devices.find((d) => d.deviceId === v.deviceId) ?? devices.find((d) => cameraLabel(d.label) === v.deviceLabel);
        return (
          <div key={v.id} className={`video-card ${live ? 'live' : ''}`} data-video-input={v.id}>
            <button
              className="video-thumb"
              aria-label={live ? `Take ${v.name} off screen` : `Send ${v.name} to the screens`}
              title={live ? 'On screen — click to clear' : 'Click to send to the screens'}
              onClick={() => (live ? clear('video') : triggerVideo(v.id))}
            >
              <ScaledStage width={160}>
                <VideoInputView input={v} status />
              </ScaledStage>
              {live && <span className="badge live">LIVE</span>}
            </button>
            <div className="video-card-side">
            <div className="video-card-row">
              <InlineEdit value={v.name} onCommit={(name) => patch(v.id, { name })} />
              <span className="grow" />
              <button
                className="icon-btn"
                aria-label={`Delete ${v.name}`}
                title="Remove this input"
                onClick={() => edit((d) => void (d.videoInputs = d.videoInputs.filter((x) => x.id !== v.id)))}
              >
                <Trash2 size={14} />
              </button>
            </div>
            <select
              aria-label={`${v.name} device`}
              value={device?.deviceId ?? v.deviceId}
              onChange={(e) => {
                const picked = devices.find((d) => d.deviceId === e.target.value);
                if (picked) patch(v.id, { deviceId: picked.deviceId, deviceLabel: cameraLabel(picked.label) });
              }}
            >
              {!device && <option value={v.deviceId}>{v.deviceLabel || 'Camera'}{devices.length ? ' (not connected)' : ''}</option>}
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>{cameraLabel(d.label)}</option>
              ))}
            </select>
            <div className="video-card-row">
              <div className="seg" role="group" aria-label={`${v.name} scaling`}>
                <button className={v.fit === 'cover' ? 'on' : ''} aria-pressed={v.fit === 'cover'} title="Fill the screen, cropping the edges" onClick={() => patch(v.id, { fit: 'cover' })}>Fill</button>
                <button className={v.fit === 'contain' ? 'on' : ''} aria-pressed={v.fit === 'contain'} title="Show the whole picture" onClick={() => patch(v.id, { fit: 'contain' })}>Fit</button>
              </div>
              <span className="grow" />
              <label className="toggle" title="Flip left to right">
                <input type="checkbox" checked={v.mirror} onChange={(e) => patch(v.id, { mirror: e.target.checked })} />
                <span>Mirror</span>
              </label>
            </div>
            </div>
          </div>
        );
      })}
      <div className="video-add">
        <button className="media-cell import" onClick={() => void add()} disabled={busy || !available}>
          <Video size={20} />
          <span>{busy ? 'Looking…' : 'Add camera'}</span>
          <small>webcam or capture device</small>
        </button>
      </div>
      {(problem || !available || !inputs.length) && (
        <p className="hint video-hint" role={problem ? 'alert' : undefined}>
          {problem ??
            (!available
              ? 'Cameras can only be opened from the desktop app, or with the operator open on this computer (localhost).'
              : 'A camera, or an HDMI / SDI feed through a capture device, shown under the slides: lyrics over the band, IMAG, or a second room. It sits below media and slides, and Looks decide which screens get it.')}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- audio ----

function AudioBin() {
  const all = useApp((s) => s.doc.media);
  const tracks = all.filter((m) => m.kind === 'audio');
  const liveId = useApp((s) => s.live.audio?.item.id ?? null);
  const { edit, triggerAudio, clear } = useApp.getState();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const importFiles = async (files: FileList | File[]) => {
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('audio/')) continue;
        const item = await importMediaFile(file);
        if (item) edit((d) => void d.media.push(item));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`dock-body dock-list audio-bin ${over ? 'drag-over' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files);
      }}
    >
      {tracks.map((m) => {
        const live = liveId === m.id;
        return (
          <div
            key={m.id}
            className={`timer-row audio-row ${live ? 'running' : ''}`}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(MEDIA_DRAG, m.id);
              e.dataTransfer.effectAllowed = 'copy';
            }}
          >
            <button
              className="icon-btn"
              aria-label={live ? `Stop ${m.name}` : `Play ${m.name}`}
              title={live ? 'Stop' : 'Play'}
              onClick={() => (live ? clear('audio') : triggerAudio(m.id))}
            >
              {live ? <Square size={14} /> : <Play size={15} />}
            </button>
            <InlineEdit value={m.name} onCommit={(name) => edit((d) => void (d.media.find((x) => x.id === m.id)!.name = name))} />
            <span className="muted">{m.duration ? formatTime(m.duration) : ''}</span>
            <span className="grow" />
            <button
              className={`icon-btn ${m.loop ? 'on' : ''}`}
              aria-label={`Loop ${m.name}`}
              aria-pressed={m.loop}
              title={m.loop ? 'Looping' : 'Plays once'}
              onClick={() => edit((d) => void (d.media.find((x) => x.id === m.id)!.loop = !m.loop))}
            >
              <Repeat size={14} />
            </button>
            <button
              className="icon-btn"
              aria-label={`Delete ${m.name}`}
              onClick={() => {
                if (live) clear('audio');
                edit((d) => void (d.media = d.media.filter((x) => x.id !== m.id)));
                void deleteBlob(m.id);
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        );
      })}
      <button className="btn subtle add-row" onClick={() => fileRef.current?.click()} disabled={busy}>
        <Upload size={14} /> {busy ? 'Importing…' : 'Import audio'}
      </button>
      {!tracks.length && <p className="hint">Walk-in music, backing tracks, stingers. Sound plays from this computer; outputs stay silent.</p>}
      <input
        ref={fileRef}
        type="file"
        accept="audio/*"
        aria-label="Audio files to import"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void importFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

// --------------------------------------------------------------- timers ----

function parseDuration(text: string): number | null {
  const parts = text.trim().split(':').map((p) => Number(p));
  if (!parts.length || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function durationLabel(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function TimerRow({ def }: { def: TimerDef }) {
  const rt = useApp((s) => s.live.timers[def.id]);
  const stageTimer = useApp((s) => s.doc.settings.stage.timerId);
  const { edit, timerStart, timerPause, timerReset } = useApp.getState();
  const running = rt?.status === 'running';
  const now = useNow(running || def.type === 'countdownTo', 250);
  const seconds = timerSeconds(def, rt, now);
  const patch = (p: Partial<TimerDef>) => edit((d) => void Object.assign(d.timers.find((t) => t.id === def.id)!, p));
  const [durDraft, setDurDraft] = useState<string | null>(null);

  return (
    <div className={`timer-row ${running ? 'running' : ''}`}>
      <InlineEdit className="timer-name" value={def.name} onCommit={(name) => patch({ name })} />
      <select value={def.type} onChange={(e) => patch({ type: e.target.value as TimerDef['type'] })} aria-label="Timer type">
        <option value="countdown">Countdown</option>
        <option value="countdownTo">Count to time</option>
        <option value="elapsed">Elapsed</option>
      </select>
      {def.type === 'countdown' && (
        <input
          className="timer-dur"
          aria-label="Duration (m:ss)"
          value={durDraft ?? durationLabel(def.duration)}
          onChange={(e) => setDurDraft(e.target.value)}
          onBlur={() => {
            const v = durDraft !== null ? parseDuration(durDraft) : null;
            if (v !== null) patch({ duration: v });
            setDurDraft(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      )}
      {def.type === 'countdownTo' && (
        <input className="timer-dur" type="time" aria-label="Target time" value={def.target} onChange={(e) => patch({ target: e.target.value })} />
      )}
      {def.type === 'elapsed' && <span className="timer-dur muted">—</span>}
      <span className={`timer-value ${def.type !== 'elapsed' && seconds <= 0 ? 'over' : ''}`}>{timerText(def, rt, now)}</span>
      {def.type !== 'countdownTo' ? (
        <div className="timer-actions">
          {running ? (
            <button className="btn" onClick={() => timerPause(def.id)} aria-label={`Pause ${def.name}`}><Pause size={14} /></button>
          ) : (
            <button className="btn primary" onClick={() => timerStart(def.id)} aria-label={`Start ${def.name}`}><Play size={14} /></button>
          )}
          <button className="btn" onClick={() => timerReset(def.id)} aria-label={`Reset ${def.name}`}><RotateCcw size={14} /></button>
        </div>
      ) : (
        <div className="timer-actions muted">always live</div>
      )}
      <label className="toggle small" title="Allow the countdown to run past zero">
        <input type="checkbox" checked={def.allowOverrun} disabled={def.type === 'elapsed'} onChange={(e) => patch({ allowOverrun: e.target.checked })} />
        <span>Overrun</span>
      </label>
      <label className="toggle small" title="Show this timer on the stage display">
        <input
          type="checkbox"
          checked={stageTimer === def.id}
          onChange={(e) => edit((d) => void (d.settings.stage.timerId = e.target.checked ? def.id : null))}
        />
        <span>Stage</span>
      </label>
      <code className="token" title="Type this in any slide or message to show the timer">{`{timer:${def.name}}`}</code>
      <button
        className="icon-btn"
        aria-label={`Delete ${def.name}`}
        onClick={() => {
          timerReset(def.id);
          edit((d) => {
            d.timers = d.timers.filter((t) => t.id !== def.id);
            if (d.settings.stage.timerId === def.id) d.settings.stage.timerId = null;
          });
        }}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

function Timers() {
  const timers = useApp((s) => s.doc.timers);
  const { edit } = useApp.getState();
  return (
    <div className="dock-body dock-list">
      {timers.map((t) => (
        <TimerRow key={t.id} def={t} />
      ))}
      <button
        className="btn subtle add-row"
        onClick={() =>
          edit((d) => {
            d.timers.push({ id: uid(), name: `Timer ${d.timers.length + 1}`, type: 'countdown', duration: 300, target: '10:00', allowOverrun: false });
          })
        }
      >
        <Plus size={14} /> New timer
      </button>
    </div>
  );
}

// ------------------------------------------------------------- messages ----

function MessageRow({ def }: { def: MessageDef }) {
  const isLive = useApp((s) => s.live.message?.messageId === def.id);
  const { edit, showMessage, clear } = useApp.getState();
  const [values, setValues] = useState<Record<string, string>>({});
  const fields = messageFields(def.template);
  const patch = (p: Partial<MessageDef>) => edit((d) => void Object.assign(d.messages.find((m) => m.id === def.id)!, p), `msg-${def.id}`);

  return (
    <div className={`message-row ${isLive ? 'live' : ''}`}>
      <InlineEdit className="timer-name" value={def.name} onCommit={(name) => patch({ name })} />
      <input
        className="message-template"
        value={def.template}
        aria-label="Message template"
        onChange={(e) => patch({ template: e.target.value })}
        placeholder="Text with {Fields} in braces"
      />
      {fields.map((f) => (
        <input
          key={f}
          className="message-field"
          placeholder={f}
          aria-label={f}
          value={values[f] ?? ''}
          onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
          onKeyDown={(e) => e.key === 'Enter' && showMessage(def, values)}
        />
      ))}
      <select value={def.position} onChange={(e) => patch({ position: e.target.value as MessageDef['position'] })} aria-label="Position">
        <option value="top">Top</option>
        <option value="center">Center</option>
        <option value="bottom">Bottom</option>
      </select>
      {isLive ? (
        <button className="btn danger" onClick={() => clear('messages')}>Hide</button>
      ) : (
        <button className="btn primary" onClick={() => showMessage(def, values)}>Show</button>
      )}
      <button className="icon-btn" aria-label={`Delete ${def.name}`} onClick={() => edit((d) => void (d.messages = d.messages.filter((m) => m.id !== def.id)))}>
        <Trash2 size={14} />
      </button>
    </div>
  );
}

function Messages() {
  const messages = useApp((s) => s.doc.messages);
  const { edit } = useApp.getState();
  return (
    <div className="dock-body dock-list">
      {messages.map((m) => (
        <MessageRow key={m.id} def={m} />
      ))}
      <button
        className="btn subtle add-row"
        onClick={() =>
          edit((d) => {
            d.messages.push({
              id: uid(), name: `Message ${d.messages.length + 1}`, template: 'Your message for {Name}',
              position: 'bottom', background: 'rgba(15,23,42,0.92)', color: '#ffffff', fontSize: 54,
            });
          })
        }
      >
        <Plus size={14} /> New message
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- props ----

function Props() {
  const props = useApp((s) => s.doc.props);
  const liveIds = useApp((s) => s.live.props);
  const { edit, toggleProp, setUI } = useApp.getState();
  const [openMenu, menuEl] = useContextMenu();
  return (
    <div className="dock-body media-bin">
      <button
        className="media-cell import"
        onClick={() => {
          const id = uid();
          const slide = makeSlide(null);
          slide.elements.push(makeTextElement('New prop', null, { x: 60, y: 940, w: 700, h: 90 }));
          slide.elements[0].style!.fontSize = 48;
          slide.elements[0].style!.align = 'left';
          edit((d) => void d.props.push({ id, name: `Prop ${d.props.length + 1}`, slide }));
          setUI({ view: 'edit', editTarget: { kind: 'prop', propId: id }, elementId: null });
        }}
      >
        <Plus size={20} />
        <span>New prop</span>
        <small>logos, bugs, overlays</small>
      </button>
      {props.map((p) => {
        const on = liveIds.some((x) => x.id === p.id);
        const editProp = () => setUI({ view: 'edit', editTarget: { kind: 'prop', propId: p.id }, elementId: null });
        return (
          <button
            key={p.id}
            className={`media-cell ${on ? 'live' : ''}`}
            onClick={() => toggleProp(p.id)}
            onContextMenu={(e) =>
              openMenu(e, [
                { label: 'Edit Prop', onClick: editProp },
                {
                  label: 'Delete',
                  danger: true,
                  onClick: () => {
                    if (on) toggleProp(p.id);
                    edit((d) => void (d.props = d.props.filter((x) => x.id !== p.id)));
                  },
                },
              ])
            }
          >
            <ScaledStage width={150} className="checker">
              <SlideView slide={p.slide} />
            </ScaledStage>
            <span className="media-name ellipsis">{p.name}</span>
            <span
              className="media-edit"
              role="button"
              tabIndex={0}
              aria-label={`Edit ${p.name}`}
              onClick={(e) => {
                e.stopPropagation();
                editProp();
              }}
            >
              <Pencil size={12} />
            </span>
          </button>
        );
      })}
      {menuEl}
    </div>
  );
}

// --------------------------------------------------------------- macros ----

function Macros() {
  const doc = useApp((s) => s.doc);
  const { runMacro, setUI } = useApp.getState();
  const [ran, setRan] = useState<string | null>(null);

  useEffect(() => {
    if (!ran) return;
    const t = setTimeout(() => setRan(null), 600);
    return () => clearTimeout(t);
  }, [ran]);

  return (
    <div className="dock-body macro-bin">
      {doc.macros.map((m) => {
        const steps = m.actions.map((a) => describeAction(a, doc) ?? 'Missing target');
        return (
          <button
            key={m.id}
            className={`macro-btn ${ran === m.id ? 'ran' : ''}`}
            data-macro={m.id}
            style={{ ['--macro' as string]: m.color }}
            title={steps.length ? steps.join('\n') : 'This macro does nothing yet'}
            onClick={() => {
              runMacro(m.id);
              setRan(m.id);
            }}
          >
            <Zap size={15} />
            <span className="macro-name ellipsis">{m.name}</span>
            <small>{steps.length === 1 ? '1 action' : `${steps.length} actions`}</small>
          </button>
        );
      })}
      <button className="macro-btn edit" onClick={() => setUI({ dialog: 'macros' })}>
        <Pencil size={15} />
        <span className="macro-name">Edit macros…</span>
        <small>{doc.macros.length ? 'change, add, colour' : 'one button, several actions'}</small>
      </button>
    </div>
  );
}

// ----------------------------------------------------------------- dock ----

const TABS: { id: DockTab; label: string; icon: typeof Image }[] = [
  { id: 'media', label: 'Media', icon: Image },
  { id: 'video', label: 'Video', icon: Video },
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'timers', label: 'Timers', icon: Clock },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'props', label: 'Props', icon: Shapes },
  { id: 'macros', label: 'Macros', icon: Zap },
];

export function Dock() {
  const tab = useApp((s) => s.ui.dockTab);
  const open = useApp((s) => s.ui.dockOpen);
  const { setUI } = useApp.getState();
  return (
    <section className={`dock ${open ? '' : 'collapsed'}`}>
      <div className="dock-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id && open}
            className={`dock-tab ${tab === t.id && open ? 'active' : ''}`}
            onClick={() => setUI({ dockTab: t.id, dockOpen: true })}
          >
            <t.icon size={14} />
            {t.label}
          </button>
        ))}
        <span className="grow" />
        <button className="icon-btn" onClick={() => setUI({ dockOpen: !open })} aria-label={open ? 'Collapse' : 'Expand'}>
          {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>
      {open && (
        <>
          {tab === 'media' && <MediaBin />}
          {tab === 'video' && <VideoBin />}
          {tab === 'audio' && <AudioBin />}
          {tab === 'timers' && <Timers />}
          {tab === 'messages' && <Messages />}
          {tab === 'props' && <Props />}
          {tab === 'macros' && <Macros />}
        </>
      )}
    </section>
  );
}
