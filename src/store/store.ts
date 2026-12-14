import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import type { Action, AutoAdvance, Doc, ID, LiveMedia, LiveSlide, LiveState, MediaItem, MessageDef, Presentation, TimerRuntime } from '../types';
import { copyrightLine, flatten, layerOf, stepIndex, type SlideLayer } from '../lib/presentation';
import { STOPPED, elapsedMs, fillMessage } from '../lib/timers';
import { uid } from '../lib/util';
import { clipLength, hasEnded, isForeground, isTimed, pause, play, playbackFrom, positionAt, seek } from '../lib/playback';
import { overlapSeconds, playOrder, stepPlaylist } from '../lib/audio';
import { migrateDoc, resolveScreens } from '../lib/looks';
import { mediaAt, resolveScene, targetScreen, type MediaTarget } from '../lib/scenes';
import { seedDoc } from './seed';

const DOC_KEY = 'stagelight:doc';

export type View = 'show' | 'edit' | 'reflow' | 'bible';
export type DockTab = 'media' | 'scenes' | 'video' | 'audio' | 'timers' | 'messages' | 'props' | 'macros';
export type Dialog = null | 'import' | 'importFiles' | 'settings' | 'themes' | 'shortcuts' | 'screens' | 'stage' | 'slideActions' | 'macros' | 'control' | 'trim' | 'transition';

/** What the transition dialog is setting: the show's own, or one presentation's, slide's or media item's. */
export type TransitionFor =
  | { kind: 'slides' }
  | { kind: 'media' }
  | { kind: 'presentation'; presentationId: ID }
  | { kind: 'slide'; presentationId: ID; slideId: ID }
  | { kind: 'item'; mediaId: ID };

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
  /** The media item a dialog (trim) is about. */
  mediaId: ID | null;
  /** The screen media from the bin is sent to; null = every screen. */
  mediaTarget: ID | null;
  transitionFor: TransitionFor;
  search: string;
}

/** Where the live slide came from, so Next can roll into the following playlist item. */
interface LiveContext {
  playlistId: ID | null;
  playlistItemId: ID | null;
}

export type ClearLayer = 'slide' | 'media' | 'video' | 'announcements' | 'props' | 'messages' | 'audio' | 'all';

export type TransportCommand = { type: 'play' } | { type: 'pause' } | { type: 'toggle' } | { type: 'restart' } | { type: 'seek'; time: number };

interface AppState {
  ready: boolean;
  doc: Doc;
  ui: UIState;
  live: LiveState;
  liveContext: LiveContext;
  /** Auto-advance held by the operator, per slide layer. */
  autoPaused: Record<SlideLayer, boolean>;
  past: Doc[];
  future: Doc[];

  /** Mutate the document (undoable). Edits sharing a coalesce key within 600ms merge into one undo step. */
  edit: (fn: (doc: Doc) => void, coalesce?: string) => void;
  undo: () => void;
  redo: () => void;
  setUI: (patch: Partial<UIState>) => void;
  openPresentation: (presentationId: ID, playlistItemId?: ID | null) => void;

  /** Takes a slide live on its presentation's layer (slides or announcements). */
  goLive: (presentationId: ID, index: number) => void;
  /** Next / Previous follow the open presentation: its announcement loop, or else the service. */
  next: () => void;
  prev: () => void;
  /** Moves one layer on by hand; wraps round when its presentation loops. */
  step: (layer: SlideLayer, dir: 1 | -1) => void;
  /** Called when a slide's time is up. `key` guards against a slide that has since changed. */
  autoAdvance: (layer: SlideLayer, key: string) => void;
  setAutoPaused: (layer: SlideLayer, paused: boolean) => void;
  setAdvance: (presentationId: ID, advance: AutoAdvance | null) => void;
  setDestination: (presentationId: ID, destination: 'slides' | 'announcements') => void;
  jumpToGroupHotkey: (key: string) => boolean;
  /** `keepSlide`: a foreground video normally takes the slide off; a slide that fires one stays as the cue. */
  /** `screenId`: send it to that screen alone; the other screens keep what they have. */
  triggerMedia: (mediaId: ID, keepSlide?: boolean, screenId?: ID | null) => void;
  /**
   * Takes one item off the media layer: a screen's own (it then shows what
   * every screen shows again), or the one every screen shares.
   */
  clearMediaAt: (target: MediaTarget) => void;
  /** Takes a scene live: the whole media layer, every screen at once. */
  triggerScene: (sceneId: ID) => void;
  /** Runs actions in order. From a slide, what is already live is left running and the slide itself is never cleared. */
  runActions: (actions: Action[], source?: 'slide' | 'macro', depth?: number) => void;
  runMacro: (macroId: ID) => void;
  triggerAudio: (mediaId: ID) => void;
  /** Starts an audio playlist, from a chosen track or from its beginning. */
  playAudioPlaylist: (playlistId: ID, trackId?: ID) => void;
  /**
   * Moves the playing playlist on (or back). `auto` is the hand-over at the
   * end of a track: it crosses over as the playlist says, and ends the
   * playlist after its last track.
   */
  audioStep: (dir: 1 | -1, auto?: boolean) => void;
  /** Takes a video input (camera) live on the bottom layer. */
  triggerVideo: (inputId: ID) => void;
  /** Transport for a live video ("media" on every screen, or one screen's own) or the audio track. */
  transport: (target: MediaTarget | 'audio', cmd: TransportCommand) => void;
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
    announcement: null,
    media: null,
    screenMedia: {},
    video: null,
    videoInputs: doc.videoInputs,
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
  live.videoInputs = doc.videoInputs;
  // Routing only changes when screens, looks, themes or the active look do.
  if (
    !before || before.screens !== doc.screens || before.looks !== doc.looks ||
    before.themes !== doc.themes || before.masks !== doc.masks || before.stageLayouts !== doc.stageLayouts ||
    before.settings.lookId !== doc.settings.lookId
  ) {
    live.screens = resolveScreens(doc);
  }
  // A live input follows changes to its settings (fit, mirror, device) and goes with its input.
  if (before && before.videoInputs !== doc.videoInputs && live.video) {
    const input = doc.videoInputs.find((v) => v.id === live.video!.input.id);
    if (!input) live.video = null;
    else if (input !== live.video.input) live.video = { ...live.video, input };
  }
  // Settings changed on an item that is playing (volume, loop, scale…) apply at once.
  if (before && before.media !== doc.media) {
    for (const slot of ['media', 'audio'] as const) {
      const cur = live[slot];
      const item = cur && doc.media.find((m) => m.id === cur.item.id);
      // A track playing from a playlist plays once: the playlist decides what follows.
      if (cur && item && item !== cur.item) live[slot] = { ...cur, item: slot === 'audio' && live.audio?.playlist ? { ...item, loop: false } : item };
    }
  }
  if (before && before.media !== doc.media) {
    for (const [screenId, cur] of Object.entries(live.screenMedia)) {
      const item = doc.media.find((m) => m.id === cur.item.id);
      if (item && item !== cur.item) live.screenMedia[screenId] = { ...cur, item };
    }
  }
  // A screen that is removed (or turned into a stage screen) takes its own media with it.
  if (before && before.screens !== doc.screens) {
    for (const screenId of Object.keys(live.screenMedia)) {
      if (!doc.screens.some((sc) => sc.id === screenId && sc.kind === 'audience')) delete live.screenMedia[screenId];
    }
  }
  // A playlist that is renamed keeps its name on the transport; one that is deleted lets its track finish alone.
  if (before && before.audioPlaylists !== doc.audioPlaylists && live.audio?.playlist) {
    const ctx = live.audio.playlist;
    const playlist = doc.audioPlaylists.find((p) => p.id === ctx.id);
    if (!playlist) live.audio = { ...live.audio, playlist: undefined };
    else if (playlist.name !== ctx.name) live.audio = { ...live.audio, playlist: { ...ctx, name: playlist.name } };
  }
}

/** When a slide should move on by itself, or null if it should wait for the operator. */
function armed(p: Presentation, index: number, paused: boolean, now: number): LiveSlide['auto'] {
  const flat = flatten(p);
  // A slide's own timing wins over the presentation's.
  const seconds = flat[index]?.slide.advance ?? p.advance?.seconds;
  if (paused || !seconds || !(seconds > 0)) return null;
  if (stepIndex(flat, index, 1, p.advance?.loop ?? false) < 0) return null;
  const ms = Math.max(1, seconds) * 1000;
  return { at: now + ms, ms };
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
      mediaId: null,
      mediaTarget: null,
      transitionFor: { kind: 'slides' },
      search: '',
    },
    live: emptyLive(initialDoc),
    liveContext: { playlistId: null, playlistItemId: null },
    autoPaused: { slide: false, announcement: false },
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
      const { doc, ui, live, autoPaused } = get();
      const p = doc.presentations[presentationId];
      if (!p) return;
      const layer = layerOf(p);
      // A pause belongs to the loop that was paused, not to whatever comes next.
      const paused = live[layer]?.presentationId === presentationId && autoPaused[layer];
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
        layer === 'slide' && doc.settings.copyright.enabled && index === 0
          ? copyrightLine(p, doc.settings.copyright.licenseNumber)
          : null;
      set((s) => {
        s.autoPaused[layer] = paused;
        s.live[layer] = {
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
          auto: armed(p, index, paused, Date.now()),
          transition: entry.slide.transition ?? p.transition ?? null,
        };
        if (ui.presentationId === presentationId) s.ui.slideId = entry.slide.id;
        // Only re-anchor the playlist context when triggering from the open presentation.
        if (layer === 'slide' && ui.presentationId === presentationId) {
          s.liveContext = { playlistId: ui.playlistId, playlistItemId: ui.playlistItemId };
        }
      });
      if (entry.slide.actions?.length) get().runActions(entry.slide.actions, 'slide');
    },

    next: () => {
      const { doc, live, ui, liveContext, goLive, openPresentation, step } = get();
      const open = ui.presentationId ? doc.presentations[ui.presentationId] : null;
      if (open && layerOf(open) === 'announcement') return step('announcement', 1);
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
      // A looping presentation starts over; leave it by picking something else.
      if (p.advance?.loop) {
        const first = stepIndex(flat, live.slide.index, 1, true);
        if (first >= 0) goLive(p.id, first);
        return;
      }
      // End of presentation → continue with the next presentation in the playlist.
      const playlist = doc.playlists.find((pl) => pl.id === liveContext.playlistId);
      if (!playlist) return;
      const at = playlist.items.findIndex((it) => it.id === liveContext.playlistItemId);
      for (let i = at + 1; i < playlist.items.length; i++) {
        const it = playlist.items[i];
        if (it.type !== 'presentation') continue;
        const np = doc.presentations[it.presentationId];
        // The service rolls on past announcement loops: they play on their own layer.
        if (!np || layerOf(np) !== 'slide') continue;
        const first = flatten(np).findIndex((f) => f.slide.enabled);
        if (first < 0) continue;
        set((s) => void (s.ui.playlistId = playlist.id));
        openPresentation(np.id, it.id);
        goLive(np.id, first);
        return;
      }
    },

    prev: () => {
      const { doc, live, ui, goLive, step } = get();
      const open = ui.presentationId ? doc.presentations[ui.presentationId] : null;
      if (open && layerOf(open) === 'announcement') return step('announcement', -1);
      if (!live.slide) return;
      const p = doc.presentations[live.slide.presentationId];
      if (!p) return;
      const flat = flatten(p);
      for (let i = Math.min(live.slide.index, flat.length) - 1; i >= 0; i--) {
        if (flat[i].slide.enabled) return goLive(p.id, i);
      }
    },

    step: (layer, dir) => {
      const { doc, live, ui, goLive } = get();
      const cur = live[layer];
      if (!cur) {
        // Nothing on this layer yet: start the open presentation if it belongs here.
        const open = ui.presentationId ? doc.presentations[ui.presentationId] : null;
        if (dir < 0 || !open || layerOf(open) !== layer) return;
        const first = flatten(open).findIndex((f) => f.slide.enabled);
        if (first >= 0) goLive(open.id, first);
        return;
      }
      const p = doc.presentations[cur.presentationId];
      if (!p) return;
      const i = stepIndex(flatten(p), cur.index, dir, !!p.advance?.loop);
      if (i >= 0) goLive(p.id, i);
    },

    autoAdvance: (layer, key) => {
      const { doc, live, goLive } = get();
      const cur = live[layer];
      if (!cur || cur.key !== key || !cur.auto) return;
      const p = doc.presentations[cur.presentationId];
      // The presentation's timing, or just this slide's own.
      const i = p ? stepIndex(flatten(p), cur.index, 1, p.advance?.loop ?? false) : -1;
      if (p && i >= 0) goLive(p.id, i);
      else set((s) => void (s.live[layer] && (s.live[layer]!.auto = null)));
    },

    setAutoPaused: (layer, paused) => {
      const { doc, live } = get();
      const cur = live[layer];
      const p = cur ? doc.presentations[cur.presentationId] : undefined;
      set((s) => {
        s.autoPaused[layer] = paused;
        const l = s.live[layer];
        // Resuming gives the slide its full time again.
        if (l) l.auto = p ? armed(p, l.index, paused, Date.now()) : null;
      });
    },

    setAdvance: (presentationId, advance) => {
      get().edit((d) => void (d.presentations[presentationId].advance = advance), `advance-${presentationId}`);
      const { doc, autoPaused } = get();
      const p = doc.presentations[presentationId];
      set((s) => {
        for (const layer of ['slide', 'announcement'] as const) {
          const l = s.live[layer];
          if (l?.presentationId === presentationId) l.auto = armed(p, l.index, autoPaused[layer], Date.now());
        }
      });
    },

    setDestination: (presentationId, destination) => {
      get().edit((d) => void (d.presentations[presentationId].destination = destination));
      const layer = layerOf(get().doc.presentations[presentationId]);
      // Its slide is on the layer it just left: take it off rather than leave it stranded.
      set((s) => {
        for (const other of ['slide', 'announcement'] as const) {
          if (other !== layer && s.live[other]?.presentationId === presentationId) s.live[other] = null;
        }
      });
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

    triggerMedia: (mediaId, keepSlide = false, screenId = null) => {
      const { doc } = get();
      const item = doc.media.find((m) => m.id === mediaId && m.kind !== 'audio');
      if (!item) return;
      if (screenId) {
        if (!doc.screens.some((sc) => sc.id === screenId && sc.kind === 'audience')) return;
        // Only this screen changes; the slide stays for the others.
        set((s) => void (s.live.screenMedia[screenId] = { key: uid(), item, playback: playbackFrom(Date.now()) }));
        return;
      }
      set((s) => {
        s.live.media = { key: uid(), item, playback: playbackFrom(Date.now()) };
        // A foreground video has the room to itself.
        if (isForeground(item) && !keepSlide) s.live.slide = null;
      });
    },

    clearMediaAt: (target) =>
      set((s) => {
        const screenId = targetScreen(target);
        if (screenId) delete s.live.screenMedia[screenId];
        else s.live.media = null;
      }),

    triggerScene: (sceneId) => {
      const { doc, live } = get();
      const scene = doc.scenes.find((sc) => sc.id === sceneId);
      if (!scene) return;
      const r = resolveScene(scene, doc);
      // One starting moment for every clip, so videos made to run side by side stay in step.
      const now = Date.now();
      // What a screen is already showing carries on rather than starting again.
      const start = (item: MediaItem, cur: LiveMedia | null | undefined): LiveMedia =>
        cur?.item.id === item.id ? cur : { key: uid(), item, playback: playbackFrom(now) };
      set((s) => {
        s.live.media = r.all ? start(r.all, live.media) : null;
        const own: Record<ID, LiveMedia> = {};
        for (const { screen, item } of r.screens) own[screen.id] = start(item, live.screenMedia[screen.id]);
        s.live.screenMedia = own;
      });
    },

    runActions: (actions, source = 'macro', depth = 0) => {
      const fromSlide = source === 'slide';
      for (const a of actions) {
        const s = get();
        const { doc, live } = s;
        switch (a.type) {
          case 'media': {
            const target = a.screenId ? live.screenMedia[a.screenId] : live.media;
            // Slides that share a background do not restart it on every click.
            if (!(fromSlide && target?.item.id === a.mediaId)) s.triggerMedia(a.mediaId, fromSlide, a.screenId ?? null);
            break;
          }
          case 'scene':
            s.triggerScene(a.sceneId);
            break;
          case 'audio':
            if (!(fromSlide && live.audio?.item.id === a.mediaId)) s.triggerAudio(a.mediaId);
            break;
          case 'audioPlaylist':
            if (!(fromSlide && live.audio?.playlist?.id === a.playlistId)) s.playAudioPlaylist(a.playlistId);
            break;
          case 'video':
            if (!(fromSlide && live.video?.input.id === a.inputId)) s.triggerVideo(a.inputId);
            break;
          case 'clear':
            if (!fromSlide) s.clear(a.layer);
            else if (a.layer === 'all') for (const l of ['media', 'video', 'announcements', 'props', 'messages', 'audio'] as const) get().clear(l);
            else if (a.layer !== 'slide') s.clear(a.layer);
            break;
          case 'timer':
            if (!doc.timers.some((t) => t.id === a.timerId)) break;
            if (a.op === 'pause') s.timerPause(a.timerId);
            else if (a.op === 'reset') s.timerReset(a.timerId);
            else {
              if (a.op === 'restart') s.timerReset(a.timerId);
              get().timerStart(a.timerId);
            }
            break;
          case 'prop': {
            const on = live.props.some((p) => p.id === a.propId);
            if (on !== (a.op === 'show')) s.toggleProp(a.propId);
            break;
          }
          case 'message': {
            const def = doc.messages.find((m) => m.id === a.messageId);
            if (a.op === 'show' && def) s.showMessage(def, a.values ?? {});
            else if (a.op === 'hide' && live.message?.messageId === a.messageId) s.clear('messages');
            break;
          }
          case 'look':
            if (doc.settings.lookId !== a.lookId && doc.looks.some((l) => l.id === a.lookId)) {
              s.edit((d) => void (d.settings.lookId = a.lookId));
            }
            break;
          case 'stageLayout': {
            if (!doc.stageLayouts.some((l) => l.id === a.layoutId)) break;
            const first = doc.stageLayouts[0].id;
            const targets = doc.screens.filter((sc) => sc.kind === 'stage' && (!a.screenId || sc.id === a.screenId) && (sc.stageLayoutId ?? first) !== a.layoutId);
            if (targets.length) {
              s.edit((d) => {
                for (const sc of d.screens) if (targets.some((t) => t.id === sc.id)) sc.stageLayoutId = a.layoutId;
              });
            }
            break;
          }
          case 'stageMessage':
            s.setStageMessage(a.text.slice(0, 200));
            break;
          case 'macro': {
            // A macro may run others, but not without end.
            const macro = depth < 4 ? doc.macros.find((m) => m.id === a.macroId) : undefined;
            if (macro) s.runActions(macro.actions, source, depth + 1);
            break;
          }
        }
      }
    },

    runMacro: (macroId) => {
      const macro = get().doc.macros.find((m) => m.id === macroId);
      if (macro) get().runActions(macro.actions);
    },

    triggerVideo: (inputId) => {
      const input = get().doc.videoInputs.find((v) => v.id === inputId);
      if (!input) return;
      set((s) => void (s.live.video = { key: uid(), input }));
    },

    triggerAudio: (mediaId) => {
      const { doc, live } = get();
      const item = doc.media.find((m) => m.id === mediaId && m.kind === 'audio');
      if (!item) return;
      // Over something that is sounding, a new track fades in as the old one fades out.
      const fadeIn = live.audio?.playback.playing ? doc.settings.audio.fade : 0;
      set((s) => void (s.live.audio = { key: uid(), item, playback: playbackFrom(Date.now()), fadeIn }));
    },

    playAudioPlaylist: (playlistId, trackId) => {
      const { doc, live } = get();
      const playlist = doc.audioPlaylists.find((p) => p.id === playlistId);
      if (!playlist) return;
      const order = playOrder(playlist, doc.media, { first: trackId });
      const index = Math.max(0, trackId ? order.indexOf(trackId) : 0);
      const item = doc.media.find((m) => m.id === order[index]);
      if (!item) return;
      const fadeIn = live.audio?.playback.playing ? doc.settings.audio.fade : 0;
      set((s) => {
        s.live.audio = {
          key: uid(),
          item: { ...item, loop: false },
          playback: playbackFrom(Date.now()),
          fadeIn,
          playlist: { id: playlist.id, name: playlist.name, order, index },
        };
      });
    },

    audioStep: (dir, auto = false) => {
      const { doc, live, clear, transport } = get();
      const cur = live.audio;
      const ctx = cur?.playlist;
      if (!cur || !ctx) return;
      const now = Date.now();
      // Back, a little way into a track, goes to its start first.
      if (dir < 0 && positionAt(cur.playback, clipLength(cur.item), false, now) > 3) return transport('audio', { type: 'restart' });
      const playlist = doc.audioPlaylists.find((p) => p.id === ctx.id);
      const spot = playlist ? stepPlaylist(ctx, cur.item.id, playlist, doc.media, dir) : null;
      const item = spot && doc.media.find((m) => m.id === spot.order[spot.index]);
      if (!playlist || !spot || !item) return clear('audio');
      const sounding = cur.playback.playing && !hasEnded(cur.playback, clipLength(cur.item), false, now);
      const fadeIn = !sounding ? 0 : auto ? overlapSeconds(playlist.crossfade, cur.item, item) : doc.settings.audio.fade;
      set((s) => {
        s.live.audio = {
          key: uid(),
          item: { ...item, loop: false },
          // Paused stays paused: the next track is lined up, not started.
          playback: cur.playback.playing ? playbackFrom(now) : { playing: false, at: now, offset: 0 },
          fadeIn,
          playlist: { ...ctx, order: spot.order, index: spot.index },
        };
      });
    },

    transport: (target, cmd) =>
      set((s) => {
        const cur = target === 'audio' ? s.live.audio : mediaAt(s.live, target);
        if (!cur || !isTimed(cur.item)) return;
        const now = Date.now();
        // Positions count within the clip (the trimmed part of the file).
        const duration = clipLength(cur.item);
        const { loop } = cur.item;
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
        for (const cur of Object.values(s.live.screenMedia)) if (cur.item.id === mediaId) cur.item.duration = info.duration;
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
        if (layer === 'announcements' || layer === 'all') s.live.announcement = null;
        if (layer === 'media' || layer === 'all') {
          s.live.media = null;
          s.live.screenMedia = {};
        }
        if (layer === 'video' || layer === 'all') s.live.video = null;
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
