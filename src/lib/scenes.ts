// Media per screen. One media item can be live on every screen, and any
// screen can be sent something different; a scene names such a combination so
// it can be taken live as one.

import type { Doc, ID, LiveMedia, LiveState, MediaItem, Scene, Screen } from '../types';
import { PALETTE, uid } from './util';

/** Where a live media item is playing: on every screen, or on one. */
export type MediaTarget = 'media' | `screen:${string}`;

export const screenTarget = (screenId: ID): MediaTarget => `screen:${screenId}`;

/** The screen a target names, or null for "every screen". */
export function targetScreen(target: string): ID | null {
  return target.startsWith('screen:') ? target.slice(7) : null;
}

/** What a screen's media layer shows: its own media, or else what every screen shows. */
export function mediaOn(live: Pick<LiveState, 'media' | 'screenMedia'>, screenId?: ID | null): LiveMedia | null {
  return (screenId ? live.screenMedia?.[screenId] : undefined) ?? live.media;
}

export interface MediaSlot {
  target: MediaTarget;
  /** null = every screen */
  screenId: ID | null;
  media: LiveMedia;
}

/** Everything on the media layer: the shared item first, then each screen's own. */
export function mediaSlots(live: Pick<LiveState, 'media' | 'screenMedia'>): MediaSlot[] {
  const out: MediaSlot[] = [];
  if (live.media) out.push({ target: 'media', screenId: null, media: live.media });
  for (const [screenId, media] of Object.entries(live.screenMedia ?? {})) out.push({ target: screenTarget(screenId), screenId, media });
  return out;
}

/** The live media a transport target names. */
export function mediaAt(live: Pick<LiveState, 'media' | 'screenMedia'>, target: string): LiveMedia | null {
  const screenId = targetScreen(target);
  return screenId ? (live.screenMedia?.[screenId] ?? null) : live.media;
}

/** Where a media item is live: 'all' and/or the ids of screens it was sent to. */
export function liveTargets(live: Pick<LiveState, 'media' | 'screenMedia'>, mediaId: ID): (ID | 'all')[] {
  const out: (ID | 'all')[] = [];
  if (live.media?.item.id === mediaId) out.push('all');
  for (const [screenId, m] of Object.entries(live.screenMedia ?? {})) if (m.item.id === mediaId) out.push(screenId);
  return out;
}

export const audienceScreens = (screens: Screen[]): Screen[] => screens.filter((s) => s.kind === 'audience');

export function newScene(doc: Pick<Doc, 'scenes'>, name?: string): Scene {
  return { id: uid(), name: name ?? `Scene ${doc.scenes.length + 1}`, color: PALETTE[doc.scenes.length % PALETTE.length], all: null, screens: {} };
}

/** A scene of what is on the media layer right now. */
export function sceneFromLive(doc: Pick<Doc, 'scenes'>, live: Pick<LiveState, 'media' | 'screenMedia'>, name?: string): Scene {
  const scene = newScene(doc, name);
  scene.all = live.media?.item.id ?? null;
  for (const [screenId, m] of Object.entries(live.screenMedia ?? {})) scene.screens[screenId] = m.item.id;
  return scene;
}

/** A scene with everything that no longer exists taken out: media that was deleted, screens that were removed. */
export function resolveScene(scene: Scene, doc: Pick<Doc, 'media' | 'screens'>): { all: MediaItem | null; screens: { screen: Screen; item: MediaItem }[] } {
  const visual = (id: ID | null | undefined) => doc.media.find((m) => m.id === id && m.kind !== 'audio') ?? null;
  const screens: { screen: Screen; item: MediaItem }[] = [];
  for (const screen of audienceScreens(doc.screens)) {
    const item = visual(scene.screens[screen.id]);
    if (item) screens.push({ screen, item });
  }
  return { all: visual(scene.all), screens };
}

/** Is this scene what the media layer is showing? */
export function sceneIsLive(scene: Scene, doc: Pick<Doc, 'media' | 'screens'>, live: Pick<LiveState, 'media' | 'screenMedia'>): boolean {
  const r = resolveScene(scene, doc);
  if (!r.all && !r.screens.length) return false;
  if ((live.media?.item.id ?? null) !== (r.all?.id ?? null)) return false;
  const own = Object.entries(live.screenMedia ?? {});
  return own.length === r.screens.length && r.screens.every((s) => live.screenMedia[s.screen.id]?.item.id === s.item.id);
}

/** "Main: Ocean · Sides: Aurora" */
export function describeScene(scene: Scene, doc: Pick<Doc, 'media' | 'screens'>): string {
  const r = resolveScene(scene, doc);
  const parts = r.screens.map((s) => `${s.screen.name}: ${s.item.name}`);
  if (r.all) parts.unshift(`${r.screens.length ? 'Other screens' : 'Every screen'}: ${r.all.name}`);
  return parts.join(' · ') || 'Empty';
}
