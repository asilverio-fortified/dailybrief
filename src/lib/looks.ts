import type { Doc, ID, LayerId, LiveScreen, Look, Mask, Screen, ScreenLook, Slide, Theme } from '../types';
import { STAGE_H } from '../types';
import { clone, defaultTextStyle, primaryTextElement, uid } from './util';

export const LAYERS: { id: LayerId; label: string; short?: string }[] = [
  { id: 'media', label: 'Media' },
  { id: 'slide', label: 'Slides' },
  { id: 'announcements', label: 'Announcements', short: 'Announce' },
  { id: 'props', label: 'Props' },
  { id: 'messages', label: 'Messages' },
];

export const ALL_LAYERS: Record<LayerId, boolean> = { media: true, slide: true, announcements: true, props: true, messages: true };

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
        stream: { layers: { media: false, slide: true, announcements: false, props: true, messages: true }, themeId: lower, maskId: null },
      },
    },
    { id: 'look-full', name: 'Full Screen Everywhere', screens: { main: fullScreenLook(), stream: fullScreenLook() } },
    {
      id: 'look-stream-clean',
      name: 'Stream Clean (no lyrics)',
      screens: {
        main: fullScreenLook(),
        stream: { layers: { media: false, slide: false, announcements: false, props: true, messages: false }, themeId: null, maskId: null },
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
export function resolveScreens(doc: Pick<Doc, 'screens' | 'looks' | 'themes' | 'masks' | 'settings'>): Record<ID, LiveScreen> {
  const look = doc.looks.find((l) => l.id === doc.settings.lookId) ?? doc.looks[0];
  const out: Record<ID, LiveScreen> = {};
  for (const screen of doc.screens) {
    const sl = screenLook(look, screen.id);
    out[screen.id] = {
      name: screen.name,
      kind: screen.kind,
      background: screen.background,
      layers: sl.layers,
      theme: (sl.themeId && doc.themes.find((t) => t.id === sl.themeId)) || null,
      mask: (sl.maskId && doc.masks.find((m) => m.id === sl.maskId)) || null,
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
  if (d.version !== 1 && d.version !== 2 && d.version !== 3) return null;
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
  doc.version = 3;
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
