import { useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Mask } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { useApp } from '../store/store';
import { importMediaFile, useMediaUrl } from '../store/mediaStore';
import { newMask } from '../lib/looks';
import { maskBox, maskStyle } from '../lib/mask';
import { ScaledStage } from '../engine/Stage';
import { InlineEdit, NumberField, Toggle } from './ui';

const SHAPES: { id: Mask['shape']; label: string }[] = [
  { id: 'rect', label: 'Rectangle' },
  { id: 'ellipse', label: 'Ellipse' },
  { id: 'image', label: 'Picture' },
];

/** A test card under the mask, on a checkerboard so the hidden parts read as "nothing". */
export function MaskPreview({ mask, width }: { mask: Mask; width: number }) {
  const url = useMediaUrl(mask.shape === 'image' ? mask.mediaId : null);
  return (
    <ScaledStage width={width} className="checker mask-preview">
      <div className="mask-card" style={{ width: STAGE_W, height: STAGE_H, ...maskStyle(mask, url) }}>
        <div className="mask-card-grid" />
        <span>OUTPUT</span>
      </div>
    </ScaledStage>
  );
}

/** Create and shape masks; looks then assign one to a screen. The dialog owns the selection so it survives a change of tab. */
export function MasksPanel({ maskId, onSelect: setMaskId }: { maskId: string | null; onSelect: (id: string | null) => void }) {
  const masks = useApp((s) => s.doc.masks);
  const media = useApp((s) => s.doc.media);
  const looks = useApp((s) => s.doc.looks);
  const screens = useApp((s) => s.doc.screens);
  const { edit } = useApp.getState();
  const fileRef = useRef<HTMLInputElement>(null);
  const mask = masks.find((m) => m.id === maskId) ?? masks[0] ?? null;
  const images = media.filter((m) => m.kind === 'image');

  const add = (m: Mask) => {
    edit((d) => void d.masks.push(m));
    setMaskId(m.id);
  };

  const list = (
    <div className="theme-list">
      {masks.map((m) => (
        <button key={m.id} className={`side-row ${m.id === mask?.id ? 'active' : ''}`} onClick={() => setMaskId(m.id)}>
          <span className="grow ellipsis">{m.name}</span>
        </button>
      ))}
      <button className="btn subtle add-row" onClick={() => add(newMask(`Mask ${masks.length + 1}`, { inset: { top: 60, right: 60, bottom: 60, left: 60 }, radius: 40 }))}>
        <Plus size={14} /> New mask
      </button>
    </div>
  );

  if (!mask) {
    return (
      <div className="looks">
        {list}
        <p className="hint">
          A mask hides part of a screen: round off the corners, fade the edges, fit an oval or odd-shaped surface, or keep
          light off part of the stage. Make one here, then pick it for a screen under Looks.
        </p>
      </div>
    );
  }

  const patch = (p: Partial<Mask>, key?: string) =>
    edit((d) => void Object.assign(d.masks.find((m) => m.id === mask.id)!, p), key ? `mask-${key}-${mask.id}` : undefined);
  const inset = (side: keyof Mask['inset'], v: number) => patch({ inset: { ...mask.inset, [side]: v } }, `inset-${side}`);
  const box = maskBox(mask);
  const usedBy = looks.flatMap((l) =>
    screens.filter((s) => l.screens[s.id]?.maskId === mask.id).map((s) => `${s.name} in “${l.name}”`),
  );

  return (
    <div className="looks">
      {list}
      <div className="look-edit">
        <div className="row look-head">
          <InlineEdit className="edit-title" value={mask.name} onCommit={(name) => patch({ name })} />
          <span className="grow" />
          <button
            className="icon-btn"
            aria-label="Delete mask"
            title="Delete mask"
            onClick={() => {
              edit((d) => {
                d.masks = d.masks.filter((m) => m.id !== mask.id);
                for (const l of d.looks) for (const sl of Object.values(l.screens)) if (sl.maskId === mask.id) sl.maskId = null;
              });
              setMaskId(null);
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>

        <div className="mask-edit">
          <MaskPreview mask={mask} width={360} />
          <div className="mask-fields">
            <label className="field">
              <span>Shape</span>
              <select aria-label="Mask shape" value={mask.shape} onChange={(e) => patch({ shape: e.target.value as Mask['shape'] })}>
                {SHAPES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </label>

            {mask.shape === 'image' ? (
              <>
                <label className="field">
                  <span>Picture</span>
                  <select aria-label="Mask picture" value={mask.mediaId ?? ''} onChange={(e) => patch({ mediaId: e.target.value || undefined })}>
                    <option value="">Choose…</option>
                    {images.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                </label>
                <button className="btn subtle add-row" onClick={() => fileRef.current?.click()}>Import a picture…</button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  aria-label="Mask picture file"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    const item = file && file.type.startsWith('image/') ? await importMediaFile(file) : null;
                    if (!item) return;
                    edit((d) => {
                      d.media.push(item);
                      const m = d.masks.find((x) => x.id === mask.id);
                      if (m) m.mediaId = item.id;
                    });
                  }}
                />
                <p className="hint">
                  Use a PNG the size of the output with see-through areas. Wherever the picture is solid the output is
                  hidden — the same convention as ProPresenter masks.
                </p>
              </>
            ) : (
              <>
                <div className="mask-insets" role="group" aria-label="Distance in from each edge">
                  <NumberField label="Top" value={mask.inset.top} min={0} max={STAGE_H} step={10} suffix="px" onChange={(v) => inset('top', v)} />
                  <NumberField label="Right" value={mask.inset.right} min={0} max={STAGE_W} step={10} suffix="px" onChange={(v) => inset('right', v)} />
                  <NumberField label="Bottom" value={mask.inset.bottom} min={0} max={STAGE_H} step={10} suffix="px" onChange={(v) => inset('bottom', v)} />
                  <NumberField label="Left" value={mask.inset.left} min={0} max={STAGE_W} step={10} suffix="px" onChange={(v) => inset('left', v)} />
                </div>
                <div className="mask-insets">
                  {mask.shape === 'rect' && (
                    <NumberField label="Corners" value={mask.radius} min={0} max={STAGE_H / 2} step={10} suffix="px" onChange={(v) => patch({ radius: v }, 'radius')} />
                  )}
                  <NumberField label="Soft edge" value={mask.feather} min={0} max={STAGE_H / 2} step={10} suffix="px" onChange={(v) => patch({ feather: v }, 'feather')} />
                </div>
                <p className="hint">
                  Keeps {Math.round(box.w)} × {Math.round(box.h)} of the {STAGE_W} × {STAGE_H} output.
                </p>
              </>
            )}
            <Toggle
              label={mask.shape === 'image' ? 'Show only where the picture is solid' : 'Hide the inside instead of the outside'}
              checked={mask.invert}
              onChange={(invert) => patch({ invert })}
            />
          </div>
        </div>
        <p className="hint">
          {usedBy.length
            ? `Used by ${usedBy.join(', ')}.`
            : 'Not used yet — pick it for a screen under Looks. What a mask hides shows the screen’s background: black, or nothing at all on a transparent feed.'}
        </p>
      </div>
    </div>
  );
}
