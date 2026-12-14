import type { Doc, ID, LayerId, LiveScreen, Look, Mask, Screen, ScreenLook, Slide, Theme } from '../types';
import { STAGE_H } from '../types';
import { clone, defaultTextStyle, primaryTextElement, uid } from './util';
import { defaultStageLayouts } from './stage';
import { normalizeTransition } from './transitions';

export const LAYERS: { id: LayerId; label: string; short?: string }[] = [
  { id: 'video', label: 'Video input', short: 'Video' },
  { id: 'media', label: 'Media' },
  { id: 'slide', label: 'Slides' },
  { id: 'announcements', label: 'Announcements', short: 'Announce' },
  { id: 'props', label: 'Props' },
  { id: 'messages', label: 'Messages' },
];

export const ALL_LAYERS: Record<LayerId, boolean> = { video: true, media: true, slide: true, announcements: true, props: true, messages: true };

export function fullScreenLook(): ScreenLook {
  return { layers: { ...ALL_LAYERS }, themeId: null, maskId: null };
}

export function defaultScreens(): Screen[] {
  return [
    { id: 'main', name: 'Main', kind: 'audience', background: 'black', display: null },
    { id: 'stream', name: 'Stream', kind: 'audience', background: 'transparent', display: null },
    { id: 'stage', name: 'Stage', kind: 'stage', background: 'black', display: null },
  ];
}

export function defaultLooks(themes: Theme[]): Look[] {
  const lower = themes.find((t) => t.id === 'theme-lower')?.id ?? null;
  return [
    {
      id: 'look-default',
      name: 'Room + Stream Lower Thirds',
      screens: {
        main: fullScreenLook(),
        // The stream keys lyrics over the camera: no backgrounds, lower-third text.
        stream: { layers: { video: false, media: false, slide: true, announcements: false, props: true, messages: true }, themeId: lower, maskId: null },
      },
    },
    { id: 'look-full', name: 'Full Screen Everywhere', screens: { main: fullScreenLook(), stream: fullScreenLook() } },
    {
      id: 'look-stream-clean',
      name: 'Stream Clean (no lyrics)',
      screens: {
        main: fullScreenLook(),
        stream: { layers: { video: false, media: false, slide: false, announcements: false, props: true, messages: false }, themeId: null, maskId: null },
      },
    },
  ];
}

export function newLook(name: string): Look {
  return { id: uid(), name, screens: {} };
}

/** A look's settings for one screen; screens a look does not mention get everything. */
export function screenLook(look: Look | undefined, screenId: ID): ScreenLook {
  return look?.screens[screenId] ?? fullScreenLook();
}

/** Resolves the active look into the per-screen configuration outputs render from. */
export function resolveScreens(doc: Pick<Doc, 'screens' | 'looks' | 'themes' | 'masks' | 'stageLayouts' | 'settings'>): Record<ID, LiveScreen> {
  const look = doc.looks.find((l) => l.id === doc.settings.lookId) ?? doc.looks[0];
  const out: Record<ID, LiveScreen> = {};
  for (const screen of doc.screens) {
    const sl = screenLook(look, screen.id);
    out[screen.id] = {
      id: screen.id,
      name: screen.name,
      kind: screen.kind,
      background: screen.background,
      layers: sl.layers,
      theme: (sl.themeId && doc.themes.find((t) => t.id === sl.themeId)) || null,
      mask: (sl.maskId && doc.masks.find((m) => m.id === sl.maskId)) || null,
      stageLayout: screen.kind === 'stage'
        ? (doc.stageLayouts.find((l) => l.id === screen.stageLayoutId) ?? doc.stageLayouts[0] ?? null)
        : null,
    };
  }
  return out;
}

const themedCache = new WeakMap<Slide, WeakMap<Theme, Slide>>();

/**
 * A slide as it appears on a screen with a theme override: the main text moves
 * into the theme's box and style, the slide takes the theme's background, and
 * decorative elements are dropped. A scripture reference is kept as a small
 * line under the text.
 */
export function themedSlide(slide: Slide, theme: Theme): Slide {
  let byTheme = themedCache.get(slide);
  if (!byTheme) themedCache.set(slide, (byTheme = new WeakMap()));
  const cached = byTheme.get(theme);
  if (cached) return cached;

  const out: Slide = { ...slide, background: theme.background, elements: [] };
  const main = primaryTextElement(slide);
  if (main) {
    out.elements.push({ ...main, ...theme.box, style: clone(theme.style) });
  }
  const reference = slide.elements.find((e) => e.type === 'text' && e.name === 'reference');
  if (reference) {
    const h = Math.round(theme.style.fontSize * 0.75);
    out.elements.push({
      ...reference,
      x: theme.box.x,
      w: theme.box.w,
      h,
      y: Math.min(theme.box.y + theme.box.h + 4, STAGE_H - h - 8),
      style: defaultTextStyle({
        fontFamily: theme.style.fontFamily,
        fontSize: Math.round(theme.style.fontSize * 0.5),
        fontWeight: 600,
        align: theme.style.align,
        vAlign: 'top',
        color: theme.style.color,
        shadow: theme.style.shadow,
      }),
    });
  }
  byTheme.set(theme, out);
  return out;
}

/** Brings documents saved by earlier versions up to the current shape. */
export function migrateDoc(input: unknown): Doc | null {
  const d = input as Record<string, unknown> | null;
  if (!d || typeof d !== 'object' || !d.presentations || !Array.isArray(d.playlists) || !d.settings) return null;
  if (typeof d.version !== 'number' || d.version < 1 || d.version > 7) return null;
  const doc = d as unknown as Doc & { settings: Doc['settings'] & { displays?: { audience: number | null; stage: number | null } } };

  if (!Array.isArray(doc.screens) || !doc.screens.length) {
    doc.screens = defaultScreens();
    const old = doc.settings.displays;
    if (old) {
      doc.screens[0].display = old.audience ?? null;
      doc.screens[2].display = old.stage ?? null;
    }
  }
  delete doc.settings.displays;
  if (!Array.isArray(doc.looks) || !doc.looks.length) doc.looks = defaultLooks(doc.themes ?? []);
  if (!doc.looks.some((l) => l.id === doc.settings.lookId)) doc.settings.lookId = doc.looks[0].id;
  doc.settings.network ??= { enabled: false, port: 4680, remote: false, pin: newPin() };
  // Version 3 added the announcement layer and masks.
  if (!Array.isArray(doc.masks)) doc.masks = [];
  for (const look of doc.looks) {
    for (const sl of Object.values(look.screens)) {
      sl.layers.announcements ??= true;
      if (!sl.maskId || !doc.masks.some((m) => m.id === sl.maskId)) sl.maskId = null;
    }
  }
  // Version 4 added video inputs and editable stage layouts.
  if (!Array.isArray(doc.videoInputs)) doc.videoInputs = [];
  for (const look of doc.looks) {
    // A screen that takes no backgrounds (a keyed stream) should not start showing the camera.
    for (const sl of Object.values(look.screens)) sl.layers.video ??= sl.layers.media;
  }
  const stage = (doc.settings.stage ?? { timerId: null }) as Doc['settings']['stage'] & { showClock?: boolean; showNext?: boolean; showNotes?: boolean };
  if (!Array.isArray(doc.stageLayouts) || !doc.stageLayouts.length) {
    doc.stageLayouts = defaultStageLayouts({
      clock: stage.showClock ?? true,
      next: stage.showNext ?? true,
      notes: stage.showNotes ?? true,
      mainScreenId: doc.screens.find((s) => s.kind === 'audience')?.id,
    });
  }
  doc.settings.stage = { timerId: stage.timerId ?? null };
  for (const screen of doc.screens) {
    if (screen.stageLayoutId && !doc.stageLayouts.some((l) => l.id === screen.stageLayoutId)) screen.stageLayoutId = null;
  }
  // Version 5 added actions on slides, macros and controller bindings.
  if (!Array.isArray(doc.macros)) doc.macros = [];
  doc.settings.midi ??= { enabled: false, bindings: [] };
  // Version 6 added audio playlists, fades and trimmed clips.
  if (!Array.isArray(doc.audioPlaylists)) doc.audioPlaylists = [];
  doc.settings.audio ??= { fade: 1.5 };
  // Version 7 added scenes (media per screen) and the transition library.
  if (!Array.isArray(doc.scenes)) doc.scenes = [];
  doc.settings.slideTransition = normalizeTransition(doc.settings.slideTransition, { type: 'dissolve', duration: 350 });
  doc.settings.mediaTransition = normalizeTransition(doc.settings.mediaTransition, { type: 'dissolve', duration: 900 });
  doc.version = 7;
  return doc;
}

export function newMask(name: string, patch: Partial<Mask> = {}): Mask {
  return {
    id: uid(),
    name,
    shape: 'rect',
    inset: { top: 0, right: 0, bottom: 0, left: 0 },
    radius: 0,
    feather: 0,
    invert: false,
    ...patch,
  };
}

export function newPin(): string {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(100000 + (n[0] % 900000));
}
