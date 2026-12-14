import { describe, expect, it } from 'vitest';
import { clampStageBox, defaultStageLayouts, newStageElement, newStageLayout, STAGE_KINDS, withStageSample } from '../stage';
import { STAGE_H, STAGE_W } from '../../types';
import type { LiveState } from '../../types';

describe('stage layouts', () => {
  it('starts with three layouts whose elements all sit on the canvas', () => {
    const layouts = defaultStageLayouts();
    expect(layouts.map((l) => l.name)).toEqual(['Standard', 'Lyrics, large', 'Speaker']);
    for (const layout of layouts) {
      expect(new Set(layout.elements.map((e) => e.id)).size).toBe(layout.elements.length);
      for (const e of layout.elements) {
        expect(e.x).toBeGreaterThanOrEqual(0);
        expect(e.y).toBeGreaterThanOrEqual(0);
        expect(e.x + e.w).toBeLessThanOrEqual(STAGE_W);
        expect(e.y + e.h).toBeLessThanOrEqual(STAGE_H);
      }
    }
  });

  it('keeps the meters on the canvas when the clock is left out', () => {
    const [standard] = defaultStageLayouts({ clock: false, next: false, notes: false });
    expect(standard.elements.map((e) => e.kind)).toEqual(['title', 'video', 'timer', 'current', 'message']);
    for (const e of standard.elements) expect(e.x + e.w).toBeLessThanOrEqual(STAGE_W);
    // Without "next" the words get the room.
    expect(standard.elements.find((e) => e.kind === 'current')!.h).toBeGreaterThan(600);
  });

  it('points the speaker layout at the main screen it is given', () => {
    const speaker = defaultStageLayouts({ mainScreenId: 'sanctuary' })[2];
    expect(speaker.elements.find((e) => e.kind === 'output')!.screenId).toBe('sanctuary');
  });

  it('makes a centred element of every kind', () => {
    for (const info of STAGE_KINDS) {
      const el = newStageElement(info.kind);
      expect(el.kind).toBe(info.kind);
      expect(el.x + el.w / 2).toBeCloseTo(STAGE_W / 2, 0);
      expect(el.y + el.h / 2).toBeCloseTo(STAGE_H / 2, 0);
    }
    expect(newStageElement('label').text).toBe('Label');
    expect(newStageLayout('Mine').elements.length).toBeGreaterThan(0);
  });

  it('keeps a moved or resized box on the canvas and big enough to grab', () => {
    expect(clampStageBox({ x: -50, y: -10, w: 400, h: 200 })).toEqual({ x: 0, y: 0, w: 400, h: 200 });
    expect(clampStageBox({ x: 1800, y: 1000, w: 400, h: 200 })).toEqual({ x: 1520, y: 880, w: 400, h: 200 });
    expect(clampStageBox({ x: 10.4, y: 10.6, w: 5, h: 5 })).toEqual({ x: 10, y: 11, w: 40, h: 30 });
    expect(clampStageBox({ x: 0, y: 0, w: 5000, h: 5000 })).toEqual({ x: 0, y: 0, w: STAGE_W, h: STAGE_H });
  });

  it('shows sample words only when nothing is live', () => {
    const empty = { slide: null } as LiveState;
    const sample = withStageSample(empty);
    expect(sample.slide?.next).toBeTruthy();
    expect(sample.slide?.slide.notes).not.toBe('');
    expect(empty.slide).toBeNull();
    expect(withStageSample(sample)).toBe(sample);
  });
});
