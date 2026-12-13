// Core document model. All geometry is expressed in output pixels on a
// 1920×1080 canvas; every renderer scales that canvas to fit its viewport.

export type ID = string;

export const STAGE_W = 1920;
export const STAGE_H = 1080;

export interface TextShadow {
  enabled: boolean;
  color: string;
  blur: number;
  x: number;
  y: number;
}

export interface TextStroke {
  enabled: boolean;
  color: string;
  width: number;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  uppercase: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  vAlign: 'top' | 'middle' | 'bottom';
  lineHeight: number;
  letterSpacing: number;
  shadow: TextShadow;
  stroke: TextStroke;
  /** Shrink the text so it never overflows its box. */
  autoFit: boolean;
}

export interface SlideElement {
  id: ID;
  type: 'text' | 'shape' | 'image';
  name?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  /** text */
  text?: string;
  style?: TextStyle;
  /** shape (and optional backing fill for text boxes) */
  fill?: string;
  cornerRadius?: number;
  /** image */
  mediaId?: ID;
  fit?: 'cover' | 'contain' | 'fill';
}

export interface Slide {
  id: ID;
  elements: SlideElement[];
  /** CSS colour/gradient, or null for transparent (media layer shows through). */
  background: string | null;
  notes: string;
  enabled: boolean;
}

export interface Group {
  id: ID;
  name: string;
  color: string;
  /** Single key that jumps to this group while a presentation is live. */
  hotkey?: string;
  slides: Slide[];
}

export interface Arrangement {
  id: ID;
  name: string;
  groupIds: ID[];
}

export interface CcliInfo {
  songNumber?: string;
  author?: string;
  copyright?: string;
}

export interface Presentation {
  id: ID;
  title: string;
  category: 'song' | 'scripture' | 'sermon' | 'general';
  groups: Group[];
  arrangements: Arrangement[];
  /** null → "Master" order (groups in document order). */
  activeArrangementId: ID | null;
  themeId: ID | null;
  ccli: CcliInfo;
  createdAt: number;
  updatedAt: number;
}

export type PlaylistItem =
  | { id: ID; type: 'presentation'; presentationId: ID }
  | { id: ID; type: 'header'; title: string; color: string }
  | { id: ID; type: 'media'; mediaId: ID };

export interface Playlist {
  id: ID;
  name: string;
  items: PlaylistItem[];
}

export interface Theme {
  id: ID;
  name: string;
  background: string | null;
  box: { x: number; y: number; w: number; h: number };
  style: TextStyle;
}

export interface MediaItem {
  id: ID;
  name: string;
  kind: 'image' | 'video' | 'generated';
  /** generated: CSS background + optional animation name */
  css?: string;
  animation?: 'drift' | 'pulse' | 'aurora' | null;
  /** image/video: blob lives in IndexedDB under this media id */
  mime?: string;
  thumb?: string;
  fit: 'cover' | 'contain' | 'fill';
  loop: boolean;
  muted: boolean;
}

export interface TimerDef {
  id: ID;
  name: string;
  type: 'countdown' | 'countdownTo' | 'elapsed';
  /** countdown: seconds */
  duration: number;
  /** countdownTo: "HH:MM" local time */
  target: string;
  allowOverrun: boolean;
}

export interface TimerRuntime {
  status: 'stopped' | 'running' | 'paused';
  /** epoch ms when (re)started; elapsed = accumulated + (now - startedAt) */
  startedAt: number;
  accumulated: number;
}

export interface MessageDef {
  id: ID;
  name: string;
  /** Template with {Token} placeholders, e.g. "Parent of child {Number}…" */
  template: string;
  position: 'top' | 'bottom' | 'center';
  background: string;
  color: string;
  fontSize: number;
}

export interface PropDef {
  id: ID;
  name: string;
  slide: Slide;
}

export type LayerId = 'media' | 'slide' | 'props' | 'messages';

export interface Transition {
  type: 'cut' | 'dissolve';
  duration: number; // ms
}

export interface Settings {
  slideTransition: Transition;
  mediaTransition: Transition;
  thumbSize: number;
  stage: {
    showClock: boolean;
    showNext: boolean;
    showNotes: boolean;
    timerId: ID | null;
  };
  /** Electron display ids for each output, null = let the OS decide. */
  displays: { audience: number | null; stage: number | null };
  copyright: { enabled: boolean; licenseNumber: string };
}

export interface Doc {
  version: 1;
  presentations: Record<ID, Presentation>;
  playlists: Playlist[];
  themes: Theme[];
  media: MediaItem[];
  timers: TimerDef[];
  messages: MessageDef[];
  props: PropDef[];
  settings: Settings;
}

/** A slide resolved for output, with everything needed to render it. */
export interface LiveSlide {
  key: string;
  presentationId: ID;
  presentationTitle: string;
  slideId: ID;
  /** index into the flattened (arrangement-ordered) slide list */
  index: number;
  total: number;
  groupName: string;
  groupColor: string;
  slide: Slide;
  next: { slide: Slide; groupName: string; groupColor: string } | null;
  copyright: string | null;
}

export interface LiveMessage {
  key: string;
  messageId: ID;
  text: string;
  def: MessageDef;
}

/** Everything an output window needs. Broadcast whenever it changes. */
export interface LiveState {
  slide: LiveSlide | null;
  media: { key: string; item: MediaItem } | null;
  props: PropDef[];
  message: LiveMessage | null;
  stageMessage: string;
  timers: Record<ID, TimerRuntime>;
  timerDefs: TimerDef[];
  slideTransition: Transition;
  mediaTransition: Transition;
  stage: Settings['stage'];
}
