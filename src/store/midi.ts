// MIDI controllers plugged into the operator's computer: foot pedals, pad
// controllers, a keyboard. A binding ties one message (a note, a control or a
// program change) to a command — next slide, a clear, a macro.
import { create } from 'zustand';
import type { MidiBinding, MidiTrigger } from '../types';
import { useApp } from './store';
import { runRemoteCommand } from './network';

export interface MidiEvent {
  kind: MidiTrigger['kind'];
  /** 1–16 */
  channel: number;
  number: number;
  /** velocity or control value, 0–127 */
  value: number;
}

/** Decodes the messages that can be bound; everything else (note-off, clock, pitch bend…) is null. */
export function parseMidi(data: ArrayLike<number> | null | undefined): MidiEvent | null {
  if (!data || data.length < 2) return null;
  const status = data[0] & 0xf0;
  const channel = (data[0] & 0x0f) + 1;
  const number = data[1] & 0x7f;
  if (status === 0x90 && data.length >= 3) {
    // A note-on with no velocity is how many controllers say "note off".
    return data[2] > 0 ? { kind: 'note', channel, number, value: data[2] & 0x7f } : null;
  }
  if (status === 0xb0 && data.length >= 3) return { kind: 'cc', channel, number, value: data[2] & 0x7f };
  if (status === 0xc0) return { kind: 'program', channel, number, value: 127 };
  return null;
}

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
/** Middle C (60) is C4. */
export const noteName = (n: number) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;

export function triggerLabel(t: MidiTrigger): string {
  const what = t.kind === 'note' ? `Note ${noteName(t.number)} (${t.number})` : t.kind === 'cc' ? `Control ${t.number}` : `Program ${t.number + 1}`;
  return `${what} · ${t.channel === null ? 'any channel' : `channel ${t.channel}`}`;
}

export const sameTrigger = (a: MidiTrigger, b: MidiTrigger) => a.kind === b.kind && a.number === b.number && a.channel === b.channel;

/**
 * Whether a message is a "press". Notes and program changes always are. A
 * control is one only as its value rises through the middle, so a pedal held
 * down, or a knob swept across its range, fires once. `levels` remembers the
 * last value of each control.
 */
export function isPress(event: MidiEvent, levels: Map<string, number>): boolean {
  if (event.kind !== 'cc') return true;
  const key = `${event.channel}:${event.number}`;
  const before = levels.get(key) ?? 0;
  levels.set(key, event.value);
  return event.value >= 64 && before < 64;
}

export function midiMatches(event: MidiEvent, bindings: MidiBinding[]): MidiBinding[] {
  return bindings.filter(
    (b) => b.trigger.kind === event.kind && b.trigger.number === event.number && (b.trigger.channel === null || b.trigger.channel === event.channel),
  );
}

// --------------------------------------------------------------- runtime ----

interface MidiState {
  /** `denied`: access refused. `failed`: allowed, but the computer's MIDI system would not start. */
  status: 'off' | 'unsupported' | 'asking' | 'ready' | 'denied' | 'failed';
  /** Names of the controllers found. */
  inputs: string[];
  /** The last press seen, for the settings screen. */
  last: (MidiEvent & { at: number }) | null;
  learning: boolean;
}

export const useMidi = create<MidiState>(() => ({ status: 'off', inputs: [], last: null, learning: false }));

interface MidiPort {
  name?: string | null;
  state?: string;
  onmidimessage: ((e: { data: Uint8Array | null }) => void) | null;
}
interface MidiAccess {
  inputs: { forEach: (fn: (port: MidiPort) => void) => void };
  onstatechange: (() => void) | null;
}

export const midiSupported = () => typeof navigator !== 'undefined' && typeof (navigator as { requestMIDIAccess?: unknown }).requestMIDIAccess === 'function';

let access: MidiAccess | null = null;
let learner: ((event: MidiEvent) => void) | null = null;
const levels = new Map<string, number>();

function onMessage(e: { data: Uint8Array | null }): void {
  const event = parseMidi(e.data);
  if (!event || !isPress(event, levels)) return;
  useMidi.setState({ last: { ...event, at: Date.now() } });
  if (learner) {
    const done = learner;
    learner = null;
    useMidi.setState({ learning: false });
    done(event);
    return;
  }
  for (const binding of midiMatches(event, useApp.getState().doc.settings.midi.bindings)) runRemoteCommand(binding.command);
}

function attach(): void {
  if (!access) return;
  const names: string[] = [];
  access.inputs.forEach((port) => {
    port.onmidimessage = onMessage;
    if (port.state !== 'disconnected') names.push(port.name || 'MIDI device');
  });
  useMidi.setState({ inputs: names });
}

function detach(): void {
  access?.inputs.forEach((port) => void (port.onmidimessage = null));
  if (access) access.onstatechange = null;
  access = null;
  learner = null;
  levels.clear();
  useMidi.setState({ inputs: [], learning: false });
}

async function open(): Promise<void> {
  if (!midiSupported()) return useMidi.setState({ status: 'unsupported' });
  useMidi.setState({ status: 'asking' });
  try {
    const got = (await (navigator as unknown as { requestMIDIAccess: (o: { sysex: boolean }) => Promise<MidiAccess> }).requestMIDIAccess({ sysex: false }));
    // Switched off again while the browser was asking.
    if (!useApp.getState().doc.settings.midi.enabled) return useMidi.setState({ status: 'off' });
    access = got;
    access.onstatechange = attach;
    attach();
    useMidi.setState({ status: 'ready' });
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    useMidi.setState({ status: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed' });
  }
}

/** Listens to controllers for as long as MIDI is switched on in Settings. Returns a stop function. */
export function startMidi(): () => void {
  let on = false;
  const sync = () => {
    const want = useApp.getState().doc.settings.midi.enabled;
    if (want === on) return;
    on = want;
    if (want) void open();
    else {
      detach();
      useMidi.setState({ status: 'off' });
    }
  };
  sync();
  const unsub = useApp.subscribe(sync);
  return () => {
    unsub();
    detach();
  };
}

/** Hands the next press to `done` instead of running it. Returns a cancel function. */
export function learnMidi(done: (event: MidiEvent) => void): () => void {
  learner = done;
  useMidi.setState({ learning: true });
  return () => {
    if (learner === done) {
      learner = null;
      useMidi.setState({ learning: false });
    }
  };
}

/** Stops waiting for a press to assign. */
export function stopLearning(): void {
  learner = null;
  useMidi.setState({ learning: false });
}
