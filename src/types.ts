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
  /** What else happens when this slide goes live: a background, a timer, a look… */
  actions?: Action[];
  /** Move on to the next slide by itself after this many seconds (overrides the presentation's own timing). */
  advance?: number | null;
  /** How this slide arrives (overrides the presentation's transition and the show's). */
  transition?: Transition | null;
}

export type ActionLayer = 'all' | 'slide' | 'media' | 'video' | 'announcements' | 'props' | 'messages' | 'audio';
export type TimerOp = 'start' | 'pause' | 'reset' | 'restart';

/**
 * One thing the show does. Slides fire their actions when they go live;
 * macros are named lists of them; controllers (HTTP, MIDI) run macros.
 */
export type Action =
  /** screenId: send it to that screen only (absent or null = every screen) */
  | { id: ID; type: 'media'; mediaId: ID; screenId?: ID | null }
  | { id: ID; type: 'scene'; sceneId: ID }
  | { id: ID; type: 'audio'; mediaId: ID }
  | { id: ID; type: 'audioPlaylist'; playlistId: ID }
  | { id: ID; type: 'video'; inputId: ID }
  | { id: ID; type: 'clear'; layer: ActionLayer }
  | { id: ID; type: 'timer'; timerId: ID; op: TimerOp }
  | { id: ID; type: 'prop'; propId: ID; op: 'show' | 'hide' }
  | { id: ID; type: 'message'; messageId: ID; op: 'show' | 'hide'; values?: Record<string, string> }
  | { id: ID; type: 'look'; lookId: ID }
  /** screenId null = every stage screen */
  | { id: ID; type: 'stageLayout'; layoutId: ID; screenId: ID | null }
  | { id: ID; type: 'stageMessage'; text: string }
  | { id: ID; type: 'macro'; macroId: ID };

export type ActionType = Action['type'];

/** A named list of actions run with one click, key or button. */
export interface Macro {
  id: ID;
  name: string;
  color: string;
  actions: Action[];
}

/** What a MIDI message looks like once decoded. Channels are 1–16. */
export interface MidiTrigger {
  kind: 'note' | 'cc' | 'program';
  /** null = any channel */
  channel: number | null;
  number: number;
}

/** Things a controller can ask for; also what the phone remote and the HTTP API send. */
export type ControlCommand =
  | { name: 'next' }
  | { name: 'prev' }
  | { name: 'clear'; layer: ActionLayer }
  | { name: 'goto'; index: number }
  | { name: 'open'; itemId: string }
  | { name: 'stageMessage'; text: string }
  /** `macro`, `look` and `timer` name their target by id or by name. */
  | { name: 'macro'; macro: string }
  | { name: 'scene'; scene: string }
  | { name: 'look'; look: string }
  | { name: 'timer'; timer: string; op: TimerOp };

export interface MidiBinding {
  id: ID;
  trigger: MidiTrigger;
  command: ControlCommand;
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
  /**
   * Which layer the slides play on. Announcements run on their own layer,
   * above the slides, so a loop can keep going (in the lobby, say) while the
   * service is driven as usual. Default: slides.
   */
  destination?: 'slides' | 'announcements';
  /** Move to the next slide by itself after this many seconds; `loop` starts over at the end. */
  advance?: AutoAdvance | null;
  /** How this presentation's slides arrive (overrides the show's slide transition). */
  transition?: Transition | null;
  ccli: CcliInfo;
  createdAt: number;
  updatedAt: number;
}

export interface AutoAdvance {
  seconds: number;
  loop: boolean;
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
  kind: 'image' | 'video' | 'generated' | 'audio';
  /** generated: CSS background + optional animation name */
  css?: string;
  animation?: 'drift' | 'pulse' | 'aurora' | null;
  /** image/video: blob lives in IndexedDB under this media id */
  mime?: string;
  thumb?: string;
  fit: 'cover' | 'contain' | 'fill';
  loop: boolean;
  muted: boolean;
  /** video/audio: length in seconds, once known */
  duration?: number;
  /** video/audio: 0–1 (default 1) */
  volume?: number;
  /**
   * video: a background loops under the slides; a foreground video plays
   * over the room — taking it live clears the slide layer.
   */
  role?: 'background' | 'foreground';
  /** video/audio that does not loop: clear the layer at the end, or hold the last frame (default clear) */
  endAction?: 'clear' | 'hold';
  /**
   * video/audio: play only this part of the file, in seconds from its start.
   * A loop runs between the two. Absent = from the beginning / to the end.
   */
  inPoint?: number;
  outPoint?: number;
  /** How this item arrives (overrides the show's media transition). */
  transition?: Transition | null;
}

/**
 * What every screen is showing, as one button: a media item for all screens
 * and, over that, different ones for particular screens. Taking a scene live
 * replaces the whole media layer, and its videos start together.
 */
export interface Scene {
  id: ID;
  name: string;
  color: string;
  /** Media on every screen that has none of its own; null = nothing. */
  all: ID | null;
  /** Screen id → media id, for screens that show something different. */
  screens: Record<ID, ID>;
}

/** An ordered list of audio tracks that plays through by itself. */
export interface AudioPlaylist {
  id: ID;
  name: string;
  /** Media ids of audio tracks; a track may appear more than once. */
  trackIds: ID[];
  shuffle: boolean;
  /** Start over after the last track. */
  loop: boolean;
  /** Seconds each track overlaps the next as one fades into the other (0 = none). */
  crossfade: number;
}

/** Where a video or audio item is in time; see lib/playback.ts. */
export interface Playback {
  playing: boolean;
  /** Wall-clock time (epoch ms) at which the position was `offset`. */
  at: number;
  /** Seconds into the media at `at`. */
  offset: number;
}

export interface LiveMedia {
  key: string;
  item: MediaItem;
  playback: Playback;
}

/** The live audio track, and the playlist it is part of when there is one. */
export interface LiveAudio extends LiveMedia {
  /** Seconds to fade this track in over whatever was playing before it. */
  fadeIn?: number;
  playlist?: {
    id: ID;
    name: string;
    /** Track ids in the order they play (shuffled once, when the playlist starts). */
    order: ID[];
    index: number;
  };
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

export type LayerId = 'video' | 'media' | 'slide' | 'announcements' | 'props' | 'messages';

/**
 * A camera or capture device on the operator's computer. Its picture is the
 * bottom layer: lyrics, props and messages sit over it, and a media background
 * covers it. Only the picture is used — sound stays with the sound desk.
 */
export interface VideoInput {
  id: ID;
  name: string;
  /** Browser device id on the operator's computer; '' = the default camera. */
  deviceId: string;
  /** The device's own name, remembered so a missing device can be named. */
  deviceLabel: string;
  fit: 'cover' | 'contain';
  /** Flip left-to-right. */
  mirror: boolean;
}

export interface LiveVideo {
  key: string;
  input: VideoInput;
}

export type StageElementKind =
  | 'current' | 'next' | 'notes' | 'title' | 'clock' | 'timer' | 'video' | 'message' | 'output' | 'input' | 'label';

/** One box on a stage display. Geometry is in 1920×1080 pixels, like slides. */
export interface StageElement {
  id: ID;
  kind: StageElementKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Text colour. */
  color?: string;
  /** Largest text size; text shrinks from here until it fits the box. */
  size?: number;
  align?: 'left' | 'center' | 'right';
  /** Small caption above the content (NEXT, a timer's name…). */
  caption?: boolean;
  /** timer: which one; null follows the timer ticked "On stage" in the Timers tab. */
  timerId?: ID | null;
  /** output: which audience screen to show. */
  screenId?: ID;
  /** input: which video input to show. */
  inputId?: ID;
  /** label: the words. */
  text?: string;
}

export interface StageLayout {
  id: ID;
  name: string;
  background: string;
  elements: StageElement[];
}

/**
 * Hides part of a screen's output — to fit a round or odd-shaped surface, to
 * soften the edges, or to keep light off part of the stage. What a mask hides
 * shows the screen's background (black, or nothing at all on a keyed feed).
 */
export interface Mask {
  id: ID;
  name: string;
  shape: 'rect' | 'ellipse' | 'image';
  /** rect/ellipse: how far the shape sits in from each edge, in output pixels */
  inset: { top: number; right: number; bottom: number; left: number };
  /** rect: corner radius in output pixels */
  radius: number;
  /** rect/ellipse: width of the soft edge in output pixels */
  feather: number;
  /** image: a picture stretched over the output; its solid areas are hidden */
  mediaId?: ID;
  /** Swap what is kept and what is hidden. */
  invert: boolean;
}

export type TransitionType =
  | 'cut' | 'dissolve' | 'dip' | 'additive' | 'burn' | 'blur' | 'zoom' | 'push' | 'slide'
  | 'wipe' | 'split' | 'iris' | 'clock' | 'blinds' | 'flicker';

export type TransitionDirection = 'left' | 'right' | 'up' | 'down' | 'in' | 'out';

/** How content arrives on a layer and how what was there leaves. See lib/transitions.ts. */
export interface Transition {
  type: TransitionType;
  duration: number; // ms
  /** Which way it travels, for the types that travel. */
  direction?: TransitionDirection;
  /** How the movement is paced (default: the type's own). */
  easing?: 'linear' | 'smooth' | 'in' | 'out';
  /** Wipes: width of the soft edge, 0 (hard) to 1. */
  softness?: number;
}

/** A physical or virtual output. Audience screens are composited from layers; stage screens show the confidence monitor. */
export interface Screen {
  id: ID;
  name: string;
  kind: 'audience' | 'stage';
  /** What an audience screen shows where no layer draws. "transparent" keys over video in streaming software. */
  background: 'black' | 'transparent' | 'green';
  /** Desktop display id to open fullscreen on; null = a normal window. */
  display: number | null;
  /** stage screens: which layout to show (default: the first). */
  stageLayoutId?: ID | null;
}

/** How one audience screen is fed within a look. */
export interface ScreenLook {
  layers: Record<LayerId, boolean>;
  /** Restyle slide text with this theme on this screen only (e.g. lower thirds). */
  themeId: ID | null;
  maskId?: ID | null;
}

/** A named routing preset: which layers reach which screen, and in what style. */
export interface Look {
  id: ID;
  name: string;
  screens: Record<ID, ScreenLook>;
}

export interface NetworkSettings {
  /** Serve outputs to other devices on the local network. */
  enabled: boolean;
  port: number;
  /** Allow the phone remote (protected by the PIN). */
  remote: boolean;
  pin: string;
}

export interface Settings {
  slideTransition: Transition;
  mediaTransition: Transition;
  thumbSize: number;
  stage: {
    /** The timer shown by stage layouts' "stage timer" element. */
    timerId: ID | null;
  };
  /** The look currently routing layers to screens. */
  lookId: ID;
  network: NetworkSettings;
  copyright: { enabled: boolean; licenseNumber: string };
  /** Controllers plugged into the operator's computer. */
  midi: { enabled: boolean; bindings: MidiBinding[] };
  audio: {
    /** Seconds audio takes to fade out when stopped, or to cross over when another track is started by hand. */
    fade: number;
  };
}

export interface Doc {
  version: 7;
  presentations: Record<ID, Presentation>;
  playlists: Playlist[];
  themes: Theme[];
  media: MediaItem[];
  timers: TimerDef[];
  messages: MessageDef[];
  props: PropDef[];
  masks: Mask[];
  videoInputs: VideoInput[];
  stageLayouts: StageLayout[];
  macros: Macro[];
  audioPlaylists: AudioPlaylist[];
  scenes: Scene[];
  screens: Screen[];
  looks: Look[];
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
  /** Set while the operator will move on by itself: when (epoch ms), and the full wait. */
  auto: { at: number; ms: number } | null;
  /** This slide's own transition, or its presentation's; null = the show's. */
  transition?: Transition | null;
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
  /** The announcement layer: its own slide, independent of `slide`. */
  announcement: LiveSlide | null;
  media: LiveMedia | null;
  /** Media sent to one screen only (screen id → media); it replaces `media` there. */
  screenMedia: Record<ID, LiveMedia>;
  /** The live video input (camera) under everything else. */
  video: LiveVideo | null;
  /** Every input, so a stage layout can show one that is not live. */
  videoInputs: VideoInput[];
  /** Audio bin track. Sound is played by the operator's computer, not by outputs. */
  audio: LiveAudio | null;
  props: PropDef[];
  message: LiveMessage | null;
  stageMessage: string;
  timers: Record<ID, TimerRuntime>;
  timerDefs: TimerDef[];
  slideTransition: Transition;
  mediaTransition: Transition;
  stage: Settings['stage'];
  /** Per-screen routing resolved from the active look. */
  screens: Record<ID, LiveScreen>;
}

/** One screen's resolved configuration, as sent to outputs. */
export interface LiveScreen {
  id: ID;
  name: string;
  kind: Screen['kind'];
  background: Screen['background'];
  layers: Record<LayerId, boolean>;
  theme: Theme | null;
  mask: Mask | null;
  /** stage screens: the layout to draw. */
  stageLayout: StageLayout | null;
}

/** What the phone remote needs to drive the open presentation. */
export interface Deck {
  presentationId: ID | null;
  title: string;
  slides: { text: string; group: string; color: string; enabled: boolean }[];
  items: { id: ID; title: string; header: boolean; active: boolean }[];
  macros: { id: ID; name: string; color: string }[];
  scenes: { id: ID; name: string; color: string }[];
}
