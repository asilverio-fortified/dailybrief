// Transitions: how content arrives on a layer and how what was there leaves.
//
// Every type is described as two animations — one for the arriving item, one
// for the leaving item — in the shape the browser's animation API takes. The
// wipes are masks whose edge is driven by one number, --tp, going 0 → 1.

import type { Transition, TransitionDirection, TransitionType } from '../types';

export interface TransitionKind {
  type: TransitionType;
  label: string;
  hint: string;
  /** Ways it can travel; the first is the default. */
  directions?: TransitionDirection[];
  /** Names for the directions where arrows would not say it. */
  directionLabels?: Partial<Record<TransitionDirection, string>>;
  /** Has a soft edge that can be widened. */
  soft?: boolean;
  easing: NonNullable<Transition['easing']>;
}

const SIDES: TransitionDirection[] = ['left', 'right', 'up', 'down'];

export const TRANSITIONS: TransitionKind[] = [
  { type: 'cut', label: 'Cut', hint: 'Straight on, no transition', easing: 'linear' },
  { type: 'dissolve', label: 'Dissolve', hint: 'One fades into the other', easing: 'linear' },
  { type: 'dip', label: 'Fade through', hint: 'Fades out completely, then the next fades in', easing: 'linear' },
  { type: 'additive', label: 'Additive', hint: 'Both at full strength in the middle: a bright cross-over', easing: 'linear' },
  { type: 'burn', label: 'Burn', hint: 'Flares to white on the way through', easing: 'linear' },
  { type: 'blur', label: 'Blur', hint: 'Goes out of focus and comes back as the next', easing: 'smooth' },
  { type: 'zoom', label: 'Zoom', hint: 'The next grows into place, or settles back into it', directions: ['in', 'out'], easing: 'smooth' },
  { type: 'push', label: 'Push', hint: 'The next pushes the last off the screen', directions: SIDES, easing: 'smooth' },
  { type: 'slide', label: 'Slide over', hint: 'The next slides in over the top', directions: SIDES, easing: 'out' },
  { type: 'wipe', label: 'Wipe', hint: 'An edge travels across the screen', directions: ['right', 'left', 'down', 'up'], soft: true, easing: 'linear' },
  {
    type: 'split', label: 'Split', hint: 'Opens from the middle like doors', soft: true, easing: 'smooth',
    directions: ['right', 'down'], directionLabels: { right: 'Sideways', down: 'Up and down' },
  },
  { type: 'iris', label: 'Iris', hint: 'A circle opens from the centre, or closes onto it', directions: ['out', 'in'], directionLabels: { out: 'Open', in: 'Close' }, soft: true, easing: 'smooth' },
  {
    type: 'clock', label: 'Clock', hint: 'Sweeps round like the hand of a clock', soft: true, easing: 'linear',
    directions: ['right', 'left'], directionLabels: { right: 'Clockwise', left: 'Anticlockwise' },
  },
  {
    type: 'blinds', label: 'Blinds', hint: 'Opens in strips', easing: 'linear',
    directions: ['right', 'down'], directionLabels: { right: 'Upright strips', down: 'Level strips' },
  },
  { type: 'flicker', label: 'Flicker', hint: 'Stutters in like a failing lamp', easing: 'linear' },
];

const BY_TYPE = new Map(TRANSITIONS.map((k) => [k.type, k]));

export const DIRECTION_LABELS: Record<TransitionDirection, string> = {
  left: 'Left', right: 'Right', up: 'Up', down: 'Down', in: 'In', out: 'Out',
};

export const MAX_TRANSITION_MS = 10000;
export const TRANSITION_TIMES = [150, 250, 350, 500, 750, 1000, 1500, 2000, 3000, 5000];

export function transitionKind(type: unknown): TransitionKind {
  return BY_TYPE.get(type as TransitionType) ?? BY_TYPE.get('dissolve')!;
}

export function directionLabel(kind: TransitionKind, d: TransitionDirection): string {
  return kind.directionLabels?.[d] ?? DIRECTION_LABELS[d];
}

/** A transition made safe to run: a known type, a sane time, a direction the type has. */
export function normalizeTransition(input: unknown, fallback: Transition = { type: 'dissolve', duration: 350 }): Transition {
  const t = input as Partial<Transition> | null | undefined;
  if (!t || typeof t !== 'object' || !BY_TYPE.has(t.type as TransitionType)) return { ...fallback };
  const kind = BY_TYPE.get(t.type as TransitionType)!;
  const duration = Number.isFinite(t.duration) ? Math.min(MAX_TRANSITION_MS, Math.max(0, Math.round(t.duration as number))) : fallback.duration;
  const out: Transition = { type: kind.type, duration };
  if (kind.directions) out.direction = kind.directions.includes(t.direction as TransitionDirection) ? t.direction : kind.directions[0];
  if (t.easing === 'linear' || t.easing === 'smooth' || t.easing === 'in' || t.easing === 'out') out.easing = t.easing;
  if (kind.soft && typeof t.softness === 'number' && Number.isFinite(t.softness)) out.softness = Math.min(1, Math.max(0, t.softness));
  return out;
}

/** "Wipe right · 0.5 s" */
export function describeTransition(t: Transition): string {
  const kind = transitionKind(t.type);
  if (kind.type === 'cut' || t.duration <= 0) return 'Cut';
  const d = kind.directions && kind.directions.length > 1 ? ` ${directionLabel(kind, t.direction ?? kind.directions[0]).toLowerCase()}` : '';
  return `${kind.label}${d} · ${Math.round(t.duration / 10) / 100} s`;
}

/** One side of a transition, ready for `element.animate()`. */
export interface Phase {
  keyframes: Keyframe[];
  easing: string;
  /** A mask whose edge follows --tp (the keyframes then animate --tp). */
  mask?: string;
  /** The mask shows what it would hide, and hides what it would show. */
  invert?: boolean;
  /** Add this item's light to what is under it instead of covering it. */
  blend?: boolean;
}

export interface Recipe {
  type: TransitionType;
  duration: number;
  enter: Phase | null;
  leave: Phase | null;
}

export interface TransitionContext {
  /** The content fills the frame (media, a camera), so what arrives covers what leaves. */
  opaque: boolean;
  /** Something is arriving (false when the layer is being cleared). */
  arriving: boolean;
}

const EASINGS: Record<NonNullable<Transition['easing']>, string> = {
  linear: 'linear',
  smooth: 'cubic-bezier(0.45, 0, 0.2, 1)',
  in: 'cubic-bezier(0.5, 0, 1, 1)',
  out: 'cubic-bezier(0, 0, 0.2, 1)',
};

const VECTORS: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const ANGLES: Record<string, number> = { up: 0, right: 90, down: 180, left: 270 };

const PROGRESS: Keyframe[] = [{ '--tp': 0 }, { '--tp': 1 }];
const P = 'var(--tp)';
const Q = `(1 - ${P})`;

/** The two stops of a soft edge that travels with `p`: fully shown before the first, fully hidden after the second. */
function edge(p: string, soft: number, unit: string): [string, string] {
  return [`calc((${p} * ${1 + soft} - ${soft}) * ${unit})`, `calc(${p} * ${1 + soft} * ${unit})`];
}

/** The mask for a wipe-like type: black where the arriving item shows. */
export function transitionMask(type: TransitionType, direction: TransitionDirection, softness: number): string | null {
  // Softness 0–1 becomes an edge up to half the screen wide.
  const soft = Math.round(Math.min(1, Math.max(0, softness)) * 50) / 100;
  switch (type) {
    case 'wipe': {
      const [a, b] = edge(P, soft, '100%');
      return `linear-gradient(${ANGLES[direction] ?? 90}deg, #000 ${a}, transparent ${b})`;
    }
    case 'split': {
      const half = `${P} * ${1 + soft} * 50%`;
      const w = `${soft * 50}%`;
      const inner = `max(${half} - ${w}, 0%)`;
      return `linear-gradient(${direction === 'down' ? 180 : 90}deg, transparent calc(50% - ${half}), #000 calc(50% - ${inner}), #000 calc(50% + ${inner}), transparent calc(50% + ${half}))`;
    }
    case 'iris': {
      if (direction === 'in') {
        const [a, b] = edge(Q, soft, '100%');
        return `radial-gradient(circle farthest-corner at 50% 50%, transparent ${a}, #000 ${b})`;
      }
      const [a, b] = edge(P, soft, '100%');
      return `radial-gradient(circle farthest-corner at 50% 50%, #000 ${a}, transparent ${b})`;
    }
    case 'clock': {
      // A wide soft edge on a sweep looks like a smear; keep it narrow.
      const s = Math.round(soft * 30) / 100;
      if (direction === 'left') {
        const [a, b] = edge(Q, s, '360deg');
        return `conic-gradient(transparent ${a}, #000 ${b})`;
      }
      const [a, b] = edge(P, s, '360deg');
      return `conic-gradient(#000 ${a}, transparent ${b})`;
    }
    case 'blinds': {
      const strip = '12.5%';
      return `repeating-linear-gradient(${direction === 'down' ? 180 : 90}deg, #000 0 calc(${P} * ${strip}), transparent calc(${P} * ${strip}) ${strip})`;
    }
    default:
      return null;
  }
}

const fade = (from: number, to: number): Keyframe[] => [{ opacity: from }, { opacity: to }];

/** Flicker: on and off at uneven moments, ending on `last`. */
function stutter(last: 0 | 1): Keyframe[] {
  const at = [0, 0.1, 0.16, 0.3, 0.38, 0.55, 0.62, 0.8];
  const frames: Keyframe[] = at.map((offset, i) => ({ offset, opacity: (i % 2 === 0 ? 1 - last : last), easing: 'step-end' }));
  frames.push({ offset: 1, opacity: last });
  return frames;
}

/**
 * What to animate for a transition. `enter` is for the arriving item and
 * `leave` for the one it replaces; null means that side simply stays as it is
 * (and a leaving item is removed when the time is up).
 */
export function recipe(input: Transition | null | undefined, ctx: TransitionContext): Recipe {
  const t = normalizeTransition(input);
  const kind = transitionKind(t.type);
  const none: Recipe = { type: 'cut', duration: 0, enter: null, leave: null };
  if (t.type === 'cut' || t.duration <= 0) return none;

  const easing = EASINGS[t.easing ?? kind.easing];
  const direction = t.direction ?? kind.directions?.[0] ?? 'right';
  // Full-frame content that is being covered does not need to fade: fading it would dip towards black.
  const covered = ctx.opaque && ctx.arriving;
  const phase = (keyframes: Keyframe[], extra: Partial<Phase> = {}): Phase => ({ keyframes, easing, ...extra });
  let enter: Phase | null = null;
  let leave: Phase | null = null;

  switch (t.type) {
    case 'dissolve':
      enter = phase(fade(0, 1));
      leave = covered ? null : phase(fade(1, 0));
      break;
    case 'dip':
      enter = phase([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }]);
      leave = phase([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }]);
      break;
    case 'additive':
      enter = phase([{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }], { blend: true });
      leave = phase([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { blend: true });
      break;
    case 'burn':
      enter = phase([
        { opacity: 0, filter: 'brightness(4) saturate(0.4)' },
        { opacity: 1, filter: 'brightness(2.6) saturate(0.7)', offset: 0.5 },
        { opacity: 1, filter: 'brightness(1) saturate(1)' },
      ]);
      leave = phase([
        { opacity: 1, filter: 'brightness(1)' },
        { opacity: covered ? 1 : 0, filter: 'brightness(4)', offset: 0.5 },
        { opacity: covered ? 1 : 0, filter: 'brightness(4)' },
      ]);
      break;
    case 'blur':
      enter = phase([{ opacity: 0, filter: 'blur(48px)' }, { opacity: 1, filter: 'blur(0px)' }]);
      leave = phase(covered
        ? [{ filter: 'blur(0px)' }, { filter: 'blur(48px)' }]
        : [{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(48px)' }]);
      break;
    case 'zoom': {
      const [from, to] = direction === 'out' ? [1.3, 0.8] : [0.8, 1.3];
      enter = phase([{ opacity: 0, transform: `scale(${from})` }, { opacity: 1, transform: 'scale(1)' }]);
      leave = phase(covered
        ? [{ transform: 'scale(1)' }, { transform: `scale(${to})` }]
        : [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: `scale(${to})` }]);
      break;
    }
    case 'push':
    case 'slide': {
      const [dx, dy] = VECTORS[direction] ?? VECTORS.left;
      // Travelling left means arriving from the right.
      enter = phase([{ transform: `translate(${-dx * 100}%, ${-dy * 100}%)` }, { transform: 'translate(0%, 0%)' }]);
      if (t.type === 'push' || !ctx.arriving) leave = phase([{ transform: 'translate(0%, 0%)' }, { transform: `translate(${dx * 100}%, ${dy * 100}%)` }]);
      else leave = covered ? null : phase(fade(1, 0));
      break;
    }
    case 'flicker':
      enter = phase(stutter(1), { easing: 'linear' });
      leave = covered ? null : phase(stutter(0), { easing: 'linear' });
      break;
    default: {
      const mask = transitionMask(t.type, direction, t.softness ?? (kind.soft ? 0.15 : 0));
      if (!mask) return none;
      enter = phase(PROGRESS, { mask });
      // What leaves is hidden exactly where the next is shown.
      leave = covered ? null : phase(PROGRESS, { mask, invert: true });
    }
  }

  return { type: t.type, duration: t.duration, enter: ctx.arriving ? enter : null, leave };
}
