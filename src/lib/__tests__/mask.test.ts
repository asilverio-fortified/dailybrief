import { describe, expect, it } from 'vitest';
import { newMask } from '../looks';
import { maskBox, maskStyle, maskSvg } from '../mask';

describe('masks', () => {
  it('turns insets into the area that is kept', () => {
    const b = maskBox(newMask('m', { inset: { top: 40, right: 100, bottom: 60, left: 20 }, radius: 30 }));
    expect(b).toMatchObject({ x: 20, y: 40, w: 1800, h: 980, radius: 30, feather: 0 });
  });

  it('never lets insets, radius or soft edge exceed what is left', () => {
    const b = maskBox(newMask('m', { inset: { top: 600, right: 0, bottom: 600, left: 1900 }, radius: 999, feather: 999 }));
    expect(b.w).toBe(20);
    expect(b.h).toBe(0);
    expect(b.radius).toBe(0);
    expect(b.feather).toBe(0);
    expect(maskBox(newMask('m', { inset: { top: -5, right: NaN, bottom: 0, left: 0 } }))).toMatchObject({ x: 0, y: 0, w: 1920, h: 1080 });
  });

  it('draws a rectangle, and pulls a soft edge inside the shape', () => {
    const hard = maskSvg(newMask('m', { inset: { top: 10, right: 10, bottom: 10, left: 10 }, radius: 50 }));
    expect(hard).toContain('<rect x="10" y="10" width="1900" height="1060" rx="50"');
    expect(hard).not.toContain('filter');
    const soft = maskSvg(newMask('m', { feather: 100 }));
    expect(soft).toContain('<rect x="100" y="100" width="1720" height="880"');
    expect(soft).toContain('stdDeviation="50"');
  });

  it('draws an ellipse inside its insets', () => {
    const svg = maskSvg(newMask('m', { shape: 'ellipse', inset: { top: 0, right: 420, bottom: 0, left: 420 } }));
    expect(svg).toContain('<ellipse cx="960" cy="540" rx="540" ry="540"');
  });

  it('keeps the inside of a shape, or cuts it out when inverted', () => {
    const keep = maskStyle(newMask('m'))!;
    expect(String(keep.maskImage)).toMatch(/^url\("data:image\/svg\+xml,/);
    expect(keep.maskComposite).toBeUndefined();
    const cut = maskStyle(newMask('m', { invert: true }))!;
    expect(String(cut.maskImage)).toMatch(/^linear-gradient/);
    expect(cut.maskComposite).toBe('exclude');
  });

  it('hides what a picture covers, and waits for the picture to load', () => {
    const picture = newMask('m', { shape: 'image', mediaId: 'img' });
    expect(maskStyle(picture, null)).toBeUndefined();
    const hide = maskStyle(picture, 'blob:x')!;
    expect(hide.maskComposite).toBe('exclude');
    expect(String(hide.maskImage)).toContain('url("blob:x")');
    const show = maskStyle({ ...picture, invert: true }, 'blob:x')!;
    expect(show.maskImage).toBe('url("blob:x")');
    expect(maskStyle(null)).toBeUndefined();
  });
});
