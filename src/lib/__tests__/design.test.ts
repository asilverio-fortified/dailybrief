import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUP_COLORS, inkOn, PALETTE } from '../util';

/**
 * The interface promises that every piece of text reaches 4.5:1 against what it sits on.
 * These checks read the colours from the stylesheet itself, so a changed token that breaks
 * the promise fails here rather than on a dim projector booth screen.
 */
type RGBA = [number, number, number, number];

function parse(color: string): RGBA {
  const c = color.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const v = parseInt(hex[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255, 1];
  }
  const m = /^rgba?\(([^)]+)\)$/.exec(c);
  if (!m) throw new Error(`cannot read colour: ${color}`);
  const [r, g, b, a = 1] = m[1].split(',').map((x) => Number(x.trim()));
  return [r, g, b, a];
}

const over = (fg: RGBA, bg: RGBA): RGBA => [0, 1, 2].map((i) => fg[3] * fg[i] + (1 - fg[3]) * bg[i]).concat(1) as RGBA;
const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const lum = (c: RGBA) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);

/** Contrast of `fg` on a stack of backgrounds, top first; the last one must be opaque. */
function contrast(fg: string, ...stack: string[]): number {
  let bg = parse(stack[stack.length - 1]);
  for (let i = stack.length - 2; i >= 0; i--) bg = over(parse(stack[i]), bg);
  const a = lum(over(parse(fg), bg));
  const b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');
const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)![1];
const token = (name: string): string => {
  const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(root);
  if (!m) throw new Error(`no token --${name}`);
  return m[1].trim();
};

const SURFACES = ['bg-0', 'bg-1', 'bg-2', 'bg-3', 'bg-4'];

describe('interface colours', () => {
  it.each(SURFACES)('primary and secondary text read on --%s', (bg) => {
    expect(contrast(token('text'), token(bg))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('muted'), token(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('white reads on the filled buttons and the raised segment', () => {
    for (const fill of ['accent-fill', 'accent-press', 'danger-fill', 'seg-on']) {
      expect(contrast('#ffffff', token(fill)), fill).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('blue, amber and red text read on panels, rows and controls', () => {
    for (const fg of ['accent-text', 'live', 'danger-text']) {
      for (const bg of ['bg-0', 'bg-1', 'bg-2', 'bg-3']) {
        expect(contrast(token(fg), token(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(token('ok'), token('bg-0'))).toBeGreaterThanOrEqual(4.5);
  });

  it('text reads on tinted surfaces', () => {
    for (const bg of ['bg-1', 'bg-2']) {
      expect(contrast(token('text'), token('accent-soft'), token(bg)), `selected row on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('accent-text'), token('accent-soft'), token(bg)), `blue on selected ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('live'), token('live-soft'), token(bg)), `amber on amber tint ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('danger-text'), token('danger-soft'), token(bg)), `red on red tint ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('muted'), token('fill'), token(bg)), `hint in a field on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('muted'), token('seg-track'), token(bg)), `segment label on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(token('on-live'), token('live'))).toBeGreaterThanOrEqual(4.5);
  });

  it('floating surfaces stay readable over anything, even a white slide', () => {
    for (const behind of ['#000000', '#ffffff']) {
      expect(contrast(token('text'), token('glass'), behind), `menu over ${behind}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('text'), token('glass-thick'), behind), `sheet over ${behind}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('muted'), token('glass-thick'), behind), `sheet hint over ${behind}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('inkOn', () => {
  it('picks dark text for light colours and white for dark ones', () => {
    expect(inkOn('#ffffff')).toBe('#0b0b0c');
    expect(inkOn('#eab308')).toBe('#0b0b0c');
    expect(inkOn('#000000')).toBe('#ffffff');
    expect(inkOn('#1e3a8a')).toBe('#ffffff');
    expect(inkOn('#fff')).toBe('#0b0b0c');
  });

  it('keeps every group colour label at 4.5:1 or better', () => {
    for (const color of [...Object.values(GROUP_COLORS), ...PALETTE]) {
      expect(contrast(inkOn(color), color), color).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('falls back to white for a colour it cannot read', () => {
    expect(inkOn('linear-gradient(red, blue)')).toBe('#ffffff');
  });
});
