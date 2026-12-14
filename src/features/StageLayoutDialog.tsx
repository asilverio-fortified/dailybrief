import { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpToLine, Copy, Plus, Trash2 } from 'lucide-react';
import type { ID, StageElement, StageElementKind, StageLayout } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { useApp } from '../store/store';
import { clampStageBox, newStageElement, newStageLayout, STAGE_KINDS, stageKind, withStageSample } from '../lib/stage';
import { clone, uid } from '../lib/util';
import { ScaledStage } from '../engine/Stage';
import { StageView } from '../engine/StageDisplay';
import { ColorField, InlineEdit, Modal, NumberField, Toggle } from './ui';

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const SNAP = 12;
const CANVAS_W = 640;

interface Guides {
  v: number | null;
  h: number | null;
}

/** Where a dragged box lands along one axis, and the line it snapped to (if any). */
function snapTo(pos: number, size: number, full: number, lines: number[]): [number, number | null] {
  if (Math.abs(pos + size / 2 - full / 2) < SNAP) return [full / 2 - size / 2, full / 2];
  for (const line of [0, full, ...lines]) {
    if (Math.abs(pos - line) < SNAP) return [line, line];
    if (Math.abs(pos + size - line) < SNAP) return [line - size, line];
  }
  return [pos, null];
}

/** The layout drawn with live (or sample) content, with a box over each element to move and size it. */
function Canvas({ layout, selectedId, onSelect, patchElement }: {
  layout: StageLayout;
  selectedId: ID | null;
  onSelect: (id: ID | null) => void;
  patchElement: (id: ID, p: Partial<StageElement>, coalesce?: string) => void;
}) {
  const live = useApp((s) => s.live);
  const [guides, setGuides] = useState<Guides>({ v: null, h: null });
  const scale = CANVAS_W / STAGE_W;

  const startDrag = (e: React.MouseEvent, el: StageElement, handle: Handle | null) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    // Leave any field being typed in, so Delete and the arrow keys act on the element.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onSelect(el.id);
    const start = { mx: e.clientX, my: e.clientY, x: el.x, y: el.y, w: el.w, h: el.h };
    const gesture = `g:${uid()}`;
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - start.mx) / scale;
      const dy = (ev.clientY - start.my) / scale;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      moved = true;
      let { x, y, w, h } = start;
      const g: Guides = { v: null, h: null };
      if (!handle) {
        x = start.x + dx;
        y = start.y + dy;
        if (!ev.altKey) {
          // Snap to the centre lines, the canvas edges and the edges of the other elements.
          const others = layout.elements.filter((o) => o.id !== el.id);
          [x, g.v] = snapTo(x, w, STAGE_W, others.flatMap((o) => [o.x, o.x + o.w]));
          [y, g.h] = snapTo(y, h, STAGE_H, others.flatMap((o) => [o.y, o.y + o.h]));
        }
      } else {
        if (handle.includes('e')) w = Math.max(40, start.w + dx);
        if (handle.includes('s')) h = Math.max(30, start.h + dy);
        if (handle.includes('w')) {
          w = Math.max(40, Math.min(start.x + start.w, start.w - dx));
          x = start.x + start.w - w;
        }
        if (handle.includes('n')) {
          h = Math.max(30, Math.min(start.y + start.h, start.h - dy));
          y = start.y + start.h - h;
        }
      }
      setGuides(g);
      patchElement(el.id, clampStageBox({ x, y, w, h }), gesture);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setGuides({ v: null, h: null });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const hs = 11 / scale;
  return (
    <ScaledStage width={CANVAS_W} className="stage-edit-canvas">
      <div className="edit-canvas" style={{ width: STAGE_W, height: STAGE_H }} onMouseDown={() => onSelect(null)}>
        <StageView live={withStageSample(live)} layout={layout} editing />
        {layout.elements.map((el) => (
          <div
            key={el.id}
            className={`el-hit stage-hit ${selectedId === el.id ? 'selected' : ''}`}
            data-stage-element={el.kind}
            style={{ left: el.x, top: el.y, width: el.w, height: el.h, outlineWidth: 2 / scale }}
            onMouseDown={(e) => startDrag(e, el, null)}
          >
            <span className="stage-hit-tag" style={{ fontSize: 11 / scale, padding: `${2 / scale}px ${6 / scale}px` }}>
              {stageKind(el.kind).label}
            </span>
            {selectedId === el.id &&
              HANDLES.map((hd) => (
                <span
                  key={hd}
                  className={`handle h-${hd}`}
                  style={{ width: hs, height: hs, margin: -hs / 2, borderWidth: 1.5 / scale }}
                  onMouseDown={(e) => startDrag(e, el, hd)}
                />
              ))}
          </div>
        ))}
        {guides.v !== null && <div className="guide guide-v" style={{ left: guides.v, width: 1 / scale }} />}
        {guides.h !== null && <div className="guide guide-h" style={{ top: guides.h, height: 1 / scale }} />}
      </div>
    </ScaledStage>
  );
}

const ALIGNS: { id: NonNullable<StageElement['align']>; label: string }[] = [
  { id: 'left', label: 'Left' },
  { id: 'center', label: 'Centre' },
  { id: 'right', label: 'Right' },
];

/** Settings for the selected element. */
function ElementInspector({ el, patch, remove, reorder }: {
  el: StageElement;
  patch: (p: Partial<StageElement>, key?: string) => void;
  remove: () => void;
  reorder: (to: 'front' | 'back') => void;
}) {
  const timers = useApp((s) => s.doc.timers);
  const screens = useApp((s) => s.doc.screens);
  const inputs = useApp((s) => s.doc.videoInputs);
  const info = stageKind(el.kind);
  const box = (p: Partial<Pick<StageElement, 'x' | 'y' | 'w' | 'h'>>, key: string) =>
    patch(clampStageBox({ x: el.x, y: el.y, w: el.w, h: el.h, ...p }), key);

  return (
    <div className="stage-inspector" role="group" aria-label="Element settings">
      <div className="row stage-inspector-head">
        <strong className="grow">{info.label}</strong>
        <button className="icon-btn" title="Bring to front" aria-label="Bring to front" onClick={() => reorder('front')}><ArrowUpToLine size={14} /></button>
        <button className="icon-btn" title="Send to back" aria-label="Send to back" onClick={() => reorder('back')}><ArrowDownToLine size={14} /></button>
        <button className="icon-btn" title="Remove from the layout" aria-label="Remove element" onClick={remove}><Trash2 size={14} /></button>
      </div>
      <p className="hint">
        {info.hint}
        {el.kind === 'timer' && '. Follows the timer ticked “On stage” in the Timers tab unless you choose one here.'}
        {el.kind === 'video' && '. Appears only while a video with sound is playing.'}
        {(el.kind === 'notes' || el.kind === 'message') && '. Appears only when there is something to show.'}
      </p>

      {el.kind === 'label' && (
        <label className="field">
          <span>Words</span>
          <input aria-label="Words" value={el.text ?? ''} onChange={(e) => patch({ text: e.target.value }, 'text')} />
        </label>
      )}
      {el.kind === 'timer' && (
        <label className="field">
          <span>Timer</span>
          <select aria-label="Timer" value={el.timerId ?? ''} onChange={(e) => patch({ timerId: e.target.value || null })}>
            <option value="">The one ticked “On stage”</option>
            {timers.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>
      )}
      {el.kind === 'output' && (
        <label className="field">
          <span>Screen</span>
          <select aria-label="Screen" value={el.screenId ?? ''} onChange={(e) => patch({ screenId: e.target.value })}>
            {!screens.some((s) => s.id === el.screenId) && <option value="">Choose…</option>}
            {screens.filter((s) => s.kind === 'audience').map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
      )}
      {el.kind === 'input' && (
        <label className="field">
          <span>Video input</span>
          <select aria-label="Video input" value={inputs.some((v) => v.id === el.inputId) ? el.inputId : ''} onChange={(e) => patch({ inputId: e.target.value })}>
            {!inputs.some((v) => v.id === el.inputId) && <option value="">{inputs.length ? 'Choose…' : 'Add a camera in the Video tab first'}</option>}
            {inputs.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        </label>
      )}

      {info.text && (
        <>
          <div className="form-grid">
            <NumberField label="Largest text" value={el.size ?? info.defaults.size ?? 48} min={12} max={400} suffix="px" onChange={(size) => patch({ size: Math.max(12, Math.min(400, size)) }, 'size')} />
            <ColorField label="Colour" value={el.color ?? info.defaults.color ?? '#ffffff'} onChange={(color) => patch({ color }, 'color')} />
          </div>
          <div className="seg" role="group" aria-label="Alignment">
            {ALIGNS.map((a) => (
              <button key={a.id} className={(el.align ?? 'left') === a.id ? 'on' : ''} aria-pressed={(el.align ?? 'left') === a.id} onClick={() => patch({ align: a.id })}>
                {a.label}
              </button>
            ))}
          </div>
          <p className="hint">Text shrinks by itself when there is too much to fit the box.</p>
        </>
      )}
      {(el.kind === 'next' || el.kind === 'timer' || el.kind === 'video') && (
        <Toggle label="Show its caption" checked={el.caption !== false} onChange={(caption) => patch({ caption })} />
      )}

      <div className="mask-insets stage-box-fields">
        <NumberField label="Left" value={el.x} min={0} max={STAGE_W} onChange={(x) => box({ x }, 'x')} />
        <NumberField label="Top" value={el.y} min={0} max={STAGE_H} onChange={(y) => box({ y }, 'y')} />
        <NumberField label="Width" value={el.w} min={40} max={STAGE_W} onChange={(w) => box({ w }, 'w')} />
        <NumberField label="Height" value={el.h} min={30} max={STAGE_H} onChange={(h) => box({ h }, 'h')} />
      </div>
    </div>
  );
}

/** Arrange what each stage screen shows. Changes apply at once, so a layout can be tuned from the platform's point of view. */
export function StageLayoutDialog() {
  const layouts = useApp((s) => s.doc.stageLayouts);
  const screens = useApp((s) => s.doc.screens);
  const { edit, setUI, undo, redo } = useApp.getState();
  const stageScreens = screens.filter((s) => s.kind === 'stage');
  const layoutOf = (screenLayoutId: ID | null | undefined) => layouts.find((l) => l.id === screenLayoutId) ?? layouts[0];
  const [layoutId, setLayoutId] = useState<ID | null>(() => layoutOf(stageScreens[0]?.stageLayoutId)?.id ?? null);
  const [selectedId, setSelectedId] = useState<ID | null>(null);
  const layout = layouts.find((l) => l.id === layoutId) ?? layouts[0];
  const selected = layout?.elements.find((e) => e.id === selectedId) ?? null;

  const patchLayout = (fn: (l: StageLayout) => void, coalesce?: string) =>
    edit((d) => {
      const l = d.stageLayouts.find((x) => x.id === layout.id);
      if (l) fn(l);
    }, coalesce);

  const patchElement = (id: ID, p: Partial<StageElement>, coalesce?: string) =>
    patchLayout((l) => {
      const el = l.elements.find((e) => e.id === id);
      if (el) Object.assign(el, p);
    }, coalesce);

  const removeElement = (id: ID) => {
    patchLayout((l) => void (l.elements = l.elements.filter((e) => e.id !== id)));
    setSelectedId(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = !!(e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]');
      if (typing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (!selected) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeElement(selected.id);
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const by = move[e.key];
      if (!by) return;
      e.preventDefault();
      patchElement(selected.id, clampStageBox({ ...selected, x: selected.x + by[0], y: selected.y + by[1] }), `stage-nudge-${selected.id}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!layout) return null;

  const addLayout = (l: StageLayout) => {
    edit((d) => void d.stageLayouts.push(l));
    setLayoutId(l.id);
    setSelectedId(null);
  };

  const addElement = (kind: StageElementKind) => {
    const { doc } = useApp.getState();
    const el = newStageElement(kind, {
      ...(kind === 'output' ? { screenId: doc.screens.find((s) => s.kind === 'audience')?.id } : {}),
      ...(kind === 'input' ? { inputId: doc.videoInputs[0]?.id } : {}),
    });
    patchLayout((l) => void l.elements.push(el));
    setSelectedId(el.id);
  };

  const removeLayout = () => {
    const rest = layouts.filter((l) => l.id !== layout.id);
    if (!rest.length) return;
    edit((d) => {
      d.stageLayouts = d.stageLayouts.filter((l) => l.id !== layout.id);
      for (const s of d.screens) if (s.kind === 'stage' && (s.stageLayoutId ?? layouts[0].id) === layout.id) s.stageLayoutId = rest[0].id;
    });
    setLayoutId(rest[0].id);
    setSelectedId(null);
  };

  return (
    <Modal title="Stage Layouts" onClose={() => setUI({ dialog: null })} width={1180}>
      <div className="stage-editor">
        <div className="theme-list">
          {layouts.map((l) => {
            const live = stageScreens.some((s) => layoutOf(s.stageLayoutId)?.id === l.id);
            return (
              <button
                key={l.id}
                className={`side-row ${l.id === layout.id ? 'active' : ''}`}
                onClick={() => {
                  setLayoutId(l.id);
                  setSelectedId(null);
                }}
              >
                <span className="grow ellipsis">{l.name}</span>
                {live && <span className="badge live">LIVE</span>}
              </button>
            );
          })}
          <button className="btn subtle add-row" onClick={() => addLayout(newStageLayout(`Layout ${layouts.length + 1}`))}>
            <Plus size={14} /> New layout
          </button>
        </div>

        <div className="stage-editor-main">
          <div className="row stage-editor-head">
            <InlineEdit className="edit-title" value={layout.name} onCommit={(name) => patchLayout((l) => void (l.name = name))} />
            <span className="grow" />
            <select
              aria-label="Add element"
              value=""
              onChange={(e) => {
                if (e.target.value) addElement(e.target.value as StageElementKind);
              }}
            >
              <option value="">Add…</option>
              {STAGE_KINDS.map((k) => (
                <option key={k.kind} value={k.kind}>{k.label}</option>
              ))}
            </select>
            <button
              className="icon-btn"
              title="Duplicate layout"
              aria-label="Duplicate layout"
              onClick={() => addLayout({ ...clone(layout), id: uid(), name: `${layout.name} copy`, elements: layout.elements.map((e) => ({ ...clone(e), id: uid() })) })}
            >
              <Copy size={14} />
            </button>
            <button
              className="icon-btn"
              title={layouts.length <= 1 ? 'At least one layout is kept' : 'Delete layout'}
              aria-label="Delete layout"
              disabled={layouts.length <= 1}
              onClick={removeLayout}
            >
              <Trash2 size={14} />
            </button>
          </div>
          <Canvas layout={layout} selectedId={selected?.id ?? null} onSelect={setSelectedId} patchElement={patchElement} />
          <p className="hint">
            Drag an element to move it and pull its handles to size it; arrow keys nudge, Delete removes. With nothing live,
            sample words stand in so you can see how it reads.
          </p>
        </div>

        <div className="stage-editor-side">
          {selected ? (
            <ElementInspector
              key={selected.id}
              el={selected}
              patch={(p, key) => patchElement(selected.id, p, key ? `stage-${key}-${selected.id}` : undefined)}
              remove={() => removeElement(selected.id)}
              reorder={(to) =>
                patchLayout((l) => {
                  const i = l.elements.findIndex((e) => e.id === selected.id);
                  if (i < 0) return;
                  const [el] = l.elements.splice(i, 1);
                  if (to === 'front') l.elements.push(el);
                  else l.elements.unshift(el);
                })
              }
            />
          ) : (
            <div className="stage-inspector" role="group" aria-label="Layout settings">
              <strong>Layout</strong>
              <ColorField label="Background" value={layout.background} onChange={(background) => patchLayout((l) => void (l.background = background), `stage-bg-${layout.id}`)} />
              <div className="stage-screens">
                <span className="panel-sub">Stage screens</span>
                {stageScreens.map((s) => {
                  const on = layoutOf(s.stageLayoutId)?.id === layout.id;
                  return (
                    <div key={s.id} className="row tight">
                      <span className="grow ellipsis">{s.name}</span>
                      {on ? (
                        <span className="badge live">SHOWING</span>
                      ) : (
                        <button
                          className="btn"
                          aria-label={`Show on ${s.name}`}
                          onClick={() => edit((d) => void (d.screens.find((x) => x.id === s.id)!.stageLayoutId = layout.id))}
                        >
                          Show here
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="hint">Select an element on the layout to change it, or add one with “Add…”.</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
