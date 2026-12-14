import type { CSSProperties } from 'react';
import type { Mask } from '../types';
import { STAGE_H, STAGE_W } from '../types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

/** The visible area of a shape mask as numbers the renderer and the editor agree on. */
export function maskBox(mask: Pick<Mask, 'inset' | 'radius' | 'feather'>): {
  x: number; y: number; w: number; h: number; radius: number; feather: number;
} {
  const left = clamp(mask.inset.left, 0, STAGE_W);
  const top = clamp(mask.inset.top, 0, STAGE_H);
  const w = Math.max(0, STAGE_W - left - clamp(mask.inset.right, 0, STAGE_W));
  const h = Math.max(0, STAGE_H - top - clamp(mask.inset.bottom, 0, STAGE_H));
  // A soft edge can be at most half the shape, or nothing would be left of it.
  const feather = clamp(mask.feather, 0, Math.min(w, h) / 2);
  return { x: left, y: top, w, h, radius: clamp(mask.radius, 0, Math.min(w, h) / 2), feather };
}

/**
 * A shape mask as an SVG picture: white where the output is kept. The soft
 * edge is a blur of a slightly smaller shape, so it fades out exactly at the
 * shape's edge and never spills outside it.
 */
export function maskSvg(mask: Mask): string {
  const b = maskBox(mask);
  const f = b.feather;
  const x = b.x + f;
  const y = b.y + f;
  const w = Math.max(0, b.w - 2 * f);
  const h = Math.max(0, b.h - 2 * f);
  const blur = f > 0 ? ' filter="url(#f)"' : '';
  const shape = mask.shape === 'ellipse'
    ? `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="#fff"${blur}/>`
    : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.max(0, b.radius - f)}" fill="#fff"${blur}/>`;
  const defs = f > 0
    ? `<defs><filter id="f" filterUnits="userSpaceOnUse" x="0" y="0" width="${STAGE_W}" height="${STAGE_H}"><feGaussianBlur stdDeviation="${f / 2}"/></filter></defs>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${STAGE_W}" height="${STAGE_H}" viewBox="0 0 ${STAGE_W} ${STAGE_H}" preserveAspectRatio="none">${defs}${shape}</svg>`;
}

const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/**
 * CSS that applies a mask to the element holding a screen's layers. `imageUrl`
 * is the loaded picture for an image mask (until it loads, nothing is masked).
 */
export function maskStyle(mask: Mask | null | undefined, imageUrl?: string | null): CSSProperties | undefined {
  if (!mask) return undefined;
  let image: string;
  // Shapes keep their inside; a picture hides what it covers. `invert` flips either.
  let cutOut: boolean;
  if (mask.shape === 'image') {
    if (!imageUrl) return undefined;
    image = `url("${imageUrl}")`;
    cutOut = !mask.invert;
  } else {
    image = svgUrl(maskSvg(mask));
    cutOut = mask.invert;
  }
  const css: CSSProperties = {
    maskImage: cutOut ? `linear-gradient(#000, #000), ${image}` : image,
    maskSize: '100% 100%',
    maskRepeat: 'no-repeat',
    maskPosition: '0 0',
  };
  if (cutOut) css.maskComposite = 'exclude';
  return css;
}
