import type { ID, TimerDef, TimerRuntime } from '../types';
import { formatClock, formatDuration } from './util';

export const STOPPED: TimerRuntime = { status: 'stopped', startedAt: 0, accumulated: 0 };

export function elapsedMs(rt: TimerRuntime | undefined, now: number): number {
  if (!rt) return 0;
  return rt.accumulated + (rt.status === 'running' ? now - rt.startedAt : 0);
}

/** Milliseconds until the next occurrence of "HH:MM" today (negative once passed). */
export function msUntil(target: string, now: number): number {
  const m = target.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 0;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d.getTime() - now;
}

/** The number a timer shows, in seconds. Countdowns return time remaining. */
export function timerSeconds(def: TimerDef, rt: TimerRuntime | undefined, now: number): number {
  let seconds: number;
  if (def.type === 'elapsed') {
    return Math.floor(elapsedMs(rt, now) / 1000);
  } else if (def.type === 'countdownTo') {
    seconds = Math.ceil(msUntil(def.target, now) / 1000);
  } else {
    seconds = Math.ceil((def.duration * 1000 - elapsedMs(rt, now)) / 1000);
  }
  return def.allowOverrun ? seconds : Math.max(0, seconds);
}

export function timerText(def: TimerDef, rt: TimerRuntime | undefined, now: number): string {
  return formatDuration(timerSeconds(def, rt, now));
}

export interface TokenContext {
  timerDefs: TimerDef[];
  timers: Record<ID, TimerRuntime>;
  now: number;
}

const TOKEN_RE = /\{(clock|timer)(?::([^}]+))?\}/gi;

export function hasLiveTokens(text: string | undefined): boolean {
  if (!text) return false;
  TOKEN_RE.lastIndex = 0;
  return TOKEN_RE.test(text);
}

/** Replaces {clock} and {timer:Name} with their current values. */
export function resolveTokens(text: string, ctx: TokenContext): string {
  return text.replace(TOKEN_RE, (whole, kind: string, arg?: string) => {
    if (kind.toLowerCase() === 'clock') return formatClock(new Date(ctx.now));
    const name = arg?.trim().toLowerCase();
    const def = name ? ctx.timerDefs.find((t) => t.name.toLowerCase() === name) : ctx.timerDefs[0];
    if (!def) return whole;
    return timerText(def, ctx.timers[def.id], ctx.now);
  });
}

/** Extracts the fill-in fields of a message template, ignoring live tokens. */
export function messageFields(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(/\{([^}]+)\}/g)) {
    const name = m[1].trim();
    if (/^(clock|timer)(:|$)/i.test(name)) continue;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

export function fillMessage(template: string, values: Record<string, string>): string {
  return template.replace(/\{([^}]+)\}/g, (whole, raw: string) => {
    const name = raw.trim();
    if (/^(clock|timer)(:|$)/i.test(name)) return whole;
    return values[name] ?? '';
  });
}
