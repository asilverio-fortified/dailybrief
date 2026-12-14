import type { Action, ActionLayer, ActionType, Doc, Macro, TimerOp } from '../types';
import { messageFields } from './timers';
import { PALETTE, uid } from './util';

/** Drag type for a media or audio item dragged from the bin onto a slide. */
export const MEDIA_DRAG = 'application/x-stagelight-media';

export interface ActionKind {
  type: ActionType;
  label: string;
  /** Why it cannot be added right now (nothing to point it at), or null. */
  missing: (doc: Doc) => string | null;
}

const none = () => null;

export const ACTION_KINDS: ActionKind[] = [
  { type: 'media', label: 'Media', missing: (d) => (d.media.some((m) => m.kind !== 'audio') ? null : 'Import media first') },
  { type: 'scene', label: 'Scene', missing: (d) => (d.scenes.length ? null : 'Make a scene first') },
  { type: 'audio', label: 'Audio', missing: (d) => (d.media.some((m) => m.kind === 'audio') ? null : 'Import audio first') },
  { type: 'audioPlaylist', label: 'Audio playlist', missing: (d) => (d.audioPlaylists.length ? null : 'Make an audio playlist first') },
  { type: 'video', label: 'Video input', missing: (d) => (d.videoInputs.length ? null : 'Add a camera first') },
  { type: 'clear', label: 'Clear', missing: none },
  { type: 'timer', label: 'Timer', missing: (d) => (d.timers.length ? null : 'Add a timer first') },
  { type: 'prop', label: 'Prop', missing: (d) => (d.props.length ? null : 'Add a prop first') },
  { type: 'message', label: 'Message', missing: (d) => (d.messages.length ? null : 'Add a message first') },
  { type: 'look', label: 'Look', missing: none },
  { type: 'stageLayout', label: 'Stage layout', missing: none },
  { type: 'stageMessage', label: 'Stage message', missing: none },
  { type: 'macro', label: 'Macro', missing: (d) => (d.macros.length ? null : 'No macros yet') },
];

export const LAYER_LABELS: Record<ActionLayer, string> = {
  all: 'Everything',
  slide: 'Slide',
  media: 'Media',
  video: 'Video input',
  announcements: 'Announcements',
  props: 'Props',
  messages: 'Message',
  audio: 'Audio',
};
export const ACTION_LAYERS = Object.keys(LAYER_LABELS) as ActionLayer[];

export const TIMER_OPS: { id: TimerOp; label: string }[] = [
  { id: 'restart', label: 'Restart' },
  { id: 'start', label: 'Start' },
  { id: 'pause', label: 'Pause' },
  { id: 'reset', label: 'Reset' },
];

/** A new action of a kind, pointed at the first thing it can point at. */
export function newAction(type: ActionType, doc: Doc, exclude: { macroId?: string } = {}): Action | null {
  const id = uid();
  switch (type) {
    case 'media': {
      const m = doc.media.find((x) => x.kind !== 'audio');
      return m ? { id, type, mediaId: m.id } : null;
    }
    case 'scene':
      return doc.scenes[0] ? { id, type, sceneId: doc.scenes[0].id } : null;
    case 'audio': {
      const m = doc.media.find((x) => x.kind === 'audio');
      return m ? { id, type, mediaId: m.id } : null;
    }
    case 'audioPlaylist':
      return doc.audioPlaylists[0] ? { id, type, playlistId: doc.audioPlaylists[0].id } : null;
    case 'video':
      return doc.videoInputs[0] ? { id, type, inputId: doc.videoInputs[0].id } : null;
    case 'clear':
      return { id, type, layer: 'media' };
    case 'timer':
      return doc.timers[0] ? { id, type, timerId: doc.timers[0].id, op: 'restart' } : null;
    case 'prop':
      return doc.props[0] ? { id, type, propId: doc.props[0].id, op: 'show' } : null;
    case 'message':
      return doc.messages[0] ? { id, type, messageId: doc.messages[0].id, op: 'show' } : null;
    case 'look':
      return doc.looks[0] ? { id, type, lookId: doc.settings.lookId } : null;
    case 'stageLayout':
      return doc.stageLayouts[0] ? { id, type, layoutId: doc.stageLayouts[0].id, screenId: null } : null;
    case 'stageMessage':
      return { id, type, text: '' };
    case 'macro': {
      const m = doc.macros.find((x) => x.id !== exclude.macroId);
      return m ? { id, type, macroId: m.id } : null;
    }
  }
}

const named = <T extends { id: string; name: string }>(list: T[], id: string) => list.find((x) => x.id === id)?.name ?? null;

/** What an action will do, in a few words — or null when what it points at is gone. */
export function describeAction(a: Action, doc: Doc): string | null {
  switch (a.type) {
    case 'media': {
      const m = doc.media.find((x) => x.id === a.mediaId && x.kind !== 'audio');
      if (!m) return null;
      const what = `${m.kind === 'video' && m.role === 'foreground' ? 'Video' : 'Background'}: ${m.name}`;
      if (!a.screenId) return what;
      const screen = doc.screens.find((x) => x.id === a.screenId && x.kind === 'audience');
      return screen ? `${what} on ${screen.name}` : null;
    }
    case 'scene': {
      const name = named(doc.scenes, a.sceneId);
      return name && `Scene: ${name}`;
    }
    case 'audio': {
      const name = named(doc.media.filter((m) => m.kind === 'audio'), a.mediaId);
      return name && `Audio: ${name}`;
    }
    case 'audioPlaylist': {
      const name = named(doc.audioPlaylists, a.playlistId);
      return name && `Audio playlist: ${name}`;
    }
    case 'video': {
      const name = named(doc.videoInputs, a.inputId);
      return name && `Camera: ${name}`;
    }
    case 'clear':
      return `Clear ${LAYER_LABELS[a.layer]?.toLowerCase() ?? 'layer'}`;
    case 'timer': {
      const name = named(doc.timers, a.timerId);
      return name && `${TIMER_OPS.find((o) => o.id === a.op)?.label ?? 'Start'} timer: ${name}`;
    }
    case 'prop': {
      const name = named(doc.props, a.propId);
      return name && `${a.op === 'hide' ? 'Hide' : 'Show'} prop: ${name}`;
    }
    case 'message': {
      const name = named(doc.messages, a.messageId);
      return name && `${a.op === 'hide' ? 'Hide' : 'Show'} message: ${name}`;
    }
    case 'look': {
      const name = named(doc.looks, a.lookId);
      return name && `Look: ${name}`;
    }
    case 'stageLayout': {
      const name = named(doc.stageLayouts, a.layoutId);
      const screen = a.screenId ? named(doc.screens, a.screenId) : null;
      if (!name || (a.screenId && !screen)) return null;
      return `Stage layout: ${name}${screen ? ` on ${screen}` : ''}`;
    }
    case 'stageMessage':
      return a.text.trim() ? `Stage message: ${a.text.trim()}` : 'Clear the stage message';
    case 'macro': {
      const name = named(doc.macros, a.macroId);
      return name && `Macro: ${name}`;
    }
  }
}

/** The fields a "show message" action can fill in. */
export function actionMessageFields(a: Action, doc: Doc): string[] {
  if (a.type !== 'message' || a.op !== 'show') return [];
  const def = doc.messages.find((m) => m.id === a.messageId);
  return def ? messageFields(def.template) : [];
}

export function newMacro(doc: Doc, name?: string): Macro {
  return { id: uid(), name: name ?? `Macro ${doc.macros.length + 1}`, color: PALETTE[doc.macros.length % PALETTE.length], actions: [] };
}

/** Finds something by id, or failing that by name (case and surrounding spaces ignored) — for commands typed by people. */
export function findByIdOrName<T extends { id: string; name: string }>(list: T[], key: unknown): T | undefined {
  if (typeof key !== 'string' || !key.trim() || key.length > 200) return undefined;
  const wanted = key.trim().toLowerCase();
  return list.find((x) => x.id === key) ?? list.find((x) => x.name.trim().toLowerCase() === wanted);
}

/** Would running `macroId` from inside `fromId` go round in a circle? */
export function macroLoops(doc: Doc, fromId: string, macroId: string, seen = new Set<string>()): boolean {
  if (macroId === fromId) return true;
  if (seen.has(macroId)) return false;
  seen.add(macroId);
  const m = doc.macros.find((x) => x.id === macroId);
  return !!m && m.actions.some((a) => a.type === 'macro' && macroLoops(doc, fromId, a.macroId, seen));
}

/** Clones actions for a duplicated slide or macro (fresh ids). */
export function cloneActions(actions: Action[] | undefined): Action[] | undefined {
  return actions?.map((a) => ({ ...a, id: uid() }));
}
