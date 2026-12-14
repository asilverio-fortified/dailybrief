import { useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Eraser, Image, Layers, LayoutDashboard, LayoutGrid, ListMusic, MessageSquare, Music, Play, Plus, Send, Shapes, Trash2, Video, X, Zap } from 'lucide-react';
import type { Action, ActionType, ID, Slide } from '../types';
import { useApp } from '../store/store';
import { ACTION_KINDS, ACTION_LAYERS, LAYER_LABELS, TIMER_OPS, actionMessageFields, cloneActions, describeAction, macroLoops, newAction, newMacro } from '../lib/actions';
import { PALETTE, slideText, uid } from '../lib/util';
import { describeTransition } from '../lib/transitions';
import { InlineEdit, Modal, NumberField, Toggle } from './ui';

const ICONS: Record<ActionType, typeof Image> = {
  media: Image,
  scene: LayoutGrid,
  audio: Music,
  audioPlaylist: ListMusic,
  video: Video,
  clear: Eraser,
  timer: Clock,
  prop: Shapes,
  message: MessageSquare,
  look: Layers,
  stageLayout: LayoutDashboard,
  stageMessage: Send,
  macro: Zap,
};

export function ActionIcon({ type, size = 14 }: { type: ActionType; size?: number }) {
  const Icon = ICONS[type];
  return <Icon size={size} />;
}

type Change = (fn: (list: Action[]) => void, coalesce?: string) => void;

/** A select that shows "Choose…" when what the action pointed at has been deleted. */
function Pick({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  onChange: (id: string) => void;
}) {
  const known = options.some((o) => o.id === value);
  return (
    <select aria-label={label} className={known ? '' : 'missing'} value={known ? value : ''} onChange={(e) => e.target.value && onChange(e.target.value)}>
      {!known && <option value="">Choose…</option>}
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.name}</option>
      ))}
    </select>
  );
}

function ActionRow({ a, index, count, change, source, macroId }: {
  a: Action;
  index: number;
  count: number;
  change: Change;
  source: 'slide' | 'macro';
  macroId?: ID;
}) {
  const doc = useApp((s) => s.doc);
  const kind = ACTION_KINDS.find((k) => k.type === a.type)!;
  const patch = (p: Partial<Action>, key?: string) =>
    change((list) => {
      const t = list.find((x) => x.id === a.id);
      if (t) Object.assign(t, p);
    }, key ? `action-${key}-${a.id}` : undefined);
  const move = (by: number) =>
    change((list) => {
      const i = list.findIndex((x) => x.id === a.id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
    });
  const stageScreens = doc.screens.filter((s) => s.kind === 'stage');
  const fields = actionMessageFields(a, doc);

  return (
    <div className={`action-row ${describeAction(a, doc) === null ? 'broken' : ''}`} data-action={a.type}>
      <span className="action-kind"><ActionIcon type={a.type} /> {kind.label}</span>
      <div className="action-fields">
        {a.type === 'media' && (
          <>
            <Pick label="Media" value={a.mediaId} options={doc.media.filter((m) => m.kind !== 'audio')} onChange={(mediaId) => patch({ mediaId })} />
            <select aria-label="Which screen" value={a.screenId ?? ''} onChange={(e) => patch({ screenId: e.target.value || null })}>
              <option value="">on every screen</option>
              {doc.screens.filter((sc) => sc.kind === 'audience').map((sc) => (
                <option key={sc.id} value={sc.id}>on {sc.name} only</option>
              ))}
              {a.screenId && !doc.screens.some((sc) => sc.id === a.screenId && sc.kind === 'audience') && <option value={a.screenId}>on a screen that is gone</option>}
            </select>
          </>
        )}
        {a.type === 'scene' && <Pick label="Scene" value={a.sceneId} options={doc.scenes} onChange={(sceneId) => patch({ sceneId })} />}
        {a.type === 'audio' && (
          <Pick label="Audio" value={a.mediaId} options={doc.media.filter((m) => m.kind === 'audio')} onChange={(mediaId) => patch({ mediaId })} />
        )}
        {a.type === 'audioPlaylist' && (
          <Pick label="Audio playlist" value={a.playlistId} options={doc.audioPlaylists} onChange={(playlistId) => patch({ playlistId })} />
        )}
        {a.type === 'video' && <Pick label="Video input" value={a.inputId} options={doc.videoInputs} onChange={(inputId) => patch({ inputId })} />}
        {a.type === 'clear' && (
          <select aria-label="Layer to clear" value={a.layer} onChange={(e) => patch({ layer: e.target.value as typeof a.layer })}>
            {ACTION_LAYERS.filter((l) => source !== 'slide' || l !== 'slide').map((l) => (
              <option key={l} value={l}>{source === 'slide' && l === 'all' ? 'Everything but the slide' : LAYER_LABELS[l]}</option>
            ))}
          </select>
        )}
        {a.type === 'timer' && (
          <>
            <select aria-label="What to do with the timer" value={a.op} onChange={(e) => patch({ op: e.target.value as typeof a.op })}>
              {TIMER_OPS.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
            <Pick label="Timer" value={a.timerId} options={doc.timers} onChange={(timerId) => patch({ timerId })} />
          </>
        )}
        {(a.type === 'prop' || a.type === 'message') && (
          <select aria-label="Show or hide" value={a.op} onChange={(e) => patch({ op: e.target.value as 'show' | 'hide' })}>
            <option value="show">Show</option>
            <option value="hide">Hide</option>
          </select>
        )}
        {a.type === 'prop' && <Pick label="Prop" value={a.propId} options={doc.props} onChange={(propId) => patch({ propId })} />}
        {a.type === 'message' && (
          <>
            <Pick label="Message" value={a.messageId} options={doc.messages} onChange={(messageId) => patch({ messageId, values: {} })} />
            {fields.map((f) => (
              <input
                key={f}
                className="action-value"
                aria-label={f}
                placeholder={f}
                value={a.values?.[f] ?? ''}
                onChange={(e) => patch({ values: { ...a.values, [f]: e.target.value } }, `value-${f}`)}
              />
            ))}
          </>
        )}
        {a.type === 'look' && <Pick label="Look" value={a.lookId} options={doc.looks} onChange={(lookId) => patch({ lookId })} />}
        {a.type === 'stageLayout' && (
          <>
            <Pick label="Stage layout" value={a.layoutId} options={doc.stageLayouts} onChange={(layoutId) => patch({ layoutId })} />
            {(stageScreens.length > 1 || a.screenId) && (
              <select aria-label="Stage screen" value={a.screenId ?? ''} onChange={(e) => patch({ screenId: e.target.value || null })}>
                <option value="">Every stage screen</option>
                {stageScreens.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            )}
          </>
        )}
        {a.type === 'stageMessage' && (
          <input
            className="action-value wide"
            aria-label="Stage message"
            placeholder="Words for the stage (empty clears the message)"
            maxLength={200}
            value={a.text}
            onChange={(e) => patch({ text: e.target.value }, 'text')}
          />
        )}
        {a.type === 'macro' && (
          <Pick
            label="Macro"
            value={a.macroId}
            options={doc.macros.filter((m) => !macroId || !macroLoops(doc, macroId, m.id))}
            onChange={(id) => patch({ macroId: id })}
          />
        )}
      </div>
      <div className="row tools">
        <button className="icon-btn" aria-label="Move up" title="Earlier" disabled={index === 0} onClick={() => move(-1)}><ChevronUp size={14} /></button>
        <button className="icon-btn" aria-label="Move down" title="Later" disabled={index === count - 1} onClick={() => move(1)}><ChevronDown size={14} /></button>
        <button className="icon-btn" aria-label="Remove action" title="Remove" onClick={() => change((list) => void list.splice(list.findIndex((x) => x.id === a.id), 1))}>
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

/** An ordered list of actions with pickers for each. Used for slides and for macros. */
export function ActionsEditor({ actions, change, source, macroId, empty }: {
  actions: Action[];
  change: Change;
  source: 'slide' | 'macro';
  /** macros: the macro being edited, so it cannot be made to run itself. */
  macroId?: ID;
  empty: string;
}) {
  const doc = useApp((s) => s.doc);
  return (
    <div className="actions-editor">
      {actions.map((a, i) => (
        <ActionRow key={a.id} a={a} index={i} count={actions.length} change={change} source={source} macroId={macroId} />
      ))}
      {!actions.length && <p className="hint">{empty}</p>}
      <select
        className="action-add"
        aria-label="Add action"
        value=""
        onChange={(e) => {
          const action = e.target.value ? newAction(e.target.value as ActionType, doc, { macroId }) : null;
          if (action) change((list) => void list.push(action));
        }}
      >
        <option value="">Add an action…</option>
        {ACTION_KINDS.map((k) => {
          const missing = k.type === 'macro' && macroId && !doc.macros.some((m) => !macroLoops(doc, macroId, m.id)) ? 'No other macros' : k.missing(doc);
          return (
            <option key={k.type} value={k.type} disabled={!!missing}>
              {k.label}{missing ? ` — ${missing}` : ''}
            </option>
          );
        })}
      </select>
    </div>
  );
}

/** Finds a slide of a presentation in the document being edited. */
function findSlide(doc: { presentations: Record<ID, { groups: { slides: Slide[] }[] }> }, presentationId: ID, slideId: ID): Slide | undefined {
  for (const g of doc.presentations[presentationId]?.groups ?? []) {
    const s = g.slides.find((x) => x.id === slideId);
    if (s) return s;
  }
  return undefined;
}

/** What a slide sets off when it goes live, and whether it moves on by itself. */
export function SlideActionsDialog() {
  const pid = useApp((s) => s.ui.presentationId);
  const slideId = useApp((s) => s.ui.slideId);
  const slide = useApp((s) => (pid && slideId ? findSlide(s.doc, pid, slideId) : undefined));
  const presAdvance = useApp((s) => (pid ? s.doc.presentations[pid]?.advance : null));
  const { edit, setUI } = useApp.getState();
  const close = () => setUI({ dialog: null });
  if (!pid || !slide) return null;

  const mutate = (fn: (s: Slide) => void, coalesce?: string) =>
    edit((d) => {
      const s = findSlide(d, pid, slide.id);
      if (s) fn(s);
    }, coalesce);
  const timed = typeof slide.advance === 'number';
  const words = slideText(slide).split('\n')[0];

  return (
    <Modal title="Slide actions" onClose={close} width={720} footer={<button className="btn primary" onClick={close}>Done</button>}>
      <p className="hint slide-actions-for">{words ? `“${words}”` : 'This slide'} — these happen each time the slide goes live.</p>
      <ActionsEditor
        actions={slide.actions ?? []}
        source="slide"
        empty="Nothing yet. Add a background, start a timer, change the look or the stage layout, show a prop… You can also drag media from the bin onto a slide."
        change={(fn, key) =>
          mutate((s) => {
            s.actions ??= [];
            fn(s.actions);
            if (!s.actions.length) delete s.actions;
          }, key)
        }
      />
      <h3 className="form-title">Timing</h3>
      <div className="row wrap">
        <Toggle label="Go to the next slide by itself" checked={timed} onChange={(on) => mutate((s) => void (on ? (s.advance = presAdvance?.seconds ?? 5) : delete s.advance))} />
        {timed && (
          <div className="slide-advance">
            <NumberField value={slide.advance!} min={1} max={3600} suffix="s" onChange={(v) => mutate((s) => void (s.advance = Math.max(1, Math.min(3600, v))), `slide-advance-${slide.id}`)} />
          </div>
        )}
      </div>
      {!timed && presAdvance && <p className="hint">This presentation already advances every {presAdvance.seconds} s; set a time here to make this slide different.</p>}
      <h3 className="form-title">Transition</h3>
      <div className="row wrap">
        <button className="btn" onClick={() => setUI({ dialog: 'transition', transitionFor: { kind: 'slide', presentationId: pid, slideId: slide.id } })}>
          {slide.transition ? `${describeTransition(slide.transition)}…` : 'Give this slide its own transition…'}
        </button>
        {!slide.transition && <span className="hint">It arrives the way the rest of the presentation does.</span>}
      </div>
    </Modal>
  );
}

/** Create and edit macros: named lists of actions run with one click, button or pedal. */
export function MacrosDialog() {
  const macros = useApp((s) => s.doc.macros);
  const { edit, setUI, runMacro } = useApp.getState();
  const [macroId, setMacroId] = useState<ID | null>(null);
  const macro = macros.find((m) => m.id === macroId) ?? macros[0] ?? null;

  const add = () => {
    const m = newMacro(useApp.getState().doc);
    edit((d) => void d.macros.push(m));
    setMacroId(m.id);
  };
  const mutate = (fn: (m: (typeof macros)[number]) => void, coalesce?: string) =>
    edit((d) => {
      const m = d.macros.find((x) => x.id === macro?.id);
      if (m) fn(m);
    }, coalesce);

  return (
    <Modal title="Macros" onClose={() => setUI({ dialog: null })} width={880}>
      <div className="looks">
        <div className="theme-list">
          {macros.map((m) => (
            <button key={m.id} className={`side-row ${m.id === macro?.id ? 'active' : ''}`} onClick={() => setMacroId(m.id)}>
              <i className="macro-dot" style={{ background: m.color }} />
              <span className="grow ellipsis">{m.name}</span>
              <span className="muted">{m.actions.length}</span>
            </button>
          ))}
          <button className="btn subtle add-row" onClick={add}><Plus size={14} /> New macro</button>
        </div>
        {macro ? (
          <div className="look-edit">
            <div className="row look-head">
              <InlineEdit className="edit-title" value={macro.name} onCommit={(name) => mutate((m) => void (m.name = name))} />
              <span className="grow" />
              <button className="btn" onClick={() => runMacro(macro.id)} title="Run this macro now"><Play size={13} /> Run</button>
              <button
                className="icon-btn"
                aria-label="Duplicate macro"
                title="Duplicate"
                onClick={() => {
                  const copy = { ...macro, id: uid(), name: `${macro.name} copy`, actions: cloneActions(macro.actions) ?? [] };
                  edit((d) => void d.macros.push(copy));
                  setMacroId(copy.id);
                }}
              >
                <Layers size={14} />
              </button>
              <button
                className="icon-btn"
                aria-label="Delete macro"
                title="Delete"
                onClick={() => {
                  edit((d) => void (d.macros = d.macros.filter((m) => m.id !== macro.id)));
                  setMacroId(null);
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
            <div className="swatches" role="group" aria-label="Colour">
              {PALETTE.map((c) => (
                <button key={c} className={`swatch ${c === macro.color ? 'on' : ''}`} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={c === macro.color} onClick={() => mutate((m) => void (m.color = c))} />
              ))}
            </div>
            <ActionsEditor
              actions={macro.actions}
              source="macro"
              macroId={macro.id}
              empty="An empty macro does nothing. Add what should happen, in order."
              change={(fn, key) => mutate((m) => fn(m.actions), key)}
            />
            <p className="hint">
              Run macros from the dock, the phone remote, a slide (add a Macro action to it), a MIDI controller or the control address —
              see <button className="link-btn" onClick={() => setUI({ dialog: 'control' })}>Control</button>.
            </p>
          </div>
        ) : (
          <p className="hint">
            A macro does several things at once: “Sermon” might change the background, restart the sermon timer and give the
            speaker their stage layout. Make one, then run it with a click.
          </p>
        )}
      </div>
    </Modal>
  );
}
