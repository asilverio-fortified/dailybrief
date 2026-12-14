// Keeps outputs in step with the operator window.
//
// The operator owns the truth and sends the complete LiveState on every
// change; outputs are stateless renderers. Two transports carry the same
// messages: a BroadcastChannel for windows on this machine, and a WebSocket
// (via the network server) for other devices.
import { useEffect, useRef, useState } from 'react';
import type { Deck, LiveState } from '../types';
import { setClockOffset } from '../engine/Stage';
import { useApp } from './store';
import { setViewerLink, viewerSignal, type VideoSignal } from './videoLink';

const CHANNEL = 'stagelight-live-v2';

type LocalMsg =
  | { type: 'state'; live: LiveState }
  | { type: 'hello' }
  | { type: 'present'; screen: string; id: string }
  | { type: 'bye'; id: string }
  | { type: 'close'; screen: string };

/** Operator side: broadcast live state, answer newcomers, count connected local outputs per screen. */
export function startBroadcast(onOutputs: (counts: Record<string, number>) => void): () => void {
  const ch = new BroadcastChannel(CHANNEL);
  const seen = new Map<string, { screen: string; at: number }>();

  const send = () => ch.postMessage({ type: 'state', live: useApp.getState().live } satisfies LocalMsg);
  const report = () => {
    const now = Date.now();
    const counts: Record<string, number> = {};
    for (const [id, o] of seen) {
      if (now - o.at > 3500) seen.delete(id);
      else counts[o.screen] = (counts[o.screen] ?? 0) + 1;
    }
    onOutputs(counts);
  };

  ch.onmessage = (e: MessageEvent<LocalMsg>) => {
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

/** Asks local output windows for a screen to close (works even after an operator reload). */
export function requestClose(screen: string): void {
  const ch = new BroadcastChannel(CHANNEL);
  ch.postMessage({ type: 'close', screen } satisfies LocalMsg);
  ch.close();
}

// ------------------------------------------------------- network client ----

export type ServerMsg =
  | { type: 'state'; live: LiveState; sentAt: number }
  | { type: 'deck'; deck: Deck }
  | { type: 'remote'; enabled: boolean }
  | { type: 'rtc'; data: unknown }
  | { type: 'auth'; ok: boolean; reason?: 'wrong' | 'locked' | 'disabled' | 'required' };

export interface ClientLink {
  send: (msg: unknown) => void;
  close: () => void;
}

/** A self-reconnecting WebSocket to the network server this page was served from. */
export function connectClient(
  screen: string,
  onMessage: (msg: ServerMsg) => void,
  onStatus: (connected: boolean) => void,
): ClientLink {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | null = null;

  const open = () => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}/live?role=client`);
    ws.onopen = () => {
      onStatus(true);
      ws?.send(JSON.stringify({ type: 'hello', screen }));
    };
    ws.onmessage = (e) => {
      try {
        onMessage(JSON.parse(String(e.data)) as ServerMsg);
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = () => {
      onStatus(false);
      if (!closed) retry = setTimeout(open, 1200);
    };
    ws.onerror = () => ws?.close();
  };
  open();

  return {
    send: (msg) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
    close: () => {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    },
  };
}

/** Aligns this device's timers and clock with the operator's machine. */
function syncClock(sentAt: number): void {
  setClockOffset(sentAt - Date.now());
}

/** Output side: follow the operator's live state over whichever transport applies. */
export function useRemoteLive(screen: string, network: boolean): { live: LiveState | null; connected: boolean } {
  const [live, setLive] = useState<LiveState | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (network) {
      const link = connectClient(
        screen,
        (msg) => {
          if (msg.type === 'state') {
            syncClock(msg.sentAt);
            setLive(msg.live);
          } else if (msg.type === 'rtc') viewerSignal(msg.data);
        },
        (up) => {
          setConnected(up);
          setViewerLink(up ? (data: VideoSignal) => link.send({ type: 'rtc', data }) : null);
        },
      );
      return () => {
        setViewerLink(null);
        link.close();
      };
    }

    const ch = new BroadcastChannel(CHANNEL);
    const id = Math.random().toString(36).slice(2);
    ch.onmessage = (e: MessageEvent<LocalMsg>) => {
      if (e.data.type === 'state') {
        setLive(e.data.live);
        setConnected(true);
      } else if (e.data.type === 'close' && e.data.screen === screen) window.close();
    };
    const announce = () => ch.postMessage({ type: 'present', screen, id } satisfies LocalMsg);
    ch.postMessage({ type: 'hello' } satisfies LocalMsg);
    announce();
    const beat = setInterval(announce, 1500);
    const bye = () => ch.postMessage({ type: 'bye', id } satisfies LocalMsg);
    window.addEventListener('pagehide', bye);
    return () => {
      clearInterval(beat);
      window.removeEventListener('pagehide', bye);
      bye();
      ch.close();
    };
  }, [screen, network]);

  return { live, connected };
}

export type RemoteCommand =
  | { name: 'next' }
  | { name: 'prev' }
  | { name: 'clear'; layer: 'all' | 'slide' | 'media' | 'video' | 'props' | 'messages' | 'audio' | 'announcements' }
  | { name: 'goto'; index: number }
  | { name: 'open'; itemId: string }
  | { name: 'stageMessage'; text: string };

export type RemoteAuth = 'unknown' | 'ok' | 'wrong' | 'locked' | 'disabled';

/** Phone remote: live state, the open presentation, and a PIN-gated command channel. */
export function useRemoteControl() {
  const [live, setLive] = useState<LiveState | null>(null);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [connected, setConnected] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [auth, setAuth] = useState<RemoteAuth>('unknown');
  const link = useRef<ClientLink | null>(null);
  const pinRef = useRef<string | null>(null);

  useEffect(() => {
    const l = connectClient(
      'remote',
      (msg) => {
        if (msg.type === 'state') {
          syncClock(msg.sentAt);
          setLive(msg.live);
        } else if (msg.type === 'deck') setDeck(msg.deck);
        else if (msg.type === 'remote') {
          setEnabled(msg.enabled);
          if (!msg.enabled) setAuth('disabled');
          else setAuth((a) => (a === 'disabled' ? 'unknown' : a));
        } else if (msg.type === 'auth') {
          setAuth(msg.ok ? 'ok' : msg.reason === 'locked' ? 'locked' : msg.reason === 'disabled' ? 'disabled' : msg.reason === 'required' ? 'unknown' : 'wrong');
        }
      },
      (up) => {
        setConnected(up);
        // A dropped connection loses its authorisation; present the PIN again.
        if (up && pinRef.current) l.send({ type: 'auth', pin: pinRef.current });
        if (!up) setAuth((a) => (a === 'ok' ? 'unknown' : a));
      },
    );
    link.current = l;
    return () => l.close();
  }, []);

  return {
    live,
    deck,
    connected,
    enabled,
    auth,
    login: (pin: string) => {
      pinRef.current = pin;
      link.current?.send({ type: 'auth', pin });
    },
    command: (cmd: RemoteCommand) => link.current?.send({ type: 'cmd', cmd }),
  };
}
