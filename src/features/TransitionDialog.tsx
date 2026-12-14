import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Doc, ID, Slide, Transition, TransitionDirection } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { useApp, type TransitionFor } from '../store/store';
import { ScaledStage } from '../engine/Stage';
import { Transit } from '../engine/Transit';
import { TRANSITIONS, describeTransition, directionLabel, normalizeTransition, transitionKind } from '../lib/transitions';
import { slideText } from '../lib/util';
import { Modal, NumberField, Toggle } from './ui';

function findSlide(doc: Doc, presentationId: ID, slideId: ID): Slide | undefined {
  for (const g of doc.presentations[presentationId]?.groups ?? []) {
    const s = g.slides.find((x) => x.id === slideId);
    if (s) return s;
  }
  return undefined;
}

interface Target {
  title: string;
  /** What this transition is for, in a sentence. */
  about: string;
  /** Its own transition, or null when it follows something else. */
  own: Transition | null;
  /** What it follows when it has none of its own (absent for the show's two defaults). */
  follows?: { what: string; transition: Transition };
  /** Full-frame content (media) rather than text over a background. */
  opaque: boolean;
  write: (doc: Doc, t: Transition | null) => void;
}

/** Works out what the dialog is editing; null when it has been deleted meanwhile. */
function resolveTarget(doc: Doc, target: TransitionFor): Target | null {
  const { slideTransition, mediaTransition } = doc.settings;
  switch (target.kind) {
    case 'slides':
      return {
        title: 'Slide transition',
        about: 'How slides and announcements arrive, unless a presentation or a slide has its own.',
        own: slideTransition,
        opaque: false,
        write: (d, t) => void (d.settings.slideTransition = t ?? { type: 'dissolve', duration: 350 }),
      };
    case 'media':
      return {
        title: 'Media transition',
        about: 'How backgrounds, videos and cameras arrive, unless a media item has its own.',
        own: mediaTransition,
        opaque: true,
        write: (d, t) => void (d.settings.mediaTransition = t ?? { type: 'dissolve', duration: 900 }),
      };
    case 'presentation': {
      const p = doc.presentations[target.presentationId];
      if (!p) return null;
      return {
        title: `Transition — ${p.title}`,
        about: 'How the slides of this presentation arrive.',
        own: p.transition ?? null,
        follows: { what: 'the show', transition: slideTransition },
        opaque: false,
        write: (d, t) => {
          const pp = d.presentations[target.presentationId];
          if (!pp) return;
          if (t) pp.transition = t;
          else delete pp.transition;
        },
      };
    }
    case 'slide': {
      const p = doc.presentations[target.presentationId];
      const slide = findSlide(doc, target.presentationId, target.slideId);
      if (!p || !slide) return null;
      const words = slideText(slide).split('\n')[0];
      return {
        title: 'Transition — this slide',
        about: `How ${words ? `“${words}”` : 'this slide'} arrives each time it goes live.`,
        own: slide.transition ?? null,
        follows: p.transition ? { what: 'its presentation', transition: p.transition } : { what: 'the show', transition: slideTransition },
        opaque: false,
        write: (d, t) => {
          const s = findSlide(d, target.presentationId, target.slideId);
          if (!s) return;
          if (t) s.transition = t;
          else delete s.transition;
        },
      };
    }
    case 'item': {
      const item = doc.media.find((m) => m.id === target.mediaId);
      if (!item) return null;
      return {
        title: `Transition — ${item.name}`,
        about: 'How this media item arrives, on whichever screen it is sent to.',
        own: item.transition ?? null,
        follows: { what: 'the show', transition: mediaTransition },
        opaque: true,
        write: (d, t) => {
          const m = d.media.find((x) => x.id === target.mediaId);
          if (!m) return;
          if (t) m.transition = t;
          else delete m.transition;
        },
      };
    }
  }
}

const SAMPLES = [
  { background: 'radial-gradient(ellipse at 25% 30%, #2563eb 0%, transparent 60%), radial-gradient(ellipse at 80% 75%, #7c3aed 0%, transparent 55%), #050816', words: 'Amazing grace,\nhow sweet the sound' },
  { background: 'radial-gradient(ellipse at 70% 25%, #f59e0b 0%, transparent 55%), radial-gradient(ellipse at 20% 80%, #be123c 0%, transparent 60%), #140506', words: 'That saved a wretch\nlike me' },
];

/** The transition played on a loop between two sample pictures, exactly as an output plays it. */
function TransitionPreview({ transition, opaque, runs }: { transition: Transition; opaque: boolean; runs: number }) {
  const [n, setN] = useState(0);
  const signature = JSON.stringify(transition);
  // Any change starts it again, so what was just chosen is what is seen next.
  useEffect(() => {
    setN((v) => v + 1);
    const timer = setInterval(() => setN((v) => v + 1), Math.max(transition.duration, 0) + 1100);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, runs]);
  const sample = SAMPLES[n % 2];
  return (
    <ScaledStage width={520} className="transition-preview">
      <div className="output bg-black" style={{ width: STAGE_W, height: STAGE_H }} data-preview-step={n}>
        <div className="layer">
          {opaque ? (
            <Transit k={`m${n}`} transition={transition} opaque>
              <div className="media-fill" style={{ background: sample.background }} />
            </Transit>
          ) : (
            <div className="media-fill" style={{ background: SAMPLES[0].background }} />
          )}
        </div>
        {!opaque && (
          <div className="layer">
            <Transit k={`s${n}`} transition={transition}>
              <div className="transition-sample-text">{sample.words}</div>
            </Transit>
          </div>
        )}
      </div>
    </ScaledStage>
  );
}

const PACES: { id: NonNullable<Transition['easing']>; label: string }[] = [
  { id: 'linear', label: 'Even' },
  { id: 'smooth', label: 'Smooth' },
  { id: 'in', label: 'Slow start' },
  { id: 'out', label: 'Slow finish' },
];

/** Chooses a transition: for the whole show, or for one presentation, slide or media item. */
export function TransitionDialog() {
  const target = useApp((s) => s.ui.transitionFor);
  const doc = useApp((s) => s.doc);
  const { edit, setUI } = useApp.getState();
  const [runs, setRuns] = useState(0);
  const close = () => setUI({ dialog: null });
  const info = resolveTarget(doc, target);
  if (!info) return null;

  const value = normalizeTransition(info.own ?? info.follows?.transition);
  const kind = transitionKind(value.type);
  const key = `transition-${JSON.stringify(target)}`;
  const write = (t: Transition | null, coalesce?: string) => edit((d) => info.write(d, t), coalesce ? `${key}-${coalesce}` : undefined);
  const patch = (p: Partial<Transition>, coalesce?: string) => write(normalizeTransition({ ...value, ...p }), coalesce);
  const disabled = !info.own;
  const moving = kind.type !== 'cut';

  return (
    <Modal title={info.title} onClose={close} width={920} footer={<button className="btn primary" onClick={close}>Done</button>}>
      <p className="hint">{info.about}</p>
      {info.follows && (
        <div className="row transition-own">
          <Toggle
            label="Give it its own transition"
            checked={!!info.own}
            onChange={(on) => write(on ? normalizeTransition(info.follows!.transition) : null)}
          />
          {!info.own && <span className="muted">Follows {info.follows.what}: {describeTransition(info.follows.transition)}</span>}
        </div>
      )}
      <div className={`transition-editor ${disabled ? 'follows' : ''}`}>
        <div className="transition-tiles" role="radiogroup" aria-label="Transition">
          {TRANSITIONS.map((k) => (
            <button
              key={k.type}
              role="radio"
              aria-checked={k.type === value.type}
              className={`transition-tile ${k.type === value.type ? 'on' : ''}`}
              data-type={k.type}
              title={k.hint}
              disabled={disabled}
              onClick={() => patch({ type: k.type, direction: undefined, duration: value.duration || 500 })}
            >
              <i className={`transition-glyph glyph-${k.type}`} />
              <span>{k.label}</span>
            </button>
          ))}
        </div>
        <div className="transition-side">
          <TransitionPreview transition={value} opaque={info.opaque} runs={runs} />
          <div className="row transition-summary">
            <strong aria-label="Chosen transition">{describeTransition(value)}</strong>
            <span className="muted grow">{kind.hint}</span>
            <button className="icon-btn" title="Play it again" aria-label="Play the transition again" onClick={() => setRuns((r) => r + 1)}>
              <RotateCcw size={15} />
            </button>
          </div>
          {moving && (
            <div className="transition-controls">
              <label className="field">
                <span>Time</span>
                <input
                  type="range"
                  aria-label="Transition time"
                  min={100}
                  max={5000}
                  step={50}
                  value={Math.min(5000, value.duration)}
                  disabled={disabled}
                  onChange={(e) => patch({ duration: Number(e.target.value) }, 'time')}
                />
              </label>
              <NumberField
                label="Seconds"
                value={Math.round(value.duration / 10) / 100}
                min={0.05}
                max={10}
                step={0.05}
                suffix="s"
                onChange={(v) => patch({ duration: Math.round(v * 1000) }, 'time')}
              />
              {kind.directions && kind.directions.length > 1 && (
                <div className="field">
                  <span>Direction</span>
                  <div className="seg" role="radiogroup" aria-label="Direction">
                    {kind.directions.map((d: TransitionDirection) => (
                      <button
                        key={d}
                        role="radio"
                        aria-checked={value.direction === d}
                        className={value.direction === d ? 'on' : ''}
                        disabled={disabled}
                        onClick={() => patch({ direction: d })}
                      >
                        {directionLabel(kind, d)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {kind.soft && (
                <label className="field">
                  <span>Soft edge</span>
                  <input
                    type="range"
                    aria-label="Soft edge"
                    min={0}
                    max={1}
                    step={0.05}
                    value={value.softness ?? 0.15}
                    disabled={disabled}
                    onChange={(e) => patch({ softness: Number(e.target.value) }, 'soft')}
                  />
                </label>
              )}
              {kind.type !== 'flicker' && (
                <label className="field">
                  <span>Pace</span>
                  <select aria-label="Pace" value={value.easing ?? kind.easing} disabled={disabled} onChange={(e) => patch({ easing: e.target.value as Transition['easing'] })}>
                    {PACES.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
