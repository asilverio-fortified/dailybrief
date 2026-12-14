import { describe, expect, it } from 'vitest';
import { isPress, midiMatches, noteName, parseMidi, sameTrigger, triggerLabel } from '../midi';
import type { MidiBinding } from '../../types';

describe('midi', () => {
  it('reads notes, controls and program changes, and nothing else', () => {
    expect(parseMidi([0x90, 60, 100])).toEqual({ kind: 'note', channel: 1, number: 60, value: 100 });
    expect(parseMidi([0x99, 36, 1])).toEqual({ kind: 'note', channel: 10, number: 36, value: 1 });
    expect(parseMidi([0x90, 60, 0])).toBeNull(); // note-on at zero velocity is a note-off
    expect(parseMidi([0x80, 60, 64])).toBeNull();
    expect(parseMidi([0xb2, 64, 127])).toEqual({ kind: 'cc', channel: 3, number: 64, value: 127 });
    expect(parseMidi([0xc0, 4])).toEqual({ kind: 'program', channel: 1, number: 4, value: 127 });
    expect(parseMidi([0xe0, 0, 64])).toBeNull(); // pitch bend
    expect(parseMidi([0xf8])).toBeNull(); // clock
    expect(parseMidi(new Uint8Array([0x90, 60]))).toBeNull();
    expect(parseMidi(null)).toBeNull();
  });

  it('counts a pedal press once, however long it is held', () => {
    const levels = new Map<string, number>();
    const cc = (value: number, number = 64, channel = 1) => isPress({ kind: 'cc', channel, number, value }, levels);
    expect(cc(127)).toBe(true);
    expect(cc(127)).toBe(false);
    expect(cc(0)).toBe(false);
    expect(cc(127)).toBe(true);
    // A knob swept up fires once on the way past the middle.
    expect([0, 20, 50, 70, 100, 127].map((v) => cc(v, 7))).toEqual([false, false, false, true, false, false]);
    // Controls are kept apart by number and channel.
    expect(cc(127, 64, 2)).toBe(true);
    expect(isPress({ kind: 'note', channel: 1, number: 60, value: 1 }, levels)).toBe(true);
  });

  it('matches bindings by kind, number and channel', () => {
    const bindings: MidiBinding[] = [
      { id: 'a', trigger: { kind: 'note', channel: null, number: 60 }, command: { name: 'next' } },
      { id: 'b', trigger: { kind: 'note', channel: 2, number: 60 }, command: { name: 'prev' } },
      { id: 'c', trigger: { kind: 'cc', channel: null, number: 60 }, command: { name: 'clear', layer: 'all' } },
    ];
    const hit = (kind: 'note' | 'cc', channel: number, number: number) => midiMatches({ kind, channel, number, value: 127 }, bindings).map((b) => b.id);
    expect(hit('note', 1, 60)).toEqual(['a']);
    expect(hit('note', 2, 60)).toEqual(['a', 'b']);
    expect(hit('cc', 5, 60)).toEqual(['c']);
    expect(hit('note', 1, 61)).toEqual([]);
  });

  it('names triggers the way a musician would', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(36)).toBe('C2');
    expect(triggerLabel({ kind: 'note', channel: 1, number: 61 })).toBe('Note C♯4 (61) · channel 1');
    expect(triggerLabel({ kind: 'cc', channel: null, number: 64 })).toBe('Control 64 · any channel');
    expect(triggerLabel({ kind: 'program', channel: 16, number: 0 })).toBe('Program 1 · channel 16');
    expect(sameTrigger({ kind: 'note', channel: 1, number: 60 }, { kind: 'note', channel: 1, number: 60 })).toBe(true);
    expect(sameTrigger({ kind: 'note', channel: 1, number: 60 }, { kind: 'note', channel: null, number: 60 })).toBe(false);
  });
});
