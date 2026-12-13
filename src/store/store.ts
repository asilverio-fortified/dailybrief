import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import type { Doc, ID, LiveState, MessageDef, Presentation, TimerRuntime } from '../types';
import { copyrightLine, flatten } from '../lib/presentation';
import { STOPPED, elapsedMs, fillMessage } from '../lib/timers';
import { uid } from '../lib/util';
import { hasEnded, isForeground, isTimed, pause, play, playbackFrom, seek } from '../lib/playback';
import { migrateDoc, resolveScreens } from '../lib/looks';
import { seedDoc } from './seed';

const DOC_KEY = 'stagelight:doc';

export type View = 'show' | 'edit' | 'reflow' | 'bible';
export type DockTab = 'media' | 'audio' | 'timers' | 'messages' | 'props';
export type Dialog = null | 'import' | 'importFiles' | 'settings' | 'themes' | 'shortcuts' | 'screens';

/** What the slide editor is editing: a presentation slide or a prop. */
export type EditTarget = { kind: 'slide' } | { kind: 'prop'; propId: ID };

export interface UIState {
  view: View;
  /** null → Library; otherwise the selected playlist */
  playlistId: ID | null;
  playlistItemId: ID | null;
  presentationId: ID | null;
  slideId: ID | null;
  elementId: ID | null;
  editTarget: EditTarget;
  dockTab: DockTab;
  dockOpen: boolean;
  dialog: Dialog;
  search: string;
}

/** Where the live slide came from, so Next can roll into the following playlist item. */
interface LiveContext {
  playlistId: ID | null;
  playlistItemId: ID | null;
}

export type ClearLayer = 'slide' | 'media' | 'props' | 'messages' | 'audio' | 'all';

export type TransportCommand = { type: 'play' } | { type: 'pause' } | { type: 'toggle' } | { type: 'restart' } | { type: 'seek'; time: number };

interface AppState {
  ready: boolean;
  doc: Doc;
  ui: UIState;
  live: LiveState;
  liveContext: LiveContext;
  past: Doc[];
  future: Doc[];

  /** Mutate the document (undoable). Edits sharing a coalesce key within 600ms merge into one undo step. */
  edit: (fn: (doc: Doc) => void, coalesce?: string) => void;
  undo: () => void;
  redo: () => void;
  setUI: (patch: Partial<UIState>) => void;
  openPresentation: (presentationId: ID, playlistItemId?: ID | null) => void;

  goLive: (presentationId: ID, index: number) => void;
  next: () => void;
  prev: () => void;
  jumpToGroupHotkey: (key: string) => boolean;
  triggerMedia: (mediaId: ID) => void;
  triggerAudio: (mediaId: ID) => void;
  /** Transport for the live video ("media") or audio track. */
  transport: (target: 'media' | 'audio', cmd: TransportCommand) => void;
  /** Records facts read from a media file (not an undoable edit). */
  setMediaInfo: (mediaId: ID, info: { duration: number }) => void;
  toggleProp: (propId: ID) => void;
  showMessage: (def: MessageDef, values: Record<string, string>) => void;
  setStageMessage: (text: string) => void;
  clear: (layer: ClearLayer) => void;
  timerStart: (id: ID) => void;
  timerPause: (id: ID) => void;
  timerReset: (id: ID) => void;
  replaceDoc: (doc: Doc) => void;
}

function emptyLive(doc: Doc): LiveState {
  return {
    slide: null,
    media: null,
    audio: null,
    props: [],
    message: null,
    stageMessage: '',
    timers: {},
    timerDefs: doc.timers,
    slideTransition: doc.settings.slideTransition,
    mediaTransition: doc.settings.mediaTransition,
    stage: doc.settings.stage,
    screens: resolveScreens(doc),
  };
}

/** Copies the output-facing parts of the document into the live state (no-op where nothing changed). */
function syncLive(live: LiveState, doc: Doc, before: Doc | null): void {
  live.timerDefs = doc.timers;
  live.slideTransition = doc.settings.slideTransition;
  live.mediaTransition = doc.settings.mediaTransition;
  live.stage = doc.settings.stage;
  // Routing only changes when screens, looks, themes or the active look do.
  if (
    !before || before.screens !== doc.screens || before.looks !== doc.looks ||
    before.themes !== doc.themes || before.settings.lookId !== doc.settings.lookId
  ) {
    live.screens = resolveScreens(doc);
  }
  // Settings changed on an item that is playing (volume, loop, scale…) apply at once.
  if (before && before.media !== doc.media) {
    for (const slot of ['media', 'audio'] as const) {
      const cur = live[slot];
      const item = cur && doc.media.find((m) => m.id === cur.item.id);
      if (cur && item && item !== cur.item) live[slot] = { ...cur, item };
    }
  }
}

let lastEdit = { key: '', at: 0 };
const initialDoc = seedDoc();

export const useApp = create<AppState>()(
  immer((set, get) => ({
    ready: false,
    doc: initialDoc,
    ui: {
      view: 'show',
      playlistId: null,
      playlistItemId: null,
      presentationId: null,
      slideId: null,
      elementId: null,
      editTarget: { kind: 'slide' },
      dockTab: 'media',
      dockOpen: true,
      dialog: null,
      search: '',
    },
    live: emptyLive(initialDoc),
    liveContext: { playlistId: null, playlistItemId: null },
    past: [],
    future: [],

    edit: (fn, coalesce) => {
      const before = get().doc;
      const now = Date.now();
      // Keys starting with "g:" identify one pointer gesture and always merge.
      const merge = !!coalesce && coalesce === lastEdit.key && (coalesce.startsWith('g:') || now - lastEdit.at < 600);
      lastEdit = { key: coalesce ?? '', at: now };
      set((s) => {
        fn(s.doc);
        if (!merge) {
          // `before` is an immutable snapshot (structural sharing keeps this cheap).
          s.past.push(before as never);
          if (s.past.length > 100) s.past.shift();
        }
        s.future = [];
      });
      const after = get().doc;
      set((s) => syncLive(s.live, after, before));
    },

    undo: () => {
      const { past, doc } = get();
      if (!past.length) return;
      lastEdit = { key: '', at: 0 };
      set((s) => {
        s.future.push(doc as never);
        s.doc = s.past.pop()!;
      });
      const after = get().doc;
      set((s) => syncLive(s.live, after, doc));
    },

    redo: () => {
      const { future, doc } = get();
      if (!future.length) return;
      lastEdit = { key: '', at: 0 };
      set((s) => {
        s.past.push(doc as never);
        s.doc = s.future.pop()!;
      });
      const after = get().doc;
      set((s) => syncLive(s.live, after, doc));
    },

    setUI: (patch) => set((s) => void Object.assign(s.ui, patch)),

    openPresentation: (presentationId, playlistItemId = null) =>
      set((s) => {
        s.ui.presentationId = presentationId;
        s.ui.playlistItemId = playlistItemId;
        s.ui.slideId = null;
        s.ui.elementId = null;
        s.ui.editTarget = { kind: 'slide' };
        if (s.ui.view === 'bible') s.ui.view = 'show';
      }),

    goLive: (presentationId, index) => {
      const { doc, ui } = get();
      const p = doc.presentations[presentationId];
      if (!p) return;
      const flat = flatten(p);
      const entry = flat[index];
      if (!entry) return;
      let nextEntry = null;
      for (let i = index + 1; i < flat.length; i++) {
        if (flat[i].slide.enabled) {
          nextEntry = flat[i];
          break;
        }
      }
      const copyright =
        doc.settings.copyright.enabled && index === 0
          ? copyrightLine(p, doc.settings.copyright.licenseNumber)
          : null;
      set((s) => {
        s.live.slide = {
          key: uid(),
          presentationId,
          presentationTitle: p.title,
          slideId: entry.slide.id,
          index,
          total: flat.length,
          groupName: entry.group.name,
          groupColor: entry.group.color,
          slide: entry.slide,
          next: nextEntry
            ? { slide: nextEntry.slide, groupName: nextEntry.group.name, groupColor: nextEntry.group.color }
            : null,
          copyright,
        };
        s.ui.slideId = entry.slide.id;
        // Only re-anchor the playlist context when triggering from the open presentation.
        if (ui.presentationId === presentationId) {
          s.liveContext = { playlistId: ui.playlistId, playlistItemId: ui.playlistItemId };
        }
      });
    },

    next: () => {
      const { doc, live, ui, liveContext, goLive, openPresentation } = get();
      // Nothing live yet: start the open presentation.
      if (!live.slide) {
        const p = ui.presentationId ? doc.presentations[ui.presentationId] : null;
        if (!p) return;
        const first = flatten(p).findIndex((f) => f.slide.enabled);
        if (first >= 0) goLive(p.id, first);
        return;
      }
      const p = doc.presentations[live.slide.presentationId];
      if (!p) return;
      const flat = flatten(p);
      for (let i = live.slide.index + 1; i < flat.length; i++) {
        if (flat[i].slide.enabled) return goLive(p.id, i);
      }
      // End of presentation → continue with the next presentation in the playlist.
      const playlist = doc.playlists.find((pl) => pl.id === liveContext.playlistId);
      if (!playlist) return;
      const at = playlist.items.findIndex((it) => it.id === liveContext.playlistItemId);
      for (let i = at + 1; i < playlist.items.length; i++) {
        const it = playlist.items[i];
        if (it.type !== 'presentation') continue;
        const np = doc.presentations[it.presentationId];
        if (!np) continue;
        const first = flatten(np).findIndex((f) => f.slide.enabled);
        if (first < 0) continue;
        set((s) => void (s.ui.playlistId = playlist.id));
        openPresentation(np.id, it.id);
        goLive(np.id, first);
        return;
      }
    },

    prev: () => {
      const { doc, live, goLive } = get();
      if (!live.slide) return;
      const p = doc.presentations[live.slide.presentationId];
      if (!p) return;
      const flat = flatten(p);
      for (let i = Math.min(live.slide.index, flat.length) - 1; i >= 0; i--) {
        if (flat[i].slide.enabled) return goLive(p.id, i);
      }
    },

    jumpToGroupHotkey: (key) => {
      const { doc, live, ui, goLive } = get();
      const pid = live.slide?.presentationId ?? ui.presentationId;
      const p: Presentation | undefined = pid ? doc.presentations[pid] : undefined;
      if (!p) return false;
      const flat = flatten(p);
      const matches = flat.filter((f) => f.firstOfGroup && f.group.hotkey === key && f.slide.enabled);
      if (!matches.length) return false;
      // Prefer the next occurrence after the live slide (arrangements repeat groups).
      const after = live.slide && live.slide.presentationId === p.id
        ? matches.find((m) => m.index > live.slide!.index)
        : undefined;
      goLive(p.id, (after ?? matches[0]).index);
      return true;
    },

    triggerMedia: (mediaId) => {
      const item = get().doc.media.find((m) => m.id === mediaId);
      if (!item) return;
      set((s) => {
        s.live.media = { key: uid(), item, playback: playbackFrom(Date.now()) };
        // A foreground video has the room to itself.
        if (isForeground(item)) s.live.slide = null;
      });
    },

    triggerAudio: (mediaId) => {
      const item = get().doc.media.find((m) => m.id === mediaId && m.kind === 'audio');
      if (!item) return;
      set((s) => void (s.live.audio = { key: uid(), item, playback: playbackFrom(Date.now()) }));
    },

    transport: (target, cmd) =>
      set((s) => {
        const cur = s.live[target];
        if (!cur || !isTimed(cur.item)) return;
        const now = Date.now();
        const { duration, loop } = cur.item;
        const pb = cur.playback;
        if (cmd.type === 'seek') cur.playback = seek(pb, cmd.time, duration, now);
        else if (cmd.type === 'restart') cur.playback = playbackFrom(now);
        else if (cmd.type === 'pause' || (cmd.type === 'toggle' && pb.playing && !hasEnded(pb, duration, loop, now))) {
          cur.playback = pause(pb, duration, loop, now);
        } else cur.playback = play(pause(pb, duration, loop, now), duration, loop, now);
      }),

    setMediaInfo: (mediaId, info) =>
      set((s) => {
        const item = s.doc.media.find((m) => m.id === mediaId);
        if (!item || !Number.isFinite(info.duration) || info.duration <= 0 || item.duration === info.duration) return;
        item.duration = info.duration;
        for (const slot of ['media', 'audio'] as const) {
          const cur = s.live[slot];
          if (cur?.item.id === mediaId) cur.item.duration = info.duration;
        }
      }),

    toggleProp: (propId) => {
      const prop = get().doc.props.find((p) => p.id === propId);
      if (!prop) return;
      set((s) => {
        const i = s.live.props.findIndex((p) => p.id === propId);
        if (i >= 0) s.live.props.splice(i, 1);
        else s.live.props.push(prop);
      });
    },

    showMessage: (def, values) => {
      const text = fillMessage(def.template, values);
      set((s) => void (s.live.message = { key: uid(), messageId: def.id, text, def }));
    },

    setStageMessage: (text) => set((s) => void (s.live.stageMessage = text)),

    clear: (layer) =>
      set((s) => {
        if (layer === 'slide' || layer === 'all') s.live.slide = null;
        if (layer === 'media' || layer === 'all') s.live.media = null;
        if (layer === 'audio' || layer === 'all') s.live.audio = null;
        if (layer === 'props' || layer === 'all') s.live.props = [];
        if (layer === 'messages' || layer === 'all') s.live.message = null;
      }),

    timerStart: (id) =>
      set((s) => {
        const rt: TimerRuntime = s.live.timers[id] ?? { ...STOPPED };
        if (rt.status === 'running') return;
        s.live.timers[id] = { status: 'running', startedAt: Date.now(), accumulated: rt.accumulated };
      }),

    timerPause: (id) =>
      set((s) => {
        const rt = s.live.timers[id];
        if (!rt || rt.status !== 'running') return;
        s.live.timers[id] = { status: 'paused', startedAt: 0, accumulated: elapsedMs(rt, Date.now()) };
      }),

    timerReset: (id) => set((s) => void delete s.live.timers[id]),

    replaceDoc: (doc) =>
      set((s) => {
        s.past.push(get().doc as never);
        s.future = [];
        s.doc = doc;
        s.live = emptyLive(doc);
        s.ui.presentationId = null;
        s.ui.playlistId = doc.playlists[0]?.id ?? null;
        s.ui.playlistItemId = null;
        s.ui.slideId = null;
      }),
  })),
);

/** Loads the saved document (or keeps the seed) and starts autosaving. */
export async function initStore(): Promise<void> {
  let saved: unknown;
  try {
    saved = await idbGet<unknown>(DOC_KEY);
  } catch {
    saved = undefined;
  }
  useApp.setState((s) => {
    const doc = migrateDoc(saved) ?? s.doc;
    const playlist = doc.playlists[0] ?? null;
    const firstItem = playlist?.items.find((i) => i.type === 'presentation');
    const presentationId =
      firstItem && firstItem.type === 'presentation'
        ? firstItem.presentationId
        : (Object.keys(doc.presentations)[0] ?? null);
    return {
      ready: true,
      doc,
      live: emptyLive(doc),
      ui: {
        ...s.ui,
        playlistId: playlist?.id ?? null,
        playlistItemId: firstItem?.id ?? null,
        presentationId,
      },
    };
  });

  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSaved = useApp.getState().doc;
  const flush = () => {
    timer = null;
    const doc = useApp.getState().doc;
    if (doc === lastSaved) return;
    lastSaved = doc;
    idbSet(DOC_KEY, doc).catch((err) => console.error('Autosave failed', err));
  };
  useApp.subscribe((state) => {
    if (state.doc !== lastSaved && !timer) timer = setTimeout(flush, 400);
  });
  window.addEventListener('pagehide', flush);
  if (!saved) idbSet(DOC_KEY, useApp.getState().doc).catch(() => {});
}

export function resetToDemo(): void {
  useApp.getState().replaceDoc(seedDoc());
}
