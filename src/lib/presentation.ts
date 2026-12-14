import type { Arrangement, Group, ID, Presentation, Slide, Theme } from '../types';
import type { ParsedSong } from './songParser';
import { assignHotkeys, clone, colorForGroup, makeSlide, primaryText, primaryTextElement, uid } from './util';

export interface FlatSlide {
  slide: Slide;
  group: Group;
  /** position in the flattened, arrangement-ordered list */
  index: number;
  firstOfGroup: boolean;
}

export function activeArrangement(p: Presentation): Arrangement | null {
  return p.arrangements.find((a) => a.id === p.activeArrangementId) ?? null;
}

/** Groups in playback order: the active arrangement, or document order. */
export function orderedGroups(p: Presentation): Group[] {
  const arr = activeArrangement(p);
  if (!arr) return p.groups;
  const byId = new Map(p.groups.map((g) => [g.id, g]));
  return arr.groupIds.map((id) => byId.get(id)).filter((g): g is Group => !!g);
}

export function flatten(p: Presentation): FlatSlide[] {
  const out: FlatSlide[] = [];
  for (const group of orderedGroups(p)) {
    group.slides.forEach((slide, i) => {
      out.push({ slide, group, index: out.length, firstOfGroup: i === 0 });
    });
  }
  return out;
}

/** The two layers a presentation's slides can play on, as keys of the live state. */
export type SlideLayer = 'slide' | 'announcement';

export function layerOf(p: Pick<Presentation, 'destination'>): SlideLayer {
  return p.destination === 'announcements' ? 'announcement' : 'slide';
}

/**
 * The enabled slide one step from `from` (dir 1 or -1), wrapping round when
 * `loop` is set. -1 when there is nowhere to go — including a loop whose only
 * enabled slide is the current one.
 */
export function stepIndex(flat: FlatSlide[], from: number, dir: 1 | -1, loop: boolean): number {
  for (let i = from + dir; i >= 0 && i < flat.length; i += dir) {
    if (flat[i].slide.enabled) return i;
  }
  if (!loop) return -1;
  for (let i = dir > 0 ? 0 : flat.length - 1; i !== from && i >= 0 && i < flat.length; i += dir) {
    if (flat[i].slide.enabled) return i;
  }
  return -1;
}

export function findSlide(p: Presentation, slideId: ID): { group: Group; index: number; slide: Slide } | null {
  for (const group of p.groups) {
    const index = group.slides.findIndex((s) => s.id === slideId);
    if (index >= 0) return { group, index, slide: group.slides[index] };
  }
  return null;
}

export function newPresentation(title: string, theme: Theme | null, category: Presentation['category'] = 'general'): Presentation {
  const now = Date.now();
  return {
    id: uid(),
    title,
    category,
    groups: [],
    arrangements: [],
    activeArrangementId: null,
    themeId: theme?.id ?? null,
    ccli: {},
    createdAt: now,
    updatedAt: now,
  };
}

export function groupsFromParsed(parsed: ParsedSong['groups'], theme: Theme | null): Group[] {
  const groups: Group[] = parsed.map((g) => ({
    id: uid(),
    name: g.name,
    color: colorForGroup(g.name),
    slides: g.slides.map((text) => makeSlide(text, theme)),
  }));
  assignHotkeys(groups);
  return groups;
}

export function presentationFromSong(song: ParsedSong, fallbackTitle: string, theme: Theme | null): Presentation {
  const p = newPresentation(song.title ?? fallbackTitle, theme, 'song');
  p.groups = groupsFromParsed(song.groups, theme);
  p.ccli = {
    songNumber: song.songNumber ?? undefined,
    author: song.author ?? undefined,
    copyright: song.copyright ?? undefined,
  };
  return p;
}

/**
 * Rebuilds groups from reflowed text while keeping the look of existing slides:
 * slide N of a group reuses that slide's styling when it still exists.
 */
export function reflowGroups(p: Presentation, parsed: ParsedSong['groups'], theme: Theme | null): Group[] {
  const oldByName = new Map<string, Group[]>();
  for (const g of p.groups) {
    const list = oldByName.get(g.name) ?? [];
    list.push(g);
    oldByName.set(g.name, list);
  }
  const template = p.groups.flatMap((g) => g.slides).find((s) => s.elements.some((e) => e.type === 'text')) ?? null;

  const groups = parsed.map((pg) => {
    const old = oldByName.get(pg.name)?.shift() ?? null;
    const slides = pg.slides.map((text, i) => {
      const base = old?.slides[i] ?? template;
      if (!base) return makeSlide(text, theme);
      const slide: Slide = clone(base);
      // Reuse ids for slides that still exist so selection/live cursors stay valid.
      if (!old?.slides[i]) {
        slide.id = uid();
        slide.notes = '';
        slide.enabled = true;
        // New slides only inherit the main text box, not extras like references or images.
        const main = primaryTextElement(slide);
        slide.elements = main ? [main] : [];
        for (const el of slide.elements) el.id = uid();
      }
      const textEl = primaryTextElement(slide);
      if (textEl) textEl.text = text;
      else slide.elements.push(...makeSlide(text, theme).elements);
      return slide;
    });
    return {
      id: old?.id ?? uid(),
      name: pg.name,
      color: old?.color ?? colorForGroup(pg.name),
      hotkey: old?.hotkey,
      slides,
    } satisfies Group;
  });
  assignHotkeys(groups);
  return groups;
}

export function toParsedGroups(p: Presentation): ParsedSong['groups'] {
  return p.groups.map((g) => ({ name: g.name, slides: g.slides.map(primaryText) }));
}

/** Applies a theme's background, text box and text style to every slide. */
export function applyTheme(p: Presentation, theme: Theme): void {
  p.themeId = theme.id;
  for (const g of p.groups) {
    for (const s of g.slides) {
      s.background = theme.background;
      const el = primaryTextElement(s);
      if (el) {
        Object.assign(el, theme.box);
        el.style = clone(theme.style);
      }
    }
  }
  p.updatedAt = Date.now();
}

export function copyrightLine(p: Presentation, license: string): string | null {
  if (p.category !== 'song') return null;
  const parts: string[] = [];
  parts.push(`“${p.title}”`);
  if (p.ccli.author) parts.push(p.ccli.author);
  if (p.ccli.copyright) parts.push(p.ccli.copyright);
  if (p.ccli.songNumber) parts.push(`CCLI Song #${p.ccli.songNumber}`);
  if (license) parts.push(`CCLI License #${license}`);
  return parts.length > 1 ? parts.join('  ·  ') : null;
}

// ---- document operations (call inside store.edit with a draft) ---------------

function blankLike(ref: Slide | null, theme: Theme | null): Slide {
  if (!ref) return makeSlide('', theme);
  const slide: Slide = clone(ref);
  slide.id = uid();
  slide.notes = '';
  slide.enabled = true;
  slide.elements = slide.elements.filter((e) => e.type === 'text' && !e.name).slice(0, 1);
  for (const el of slide.elements) {
    el.id = uid();
    el.text = '';
  }
  if (!slide.elements.length) slide.elements = makeSlide('', theme).elements;
  return slide;
}

/** Inserts an empty slide after `afterSlideId` (or at the end) and returns its id. */
export function addSlide(p: Presentation, afterSlideId: ID | null, theme: Theme | null): ID {
  const found = afterSlideId ? findSlide(p, afterSlideId) : null;
  if (found) {
    const slide = blankLike(found.slide, theme);
    found.group.slides.splice(found.index + 1, 0, slide);
    p.updatedAt = Date.now();
    return slide.id;
  }
  let group = p.groups[p.groups.length - 1];
  if (!group) {
    group = { id: uid(), name: 'Slides', color: colorForGroup('Slides'), slides: [] };
    p.groups.push(group);
  }
  const slide = blankLike(group.slides[group.slides.length - 1] ?? null, theme);
  group.slides.push(slide);
  p.updatedAt = Date.now();
  return slide.id;
}

export function removeSlide(p: Presentation, slideId: ID): void {
  const found = findSlide(p, slideId);
  if (!found) return;
  found.group.slides.splice(found.index, 1);
  if (!found.group.slides.length) removeGroup(p, found.group.id);
  p.updatedAt = Date.now();
}

export function removeGroup(p: Presentation, groupId: ID): void {
  p.groups = p.groups.filter((g) => g.id !== groupId);
  for (const a of p.arrangements) a.groupIds = a.groupIds.filter((id) => id !== groupId);
}

/**
 * Starts a group named `name` at the given slide: renames the group when the
 * slide is already first in its group, otherwise splits the group there.
 */
export function startGroupAt(p: Presentation, slideId: ID, name: string): void {
  const found = findSlide(p, slideId);
  if (!found) return;
  const { group, index } = found;
  if (index === 0) {
    group.name = name;
    group.color = colorForGroup(name);
    group.hotkey = undefined;
  } else {
    const created: Group = { id: uid(), name, color: colorForGroup(name), slides: group.slides.splice(index) };
    p.groups.splice(p.groups.indexOf(group) + 1, 0, created);
    for (const a of p.arrangements) {
      a.groupIds = a.groupIds.flatMap((id) => (id === group.id ? [id, created.id] : [id]));
    }
  }
  assignHotkeys(p.groups);
  p.updatedAt = Date.now();
}

/** Moves a slide one step earlier/later in document order, crossing group borders. */
export function nudgeSlide(p: Presentation, slideId: ID, dir: -1 | 1): void {
  const found = findSlide(p, slideId);
  if (!found) return;
  const { group, index } = found;
  const target = index + dir;
  if (target >= 0 && target < group.slides.length) {
    const [s] = group.slides.splice(index, 1);
    group.slides.splice(target, 0, s);
  } else {
    const gi = p.groups.indexOf(group) + dir;
    const other = p.groups[gi];
    if (!other) return;
    const [s] = group.slides.splice(index, 1);
    if (dir < 0) other.slides.push(s);
    else other.slides.unshift(s);
    if (!group.slides.length) removeGroup(p, group.id);
  }
  p.updatedAt = Date.now();
}
