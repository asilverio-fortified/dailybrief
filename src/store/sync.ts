// Keeps output windows in step with the operator window.
//
// The operator window owns the truth and broadcasts the complete LiveState on
// every change; outputs are stateless renderers. The transport is a
// BroadcastChannel today (same machine, any number of windows). The message
// shapes are transport-agnostic so a WebSocket bridge can carry them to other
// devices on the network later.
import { useEffect, useState } from 'react';
import type { LiveState } from '../types';
import { useApp } from './store';

const CHANNEL = 'stagelight-live-v1';

export type ScreenKind = 'audience' | 'stage';

type Msg =
  | { type: 'state'; live: LiveState }
  | { type: 'hello' }
  | { type: 'present'; screen: ScreenKind; id: string }
  | { type: 'bye'; id: string }
  | { type: 'close'; screen: ScreenKind };

/** Operator side: broadcast live state, answer newcomers, track connected outputs. */
export function startBroadcast(onOutputs: (counts: Record<ScreenKind, number>) => void): () => void {
  const ch = new BroadcastChannel(CHANNEL);
  const seen = new Map<string, { screen: ScreenKind; at: number }>();

  const send = () => ch.postMessage({ type: 'state', live: useApp.getState().live } satisfies Msg);
  const report = () => {
    const now = Date.now();
    const counts: Record<ScreenKind, number> = { audience: 0, stage: 0 };
    for (const [id, o] of seen) {
      if (now - o.at > 3500) seen.delete(id);
      else counts[o.screen]++;
    }
    onOutputs(counts);
  };

  ch.onmessage = (e: MessageEvent<Msg>) => {
    const msg = e.data;
    if (msg.type === 'hello') send();
    else if (msg.type === 'present') {
      seen.set(msg.id, { screen: msg.screen, at: Date.now() });
      report();
    } else if (msg.type === 'bye') {
      seen.delete(msg.id);
      report();
    }
  };

  let last = useApp.getState().live;
  const unsub = useApp.subscribe((s) => {
    if (s.live !== last) {
      last = s.live;
      send();
    }
  });
  const interval = setInterval(report, 1500);
  send();

  return () => {
    unsub();
    clearInterval(interval);
    ch.close();
  };
}

/** Output side: follow the operator's live state. */
export function useRemoteLive(screen: ScreenKind): LiveState | null {
  const [live, setLive] = useState<LiveState | null>(null);
  useEffect(() => {
    const ch = new BroadcastChannel(CHANNEL);
    const id = Math.random().toString(36).slice(2);
    ch.onmessage = (e: MessageEvent<Msg>) => {
      if (e.data.type === 'state') setLive(e.data.live);
      else if (e.data.type === 'close' && e.data.screen === screen) window.close();
    };
    const announce = () => ch.postMessage({ type: 'present', screen, id } satisfies Msg);
    ch.postMessage({ type: 'hello' } satisfies Msg);
    announce();
    const beat = setInterval(announce, 1500);
    const bye = () => ch.postMessage({ type: 'bye', id } satisfies Msg);
    window.addEventListener('pagehide', bye);
    return () => {
      clearInterval(beat);
      window.removeEventListener('pagehide', bye);
      bye();
      ch.close();
    };
  }, [screen]);
  return live;
}
