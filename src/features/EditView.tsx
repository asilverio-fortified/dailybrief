import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpToLine, ChevronsDown, ChevronsUp, Copy,
  ImagePlus, Maximize, Square, Trash2, Type,
} from 'lucide-react';
import type { ID, Slide, SlideElement, TextStyle, Theme } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { useApp } from '../store/store';
import { importMediaFile } from '../store/mediaStore';
import { FitStage, ScaledStage } from '../engine/Stage';
import { SlideView } from '../engine/SlideView';
import { clamp, clone, FONT_FAMILIES, fontLabel, labelStyle, makeTextElement, primaryTextElement, uid } from '../lib/util';
import { ColorField, InlineEdit, NumberField, Toggle } from './ui';

/** Resolves what the editor is editing and how to write changes back. */
function useEditTarget() {
  const ui = useApp((s) => s.ui);
  const doc = useApp((s) => s.doc);
  const { edit } = useApp.getState();

  if (ui.editTarget.kind === 'prop') {
    const propId = ui.editTarget.propId;
    const prop = doc.props.find((p) => p.id === propId) ?? null;
    return {
      kind: 'prop' as const,
      title: prop?.name ?? 'Prop',
      slide: prop?.slide ?? null,
      presentation: null,
      rename: (name: string) => edit((d) => void (d.props.find((p) => p.id === propId)!.name = name)),
      update: (fn: (s: Slide) => void, coalesce?: string) =>
        edit((d) => {
          const p = d.props.find((x) => x.id === propId);
          if (p) fn(p.slide);
        }, coalesce),
    };
  }

  const p = ui.presentationId ? doc.presentations[ui.presentationId] : null;
  const all = p ? p.groups.flatMap((g) => g.slides) : [];
  const slide = all.find((s) => s.id === ui.slideId) ?? all[0] ?? null;
  return {
    kind: 'slide' as const,
    title: p?.title ?? '',
    slide,
    presentation: p,
    rename: (title: string) => p && edit((d) => void (d.presentations[p.id].title = title)),
    update: (fn: (s: Slide) => void, coalesce?: string) =>
      edit((d) => {
        if (!p || !slide) return;
        const pp = d.presentations[p.id];
        for (const g of pp.groups) {
          const s = g.slides.find((x) => x.id === slide.id);
          if (s) fn(s);
        }
        pp.updatedAt = Date.now();
      }, coalesce),
  };
}

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const SNAP = 10;

interface Guides {
  v: number | null;
  h: number | null;
}

function Canvas({ slide, scale, selectedId, onSelect, update, onEditText }: {
  slide: Slide;
  scale: number;
  selectedId: ID | null;
  onSelect: (id: ID | null) => void;
  update: (fn: (s: Slide) => void, coalesce?: string) => void;
  onEditText: () => void;
}) {
  const [guides, setGuides] = useState<Guides>({ v: null, h: null });

  const startDrag = (e: React.MouseEvent, el: SlideElement, handle: Handle | null) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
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
          // Snap centre and edges to the stage centre/edges.
          const cx = x + w / 2;
          const cy = y + h / 2;
          if (Math.abs(cx - STAGE_W / 2) < SNAP) { x = STAGE_W / 2 - w / 2; g.v = STAGE_W / 2; }
          else if (Math.abs(x) < SNAP) { x = 0; g.v = 0; }
          else if (Math.abs(x + w - STAGE_W) < SNAP) { x = STAGE_W - w; g.v = STAGE_W; }
          if (Math.abs(cy - STAGE_H / 2) < SNAP) { y = STAGE_H / 2 - h / 2; g.h = STAGE_H / 2; }
          else if (Math.abs(y) < SNAP) { y = 0; g.h = 0; }
          else if (Math.abs(y + h - STAGE_H) < SNAP) { y = STAGE_H - h; g.h = STAGE_H; }
        }
      } else {
        if (handle.includes('e')) w = Math.max(20, start.w + dx);
        if (handle.includes('s')) h = Math.max(20, start.h + dy);
        if (handle.includes('w')) {
          w = Math.max(20, start.w - dx);
          x = start.x + start.w - w;
        }
        if (handle.includes('n')) {
          h = Math.max(20, start.h - dy);
          y = start.y + start.h - h;
        }
      }
      setGuides(g);
      update((s) => {
        const t = s.elements.find((x2) => x2.id === el.id);
        if (t) Object.assign(t, { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
      }, gesture);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setGuides({ v: null, h: null });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const hs = 11 / scale; // handle size in stage pixels, constant on screen
  return (
    <div className="edit-canvas" style={{ width: STAGE_W, height: STAGE_H }} onMouseDown={() => onSelect(null)}>
      <div className="checker-full" />
      <SlideView slide={slide} />
      {slide.elements.map((el) => (
        <div
          key={el.id}
          className={`el-hit ${selectedId === el.id ? 'selected' : ''}`}
          data-element-id={el.id}
          style={{ left: el.x, top: el.y, width: el.w, height: el.h, outlineWidth: 2 / scale }}
          onMouseDown={(e) => startDrag(e, el, null)}
          onDoubleClick={() => el.type === 'text' && onEditText()}
        >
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
  );
}

const BACKGROUNDS: { label: string; value: string | null }[] = [
  { label: 'None', value: null },
  { label: 'Black', value: '#000000' },
  { label: 'Charcoal', value: '#111418' },
  { label: 'Navy', value: 'linear-gradient(160deg, #0f172a 0%, #1e293b 100%)' },
  { label: 'Royal', value: 'linear-gradient(135deg, #1e3a8a 0%, #312e81 100%)' },
  { label: 'Ember', value: 'linear-gradient(135deg, #7c2d12 0%, #1c1917 100%)' },
  { label: 'Forest', value: 'linear-gradient(135deg, #064e3b 0%, #022c22 100%)' },
  { label: 'White', value: '#ffffff' },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="insp-section">
      <h4>{title}</h4>
      {children}
    </div>
  );
}

function TextInspector({ el, patchStyle }: { el: SlideElement; patchStyle: (p: Partial<TextStyle>, key?: string) => void }) {
  const st = el.style!;
  return (
    <>
      <Section title="Font">
        <div className="row">
          <label className="field grow">
            <span>Family</span>
            <select value={st.fontFamily} onChange={(e) => patchStyle({ fontFamily: e.target.value })}>
              {FONT_FAMILIES.map((f) => (
                <option key={f} value={f}>{fontLabel(f)}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="row">
          <NumberField label="Size" value={st.fontSize} min={8} max={600} onChange={(v) => patchStyle({ fontSize: clamp(v, 8, 600) }, 'fs')} />
          <label className="field">
            <span>Weight</span>
            <select value={st.fontWeight} onChange={(e) => patchStyle({ fontWeight: Number(e.target.value) })}>
              {[300, 400, 500, 600, 700, 800, 900].map((w) => (
                <option key={w} value={w}>{w}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="row">
          <ColorField label="Colour" value={st.color} onChange={(v) => patchStyle({ color: v }, 'color')} />
        </div>
        <div className="row">
          <div className="seg" role="group" aria-label="Horizontal alignment">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={st.align === a ? 'on' : ''} onClick={() => patchStyle({ align: a })} aria-label={`Align ${a}`}>
                {a === 'left' ? <AlignLeft size={14} /> : a === 'center' ? <AlignCenter size={14} /> : <AlignRight size={14} />}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Vertical alignment">
            {(['top', 'middle', 'bottom'] as const).map((a) => (
              <button key={a} className={st.vAlign === a ? 'on' : ''} onClick={() => patchStyle({ vAlign: a })} title={`Vertical: ${a}`}>
                {a === 'top' ? <ArrowUpToLine size={14} /> : a === 'middle' ? <Square size={12} /> : <ArrowDownToLine size={14} />}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <NumberField label="Line height" value={st.lineHeight} step={0.05} min={0.6} max={3} onChange={(v) => patchStyle({ lineHeight: clamp(v, 0.6, 3) }, 'lh')} />
          <NumberField label="Spacing" value={st.letterSpacing} step={0.5} onChange={(v) => patchStyle({ letterSpacing: v }, 'ls')} />
        </div>
        <div className="row wrap">
          <Toggle label="Italic" checked={st.italic} onChange={(v) => patchStyle({ italic: v })} />
          <Toggle label="ALL CAPS" checked={st.uppercase} onChange={(v) => patchStyle({ uppercase: v })} />
          <Toggle label="Shrink to fit" checked={st.autoFit} onChange={(v) => patchStyle({ autoFit: v })} />
        </div>
      </Section>

      <Section title="Shadow">
        <Toggle label="Drop shadow" checked={st.shadow.enabled} onChange={(v) => patchStyle({ shadow: { ...st.shadow, enabled: v } })} />
        {st.shadow.enabled && (
          <>
            <div className="row">
              <ColorField label="Colour" value={st.shadow.color} onChange={(v) => patchStyle({ shadow: { ...st.shadow, color: v } }, 'shc')} />
            </div>
            <div className="row">
              <NumberField label="Blur" value={st.shadow.blur} min={0} onChange={(v) => patchStyle({ shadow: { ...st.shadow, blur: Math.max(0, v) } }, 'shb')} />
              <NumberField label="X" value={st.shadow.x} onChange={(v) => patchStyle({ shadow: { ...st.shadow, x: v } }, 'shx')} />
              <NumberField label="Y" value={st.shadow.y} onChange={(v) => patchStyle({ shadow: { ...st.shadow, y: v } }, 'shy')} />
            </div>
          </>
        )}
      </Section>

      <Section title="Outline">
        <Toggle label="Text outline" checked={st.stroke.enabled} onChange={(v) => patchStyle({ stroke: { ...st.stroke, enabled: v } })} />
        {st.stroke.enabled && (
          <div className="row">
            <ColorField label="Colour" value={st.stroke.color} onChange={(v) => patchStyle({ stroke: { ...st.stroke, color: v } }, 'stc')} />
            <NumberField label="Width" value={st.stroke.width} min={0} step={0.5} onChange={(v) => patchStyle({ stroke: { ...st.stroke, width: Math.max(0, v) } }, 'stw')} />
          </div>
        )}
      </Section>
    </>
  );
}

export function EditView() {
  const target = useEditTarget();
  const selectedId = useApp((s) => s.ui.elementId);
  const themes = useApp((s) => s.doc.themes);
  const { setUI, edit } = useApp.getState();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { slide, update, presentation } = target;
  const el = slide?.elements.find((e) => e.id === selectedId) ?? null;

  const patchEl = (p: Partial<SlideElement>, key?: string) =>
    update((s) => {
      const t = s.elements.find((x) => x.id === selectedId);
      if (t) Object.assign(t, p);
    }, key ? `${key}-${selectedId}` : undefined);
  const patchStyle = (p: Partial<TextStyle>, key?: string) =>
    update((s) => {
      const t = s.elements.find((x) => x.id === selectedId);
      if (t?.style) Object.assign(t.style, p);
    }, key ? `${key}-${selectedId}` : undefined);

  const addElement = (element: SlideElement) => {
    update((s) => void s.elements.push(element));
    setUI({ elementId: element.id });
  };

  const removeSelected = () => {
    if (!selectedId) return;
    update((s) => void (s.elements = s.elements.filter((x) => x.id !== selectedId)));
    setUI({ elementId: null });
  };

  const reorder = (dir: 'front' | 'back') =>
    update((s) => {
      const i = s.elements.findIndex((x) => x.id === selectedId);
      if (i < 0) return;
      const [it] = s.elements.splice(i, 1);
      if (dir === 'front') s.elements.push(it);
      else s.elements.unshift(it);
    });

  // Editor keyboard: delete, nudge, duplicate, deselect.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      const cur = useApp.getState().ui.elementId;
      if (!cur) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeSelected();
      } else if (e.key === 'Escape') {
        setUI({ elementId: null });
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        e.stopPropagation();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        update((s) => {
          const x = s.elements.find((x2) => x2.id === cur);
          if (x) {
            x.x += dx;
            x.y += dy;
          }
        }, `nudge-${cur}`);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const src = slide?.elements.find((x) => x.id === cur);
        if (src) addElement({ ...clone(src), id: uid(), x: src.x + 30, y: src.y + 30 });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (!slide) {
    return (
      <section className="center empty-state">
        <h2>Nothing to edit</h2>
        <p>Select a presentation with at least one slide, then switch to Edit.</p>
      </section>
    );
  }

  const allSlides = presentation ? presentation.groups.flatMap((g) => g.slides.map((s) => ({ s, g }))) : [];

  const applyToAll = () => {
    if (!presentation || !el || el.type !== 'text') return;
    edit((d) => {
      for (const g of d.presentations[presentation.id].groups) {
        for (const s of g.slides) {
          s.background = slide.background;
          const t = primaryTextElement(s);
          if (t) {
            Object.assign(t, { x: el.x, y: el.y, w: el.w, h: el.h });
            t.style = clone(el.style);
          }
        }
      }
    });
  };

  const saveAsTheme = () => {
    if (!el || el.type !== 'text' || !el.style) return;
    const name = prompt('Theme name', `${target.title} style`);
    if (!name) return;
    const theme: Theme = {
      id: uid(), name, background: slide.background,
      box: { x: el.x, y: el.y, w: el.w, h: el.h }, style: clone(el.style),
    };
    edit((d) => void d.themes.push(theme));
  };

  return (
    <section className="center edit-view">
      {target.kind === 'slide' && (
        <div className="edit-strip">
          {allSlides.map(({ s, g }, i) => (
            <button
              key={s.id}
              className={`strip-cell ${s.id === slide.id ? 'selected' : ''}`}
              onClick={() => setUI({ slideId: s.id, elementId: null })}
            >
              <ScaledStage width={132} className="checker">
                <SlideView slide={s} />
              </ScaledStage>
              <div className="cell-foot" style={labelStyle(g.color)}>
                <span className="num">{i + 1}</span>
                <span className="grow ellipsis">{g.name}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="edit-main">
        <div className="edit-toolbar">
          <InlineEdit className="edit-title" value={target.title} onCommit={target.rename} />
          {target.kind === 'prop' && <span className="badge">PROP</span>}
          <span className="grow" />
          <button className="btn" onClick={() => addElement(makeTextElement('Text', themes.find((t) => t.id === presentation?.themeId) ?? null, { x: 460, y: 390, w: 1000, h: 300 }))}>
            <Type size={14} /> Text
          </button>
          <button className="btn" onClick={() => addElement({ id: uid(), type: 'shape', x: 660, y: 390, w: 600, h: 300, opacity: 1, fill: '#2563eb', cornerRadius: 0 })}>
            <Square size={14} /> Shape
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={14} /> Image
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const item = await importMediaFile(file);
              if (!item) return;
              edit((d) => void d.media.push(item));
              addElement({ id: uid(), type: 'image', x: 460, y: 240, w: 1000, h: 600, opacity: 1, mediaId: item.id, fit: 'contain' });
            }}
          />
          <button className="btn primary" onClick={() => setUI({ view: 'show', editTarget: { kind: 'slide' }, elementId: null })}>Done</button>
        </div>
        <FitStage className="edit-stage" padding={28}>
          {(scale) => (
            <Canvas
              slide={slide}
              scale={scale}
              selectedId={selectedId}
              onSelect={(id) => setUI({ elementId: id })}
              update={update}
              onEditText={() => {
                textRef.current?.focus();
                textRef.current?.select();
              }}
            />
          )}
        </FitStage>
      </div>

      <aside className="inspector">
        {el ? (
          <>
            <Section title={el.type === 'text' ? 'Text' : el.type === 'shape' ? 'Shape' : 'Image'}>
              {el.type === 'text' && (
                <textarea
                  ref={textRef}
                  className="text-edit"
                  rows={5}
                  value={el.text ?? ''}
                  placeholder="Slide text"
                  onChange={(e) => patchEl({ text: e.target.value }, 'text')}
                />
              )}
              {el.type === 'shape' && (
                <div className="row">
                  <ColorField label="Fill" value={el.fill ?? '#ffffff'} onChange={(v) => patchEl({ fill: v }, 'fill')} />
                </div>
              )}
              {el.type === 'image' && (
                <label className="field">
                  <span>Scale</span>
                  <select value={el.fit ?? 'contain'} onChange={(e) => patchEl({ fit: e.target.value as SlideElement['fit'] })}>
                    <option value="contain">Fit</option>
                    <option value="cover">Fill</option>
                    <option value="fill">Stretch</option>
                  </select>
                </label>
              )}
              <div className="row tools">
                <button className="btn subtle" onClick={() => reorder('front')} title="Bring to front"><ChevronsUp size={14} /></button>
                <button className="btn subtle" onClick={() => reorder('back')} title="Send to back"><ChevronsDown size={14} /></button>
                <button className="btn subtle" onClick={() => patchEl({ x: Math.round((STAGE_W - el.w) / 2), y: Math.round((STAGE_H - el.h) / 2) })} title="Centre on slide"><AlignCenter size={14} /></button>
                <button className="btn subtle" onClick={() => patchEl({ x: 0, y: 0, w: STAGE_W, h: STAGE_H })} title="Fill slide"><Maximize size={14} /></button>
                <button className="btn subtle" onClick={() => addElement({ ...clone(el), id: uid(), x: el.x + 30, y: el.y + 30 })} title="Duplicate (⌘D)"><Copy size={14} /></button>
                <button className="btn subtle danger" onClick={removeSelected} title="Delete"><Trash2 size={14} /></button>
              </div>
            </Section>

            {el.type === 'text' && <TextInspector el={el} patchStyle={patchStyle} />}

            <Section title="Position">
              <div className="row">
                <NumberField label="X" value={el.x} onChange={(v) => patchEl({ x: v }, 'x')} />
                <NumberField label="Y" value={el.y} onChange={(v) => patchEl({ y: v }, 'y')} />
              </div>
              <div className="row">
                <NumberField label="W" value={el.w} min={20} onChange={(v) => patchEl({ w: Math.max(20, v) }, 'w')} />
                <NumberField label="H" value={el.h} min={20} onChange={(v) => patchEl({ h: Math.max(20, v) }, 'h')} />
              </div>
              <div className="row">
                <NumberField label="Opacity" value={Math.round(el.opacity * 100)} min={0} max={100} suffix="%" onChange={(v) => patchEl({ opacity: clamp(v, 0, 100) / 100 }, 'op')} />
                <NumberField label="Corners" value={el.cornerRadius ?? 0} min={0} onChange={(v) => patchEl({ cornerRadius: Math.max(0, v) }, 'cr')} />
              </div>
            </Section>

            {el.type === 'text' && target.kind === 'slide' && (
              <Section title="Reuse this look">
                <button className="btn block" onClick={applyToAll}>Apply to all slides</button>
                <button className="btn block subtle" onClick={saveAsTheme}>Save as theme…</button>
              </Section>
            )}
          </>
        ) : (
          <>
            <Section title="Slide background">
              <div className="swatches">
                {BACKGROUNDS.map((b) => (
                  <button
                    key={b.label}
                    className={`swatch ${slide.background === b.value ? 'on' : ''} ${b.value === null ? 'checker' : ''}`}
                    style={{ background: b.value ?? undefined }}
                    title={b.value === null ? 'None — media shows through' : b.label}
                    aria-label={`Background ${b.label}`}
                    onClick={() => update((s) => void (s.background = b.value))}
                  />
                ))}
              </div>
              {slide.background !== null && (
                <div className="row">
                  <ColorField label="Custom" value={slide.background} onChange={(v) => update((s) => void (s.background = v), 'bg')} />
                </div>
              )}
              <p className="hint">“None” keeps the slide transparent so the media layer plays behind the text.</p>
            </Section>
            {target.kind === 'slide' && (
              <Section title="Stage notes">
                <textarea
                  className="text-edit"
                  rows={4}
                  value={slide.notes}
                  placeholder="Notes shown on the stage display"
                  onChange={(e) => update((s) => void (s.notes = e.target.value), 'notes')}
                />
              </Section>
            )}
            <p className="hint pad">Click an object to select it. Drag to move, use the handles to resize, double-click text to type. Hold Alt while dragging to disable snapping.</p>
          </>
        )}
      </aside>
    </section>
  );
}
