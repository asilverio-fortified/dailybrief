import { current, isDraft } from 'immer';
import type { Slide, SlideElement, TextStyle, Theme, Group } from '../types';
import { STAGE_H, STAGE_W } from '../types';

export const APP_NAME = 'Stagelight';

/**
 * Deep copy that also works on values read inside a store edit (immer drafts
 * are proxies, which structuredClone refuses).
 */
export function clone<T>(value: T): T {
  return structuredClone(isDraft(value) ? (current(value as never) as T) : value);
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export const FONT_FAMILIES = [
  'Inter Variable',
  'Montserrat Variable',
  'Oswald Variable',
  'Playfair Display Variable',
  'Bebas Neue',
  'Georgia',
  'Arial',
  'Helvetica Neue',
  'Times New Roman',
  'Courier New',
];

export function fontLabel(family: string): string {
  return family.replace(/ Variable$/, '');
}

export const GROUP_COLORS: Record<string, string> = {
  intro: '#8b8f98',
  verse: '#3b82f6',
  'pre-chorus': '#a855f7',
  chorus: '#ef4444',
  bridge: '#f59e0b',
  tag: '#14b8a6',
  interlude: '#64748b',
  instrumental: '#64748b',
  outro: '#8b8f98',
  ending: '#8b8f98',
  refrain: '#ef4444',
  blank: '#3f3f46',
  scripture: '#22c55e',
  title: '#eab308',
  point: '#06b6d4',
};

export const PALETTE = [
  '#3b82f6', '#ef4444', '#f59e0b', '#22c55e', '#a855f7', '#14b8a6',
  '#ec4899', '#eab308', '#06b6d4', '#64748b', '#8b8f98', '#f97316',
];

export function colorForGroup(name: string): string {
  const key = name.toLowerCase().replace(/\s*\d+$/, '').trim();
  return GROUP_COLORS[key] ?? '#64748b';
}

/** Suggest a live hotkey for a group name: "Verse 2" → "2", "Chorus" → "c". */
export function hotkeyForGroup(name: string): string | undefined {
  const lower = name.toLowerCase().trim();
  const m = lower.match(/^verse\s*(\d)$/);
  if (m) return m[1];
  const map: Record<string, string> = {
    chorus: 'c', 'chorus 1': 'c', 'chorus 2': 'x', refrain: 'c', bridge: 'b', 'bridge 1': 'b',
    'pre-chorus': 'p', 'pre-chorus 1': 'p', tag: 't', intro: 'i', outro: 'o', ending: 'e',
    interlude: 'n', blank: '.',
  };
  return map[lower];
}

/** Assign suggested hotkeys, skipping any already claimed by an earlier group. */
export function assignHotkeys(groups: Group[]): void {
  const used = new Set<string>();
  for (const g of groups) {
    if (g.hotkey) used.add(g.hotkey);
  }
  for (const g of groups) {
    if (g.hotkey) continue;
    const k = hotkeyForGroup(g.name);
    if (k && !used.has(k)) {
      g.hotkey = k;
      used.add(k);
    }
  }
}

export function defaultTextStyle(overrides: Partial<TextStyle> = {}): TextStyle {
  return {
    fontFamily: 'Montserrat Variable',
    fontSize: 84,
    fontWeight: 700,
    italic: false,
    uppercase: false,
    color: '#ffffff',
    align: 'center',
    vAlign: 'middle',
    lineHeight: 1.25,
    letterSpacing: 0,
    shadow: { enabled: true, color: 'rgba(0,0,0,0.75)', blur: 18, x: 0, y: 4 },
    stroke: { enabled: false, color: '#000000', width: 2 },
    autoFit: true,
    ...overrides,
  };
}

export const DEFAULT_BOX = { x: 120, y: 120, w: STAGE_W - 240, h: STAGE_H - 240 };

export function makeTextElement(text: string, theme?: Theme | null, overrides: Partial<SlideElement> = {}): SlideElement {
  const box = theme?.box ?? DEFAULT_BOX;
  return {
    id: uid(),
    type: 'text',
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    opacity: 1,
    text,
    style: clone(theme?.style ?? defaultTextStyle()),
    ...overrides,
  };
}

export function makeSlide(text: string | null, theme?: Theme | null): Slide {
  return {
    id: uid(),
    elements: text === null ? [] : [makeTextElement(text, theme)],
    background: theme?.background ?? null,
    notes: '',
    enabled: true,
  };
}

export function cloneSlide(slide: Slide): Slide {
  const copy = clone(slide);
  copy.id = uid();
  for (const el of copy.elements) el.id = uid();
  return copy;
}

/** The slide's main text box: the first text element without a special role. */
export function primaryTextElement(slide: Slide): SlideElement | undefined {
  return slide.elements.find((e) => e.type === 'text' && !e.name);
}

/** Everything a slide "says" (stage display, search). Role elements such as references are skipped. */
export function slideText(slide: Slide): string {
  return slide.elements
    .filter((e) => e.type === 'text' && !e.name)
    .map((e) => e.text ?? '')
    .join('\n')
    .trim();
}

/** Only the main text box (what Reflow edits). */
export function primaryText(slide: Slide): string {
  return (primaryTextElement(slide)?.text ?? '').trim();
}

export function formatDuration(totalSeconds: number): string {
  const neg = totalSeconds < 0;
  const s = Math.abs(Math.trunc(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const body = h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
  return (neg ? '-' : '') + body;
}

export function formatClock(d: Date, withSeconds = false): string {
  let h = d.getHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return withSeconds ? `${h}:${m}:${s} ${ampm}` : `${h}:${m} ${ampm}`;
}

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Relative luminance of a #rgb / #rrggbb colour (0 black … 1 white), or null when it is not one. */
function luminance(color: string): number | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
}

/**
 * The text colour to put on a coloured label: near-black or white, whichever contrasts more.
 * One of the two always reaches 4.5:1, so a label stays readable on any group colour.
 * A colour that is not a plain hex value gets white.
 */
export function inkOn(color: string): string {
  const l = luminance(color);
  if (l === null) return '#ffffff';
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? '#0b0b0c' : '#ffffff';
}

/** `{ background, color }` for a label filled with a group's colour. */
export function labelStyle(color: string): { background: string; color: string } {
  return { background: color, color: inkOn(color) };
}
