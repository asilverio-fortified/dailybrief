import type { ID, LiveSlide, LiveState, Slide, StageElement, StageElementKind, StageLayout } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { makeSlide, uid } from './util';

export interface StageKindInfo {
  kind: StageElementKind;
  label: string;
  hint: string;
  /** A new element of this kind. */
  box: { w: number; h: number };
  defaults: Partial<StageElement>;
  /** Draws text whose size, colour and alignment can be set. */
  text: boolean;
}

export const STAGE_KINDS: StageKindInfo[] = [
  { kind: 'current', label: 'Current slide', hint: 'The words on screen now', box: { w: 1800, h: 420 }, defaults: { size: 110, color: '#ffffff', align: 'left' }, text: true },
  { kind: 'next', label: 'Next slide', hint: 'What comes next', box: { w: 1800, h: 260 }, defaults: { size: 64, color: '#fbbf24', align: 'left', caption: true }, text: true },
  { kind: 'notes', label: 'Slide notes', hint: 'Notes written on the live slide', box: { w: 1800, h: 160 }, defaults: { size: 40, color: '#93c5fd', align: 'left' }, text: true },
  { kind: 'title', label: 'Title and position', hint: 'Song, section and slide number', box: { w: 1100, h: 70 }, defaults: { size: 38, color: '#b8bfcc', align: 'left' }, text: true },
  { kind: 'clock', label: 'Clock', hint: 'Time of day', box: { w: 420, h: 90 }, defaults: { size: 64, color: '#ffffff', align: 'right' }, text: true },
  { kind: 'timer', label: 'Timer', hint: 'A countdown or stopwatch', box: { w: 380, h: 110 }, defaults: { size: 64, color: '#4ade80', align: 'right', caption: true, timerId: null }, text: true },
  { kind: 'video', label: 'Video countdown', hint: 'Time left in a foreground video', box: { w: 380, h: 110 }, defaults: { size: 64, color: '#4ade80', align: 'right', caption: true }, text: true },
  { kind: 'message', label: 'Stage message', hint: 'What the operator sends to the stage', box: { w: 1800, h: 110 }, defaults: { size: 54, color: '#ffffff', align: 'center' }, text: true },
  { kind: 'output', label: 'Screen preview', hint: 'What an audience screen is showing', box: { w: 640, h: 360 }, defaults: {}, text: false },
  { kind: 'input', label: 'Video input', hint: 'A live camera', box: { w: 640, h: 360 }, defaults: {}, text: false },
  { kind: 'label', label: 'Text', hint: 'Fixed words, such as a heading', box: { w: 600, h: 70 }, defaults: { size: 36, color: '#8d93a1', align: 'left', text: 'Label' }, text: true },
];

export const stageKind = (kind: StageElementKind): StageKindInfo => STAGE_KINDS.find((k) => k.kind === kind) ?? STAGE_KINDS[0];

export function newStageElement(kind: StageElementKind, patch: Partial<StageElement> = {}): StageElement {
  const info = stageKind(kind);
  return {
    id: uid(),
    kind,
    x: Math.round((STAGE_W - info.box.w) / 2),
    y: Math.round((STAGE_H - info.box.h) / 2),
    ...info.box,
    ...info.defaults,
    ...patch,
  };
}

const el = (kind: StageElementKind, x: number, y: number, w: number, h: number, patch: Partial<StageElement> = {}) =>
  newStageElement(kind, { x, y, w, h, ...patch });

/**
 * The layouts a new library starts with. `opts` carries the on/off choices an
 * older library made for its single fixed stage display, so "Standard" comes
 * out looking the way that library had it.
 */
export function defaultStageLayouts(opts: { clock?: boolean; next?: boolean; notes?: boolean; mainScreenId?: ID } = {}): StageLayout[] {
  const { clock = true, next = true, notes = true, mainScreenId = 'main' } = opts;
  // The meters line up from the right-hand edge; without a clock they move over.
  const right = clock ? 1480 : 1860;
  const standard: StageLayout = {
    id: 'stage-standard',
    name: 'Standard',
    background: '#000000',
    elements: [
      el('title', 60, 44, right - 620, 70),
      el('video', right - 520, 30, 250, 100, { size: 58 }),
      el('timer', right - 250, 30, 250, 100, { size: 58 }),
      ...(clock ? [el('clock', 1500, 36, 360, 84, { size: 58 })] : []),
      el('current', 60, 150, 1800, next ? 440 : 700),
      ...(next ? [el('next', 60, 620, 1800, 230)] : []),
      ...(notes ? [el('notes', 60, 870, 1800, 80)] : []),
      el('message', 60, 960, 1800, 96),
    ],
  };

  const lyrics: StageLayout = {
    id: 'stage-lyrics',
    name: 'Lyrics, large',
    background: '#000000',
    elements: [
      el('current', 60, 50, 1800, 640, { size: 150, align: 'center' }),
      el('next', 60, 720, 1800, 220, { size: 70, align: 'center', caption: false }),
      el('clock', 1500, 970, 360, 70, { size: 50 }),
      el('message', 60, 960, 1400, 90),
    ],
  };

  const speaker: StageLayout = {
    id: 'stage-speaker',
    name: 'Speaker',
    background: '#000000',
    elements: [
      el('label', 60, 40, 700, 50, { text: 'ON SCREEN', size: 28 }),
      el('output', 60, 100, 800, 450, { screenId: mainScreenId }),
      el('clock', 1380, 40, 480, 110, { size: 84 }),
      el('timer', 1380, 180, 480, 170, { size: 120 }),
      el('next', 900, 380, 960, 170, { size: 46 }),
      el('notes', 60, 590, 1800, 350, { size: 64, color: '#ffffff' }),
      el('message', 60, 960, 1800, 96),
    ],
  };
  return [standard, lyrics, speaker];
}

export function newStageLayout(name: string): StageLayout {
  return { id: uid(), name, background: '#000000', elements: [el('current', 60, 60, 1800, 600), el('clock', 1500, 950, 360, 84)] };
}

/** Keeps an element on the canvas and big enough to grab. */
export function clampStageBox(b: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const w = Math.round(Math.min(STAGE_W, Math.max(40, b.w)));
  const h = Math.round(Math.min(STAGE_H, Math.max(30, b.h)));
  return {
    w,
    h,
    x: Math.round(Math.min(STAGE_W - w, Math.max(0, b.x))),
    y: Math.round(Math.min(STAGE_H - h, Math.max(0, b.y))),
  };
}

function sampleSlide(text: string, notes = ''): Slide {
  return { ...makeSlide(text), notes };
}

/**
 * Something to look at while editing a layout with nothing live: a sample
 * slide, its next slide and a note. Whatever really is live is left alone.
 */
export function withStageSample(live: LiveState): LiveState {
  if (live.slide) return live;
  const slide: LiveSlide = {
    key: 'sample',
    presentationId: 'sample',
    presentationTitle: 'Amazing Grace',
    slideId: 'sample',
    index: 0,
    total: 8,
    groupName: 'Verse 1',
    groupColor: '#3b82f6',
    slide: sampleSlide('Amazing grace! How sweet the sound\nThat saved a wretch like me', 'Notes for this slide appear here'),
    next: { slide: sampleSlide('I once was lost, but now am found\nWas blind, but now I see'), groupName: 'Verse 1', groupColor: '#3b82f6' },
    copyright: null,
    auto: null,
  };
  return { ...live, slide };
}
