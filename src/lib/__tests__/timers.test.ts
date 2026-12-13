import { describe, expect, it } from 'vitest';
import type { TimerDef, TimerRuntime } from '../../types';
import { fillMessage, messageFields, resolveTokens, timerSeconds, timerText } from '../timers';
import { formatDuration } from '../util';

const countdown: TimerDef = { id: 't1', name: 'Service Countdown', type: 'countdown', duration: 300, target: '10:00', allowOverrun: false };
const t0 = new Date(2026, 0, 4, 9, 55, 0).getTime();
const running = (startedAt: number, accumulated = 0): TimerRuntime => ({ status: 'running', startedAt, accumulated });

describe('timers', () => {
  it('counts down from the full duration and stops at zero', () => {
    expect(timerSeconds(countdown, undefined, t0)).toBe(300);
    expect(timerSeconds(countdown, running(t0), t0 + 10_000)).toBe(290);
    expect(timerSeconds(countdown, running(t0), t0 + 400_000)).toBe(0);
  });

  it('runs negative when overrun is allowed', () => {
    expect(timerText({ ...countdown, allowOverrun: true }, running(t0), t0 + 330_000)).toBe('-0:30');
  });

  it('keeps accumulated time across a pause', () => {
    const paused: TimerRuntime = { status: 'paused', startedAt: 0, accumulated: 60_000 };
    expect(timerSeconds(countdown, paused, t0 + 999_999)).toBe(240);
    expect(timerSeconds(countdown, running(t0, 60_000), t0 + 30_000)).toBe(210);
  });

  it('counts to a wall-clock time', () => {
    const to: TimerDef = { ...countdown, type: 'countdownTo', target: '10:00' };
    expect(timerText(to, undefined, t0)).toBe('5:00');
    expect(timerSeconds(to, undefined, t0 + 600_000)).toBe(0);
  });

  it('counts elapsed time up', () => {
    const up: TimerDef = { ...countdown, type: 'elapsed' };
    expect(timerText(up, running(t0), t0 + 3_725_000)).toBe('1:02:05');
  });

  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3600)).toBe('1:00:00');
  });
});

describe('tokens', () => {
  const ctx = { timerDefs: [countdown], timers: { t1: running(t0) }, now: t0 + 5_000 };

  it('resolves timer and clock tokens, leaving unknown ones alone', () => {
    expect(resolveTokens('Starts in {timer:Service Countdown}', ctx)).toBe('Starts in 4:55');
    expect(resolveTokens('{timer:service countdown}', ctx)).toBe('4:55');
    expect(resolveTokens('{timer}', ctx)).toBe('4:55');
    expect(resolveTokens('{clock}', ctx)).toBe('9:55 AM');
    expect(resolveTokens('{timer:Nope} {Name}', ctx)).toBe('{timer:Nope} {Name}');
  });

  it('extracts and fills message fields without touching live tokens', () => {
    const template = 'Parent of {Child}, room {Room} — {clock} {timer:Service Countdown}';
    expect(messageFields(template)).toEqual(['Child', 'Room']);
    expect(fillMessage(template, { Child: '#42' })).toBe('Parent of #42, room  — {clock} {timer:Service Countdown}');
  });
});
