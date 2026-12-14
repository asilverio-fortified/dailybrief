import { describe, expect, it } from 'vitest';
import { TRANSITIONS, describeTransition, normalizeTransition, recipe, transitionMask } from '../transitions';
import type { Transition } from '../../types';

const text = { opaque: false, arriving: true };
const media = { opaque: true, arriving: true };
const clearing = { opaque: true, arriving: false };

describe('transitions', () => {
  it('a cut, or no time, animates nothing', () => {
    expect(recipe({ type: 'cut', duration: 500 }, text)).toMatchObject({ duration: 0, enter: null, leave: null });
    expect(recipe({ type: 'wipe', duration: 0 }, text)).toMatchObject({ duration: 0, enter: null, leave: null });
    expect(recipe(null, text).type).toBe('dissolve');
  });

  it('every type has something to play in both directions', () => {
    for (const kind of TRANSITIONS.filter((k) => k.type !== 'cut')) {
      for (const direction of kind.directions ?? [undefined]) {
        const t: Transition = { type: kind.type, duration: 800, direction };
        const r = recipe(t, text);
        expect(r.duration, kind.type).toBe(800);
        expect(r.enter?.keyframes.length, kind.type).toBeGreaterThan(1);
        expect(r.leave?.keyframes.length, kind.type).toBeGreaterThan(1);
        // Clearing a layer has nothing arriving, but what is there still leaves.
        const out = recipe(t, clearing);
        expect(out.enter, kind.type).toBeNull();
        expect(out.leave, kind.type).not.toBeNull();
      }
    }
  });

  it('full-frame media is covered rather than faded, so a dissolve never dips to black', () => {
    expect(recipe({ type: 'dissolve', duration: 900 }, media).leave).toBeNull();
    expect(recipe({ type: 'wipe', duration: 900 }, media).leave).toBeNull();
    expect(recipe({ type: 'iris', duration: 900 }, media).leave).toBeNull();
    // Text has no background of its own: the old words have to go as the new arrive.
    expect(recipe({ type: 'dissolve', duration: 900 }, text).leave?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    // Some types move or dim what leaves whatever it is.
    expect(recipe({ type: 'push', duration: 900 }, media).leave).not.toBeNull();
    expect(recipe({ type: 'dip', duration: 900 }, media).leave).not.toBeNull();
  });

  it('fade through is out first, then in', () => {
    const r = recipe({ type: 'dip', duration: 1000 }, media);
    expect(r.leave!.keyframes[1]).toMatchObject({ opacity: 0, offset: 0.5 });
    expect(r.enter!.keyframes[1]).toMatchObject({ opacity: 0, offset: 0.5 });
  });

  it('additive adds the two pictures, both at full strength half way', () => {
    const r = recipe({ type: 'additive', duration: 1000 }, media);
    expect(r.enter).toMatchObject({ blend: true });
    expect(r.leave).toMatchObject({ blend: true });
    expect(r.enter!.keyframes[1]).toMatchObject({ opacity: 1, offset: 0.5 });
    expect(r.leave!.keyframes[1]).toMatchObject({ opacity: 1, offset: 0.5 });
  });

  it('a push travels the way it is pointed; both pictures move together', () => {
    const left = recipe({ type: 'push', duration: 500, direction: 'left' }, media);
    expect(left.enter!.keyframes[0]).toEqual({ transform: 'translate(100%, 0%)' });
    expect(left.leave!.keyframes[1]).toEqual({ transform: 'translate(-100%, 0%)' });
    const down = recipe({ type: 'push', duration: 500, direction: 'down' }, media);
    expect(down.enter!.keyframes[0]).toEqual({ transform: 'translate(0%, -100%)' });
    expect(down.leave!.keyframes[1]).toEqual({ transform: 'translate(0%, 100%)' });
    // Slide over moves only what arrives.
    const over = recipe({ type: 'slide', duration: 500, direction: 'left' }, media);
    expect(over.enter!.keyframes[0]).toEqual({ transform: 'translate(100%, 0%)' });
    expect(over.leave).toBeNull();
  });

  it('wipes are masks driven by one number, and what leaves is masked the other way round', () => {
    const r = recipe({ type: 'wipe', duration: 700, direction: 'left', softness: 0 }, text);
    expect(r.enter!.keyframes).toEqual([{ '--tp': 0 }, { '--tp': 1 }]);
    expect(r.enter!.mask).toContain('linear-gradient(270deg');
    expect(r.enter!.invert).toBeUndefined();
    expect(r.leave).toMatchObject({ mask: r.enter!.mask, invert: true });
    expect(transitionMask('wipe', 'down', 0)).toContain('180deg');
    expect(transitionMask('iris', 'out', 0.2)).toContain('radial-gradient');
    expect(transitionMask('clock', 'right', 0)).toContain('conic-gradient(#000');
    expect(transitionMask('clock', 'left', 0)).toContain('conic-gradient(transparent');
    expect(transitionMask('blinds', 'down', 0)).toContain('repeating-linear-gradient(180deg');
    expect(transitionMask('split', 'right', 0.5)).toContain('max(');
    expect(transitionMask('dissolve', 'right', 0)).toBeNull();
  });

  it('pace is the type\'s own unless one is chosen', () => {
    expect(recipe({ type: 'dissolve', duration: 500 }, text).enter!.easing).toBe('linear');
    expect(recipe({ type: 'push', duration: 500 }, text).enter!.easing).toContain('cubic-bezier');
    expect(recipe({ type: 'push', duration: 500, easing: 'linear' }, text).enter!.easing).toBe('linear');
  });

  it('makes anything it is handed safe to run', () => {
    expect(normalizeTransition(undefined)).toEqual({ type: 'dissolve', duration: 350 });
    expect(normalizeTransition({ type: 'explode', duration: 100 })).toEqual({ type: 'dissolve', duration: 350 });
    expect(normalizeTransition({ type: 'cut', duration: 350 })).toEqual({ type: 'cut', duration: 350 });
    expect(normalizeTransition({ type: 'wipe', duration: 99999999, direction: 'in', softness: 7, easing: 'bouncy' })).toEqual({ type: 'wipe', duration: 10000, direction: 'right', softness: 1 });
    expect(normalizeTransition({ type: 'push', duration: -5, direction: 'up', easing: 'out' })).toEqual({ type: 'push', duration: 0, direction: 'up', easing: 'out' });
    // A type that does not travel keeps no direction; one without a soft edge keeps no softness.
    expect(normalizeTransition({ type: 'dissolve', duration: 400, direction: 'left', softness: 0.5 })).toEqual({ type: 'dissolve', duration: 400 });
  });

  it('says what a transition is in a few words', () => {
    expect(describeTransition({ type: 'cut', duration: 500 })).toBe('Cut');
    expect(describeTransition({ type: 'dissolve', duration: 350 })).toBe('Dissolve · 0.35 s');
    expect(describeTransition({ type: 'wipe', duration: 1000, direction: 'left' })).toBe('Wipe left · 1 s');
    expect(describeTransition({ type: 'clock', duration: 1500 })).toBe('Clock clockwise · 1.5 s');
    expect(describeTransition({ type: 'iris', duration: 500, direction: 'in' })).toBe('Iris close · 0.5 s');
  });
});
