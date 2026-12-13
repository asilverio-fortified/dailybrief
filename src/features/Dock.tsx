import { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Image, MessageSquare, Pause, Pencil, Play, Plus, RotateCcw, Shapes, Trash2, Upload } from 'lucide-react';
import type { MediaItem, MessageDef, TimerDef } from '../types';
import { useApp, type DockTab } from '../store/store';
import { deleteBlob, importMediaFile } from '../store/mediaStore';
import { ScaledStage, useNow } from '../engine/Stage';
import { MediaThumb, SlideView } from '../engine/SlideView';
import { messageFields, timerSeconds, timerText } from '../lib/timers';
import { makeSlide, makeTextElement, uid } from '../lib/util';
import { InlineEdit, useContextMenu } from './ui';

// ---------------------------------------------------------------- media ----

function MediaBin() {
  const media = useApp((s) => s.doc.media);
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
          onClick={() => (liveMediaId === m.id ? clear('media') : triggerMedia(m.id))}
          onContextMenu={(e) =>
            openMenu(e, [
              { label: `Scale: ${m.fit === 'cover' ? 'Fill ✓' : 'Fill'}`, onClick: () => patch(m.id, { fit: 'cover' }) },
              { label: `Scale: ${m.fit === 'contain' ? 'Fit ✓' : 'Fit'}`, onClick: () => patch(m.id, { fit: 'contain' }) },
              ...(m.kind === 'video'
                ? [
                    { label: m.loop ? 'Loop ✓' : 'Loop', onClick: () => patch(m.id, { loop: !m.loop }) },
                    { label: m.muted ? 'Muted ✓' : 'Muted', onClick: () => patch(m.id, { muted: !m.muted }) },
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
          {m.kind === 'video' && <span className="media-kind">VIDEO</span>}
        </button>
      ))}
      {menuEl}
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

// ----------------------------------------------------------------- dock ----

const TABS: { id: DockTab; label: string; icon: typeof Image }[] = [
  { id: 'media', label: 'Media', icon: Image },
  { id: 'timers', label: 'Timers', icon: Clock },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'props', label: 'Props', icon: Shapes },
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
          {tab === 'timers' && <Timers />}
          {tab === 'messages' && <Messages />}
          {tab === 'props' && <Props />}
        </>
      )}
    </section>
  );
}
