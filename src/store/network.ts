// Operator side of network outputs: publishes live state to the network
// server, uploads media it asks for, and runs commands from the phone remote.
//
// The server is either hosted by the desktop shell (started and stopped from
// Settings) or is the stand-alone server this page was loaded from.
import { create } from 'zustand';
import { hostGone, hostSignal } from './videoLink';
import { findByIdOrName } from '../lib/actions';
import type { Deck } from '../types';
import { flatten } from '../lib/presentation';
import { slideText } from '../lib/util';
import { getBlob } from './mediaStore';
import { useApp } from './store';
import type { RemoteCommand } from './sync';

export interface NetStatus {
  /** desktop: server hosted by the app · standalone: served by `npm run serve` · none: not available here */
  mode: 'desktop' | 'standalone' | 'none';
  running: boolean;
  port: number | null;
  addresses: string[];
  /** Connected network outputs per screen id. */
  clients: Record<string, number>;
  remotes: number;
  error: string | null;
}

export const useNet = create<NetStatus>(() => ({
  mode: 'none',
  running: false,
  port: null,
  addresses: [],
  clients: {},
  remotes: 0,
  error: null,
}));

interface ServerInfo {
  running: boolean;
  port: number | null;
  token: string | null;
  addresses: string[];
  error: string | null;
}

export function buildDeck(): Deck {
  const { doc, ui } = useApp.getState();
  const p = ui.presentationId ? doc.presentations[ui.presentationId] : undefined;
  const playlist = doc.playlists.find((pl) => pl.id === ui.playlistId);
  return {
    presentationId: p?.id ?? null,
    title: p?.title ?? '',
    slides: p
      ? flatten(p).map((f) => ({ text: slideText(f.slide), group: f.group.name, color: f.group.color, enabled: f.slide.enabled }))
      : [],
    items: (playlist?.items ?? []).flatMap((it): Deck['items'] => {
      if (it.type === 'header') return [{ id: it.id, title: it.title, header: true, active: false }];
      if (it.type !== 'presentation') return [];
      const title = doc.presentations[it.presentationId]?.title;
      return title ? [{ id: it.id, title, header: false, active: it.id === ui.playlistItemId }] : [];
    }),
    macros: doc.macros.map((m) => ({ id: m.id, name: m.name, color: m.color })),
    scenes: doc.scenes.map((sc) => ({ id: sc.id, name: sc.name, color: sc.color })),
  };
}

const CLEAR_LAYERS = ['all', 'slide', 'media', 'video', 'props', 'messages', 'audio', 'announcements'] as const;
const TIMER_OPS = ['start', 'pause', 'reset', 'restart'] as const;

/**
 * Executes a command from a controller: the phone remote, the HTTP API or a
 * MIDI binding. Input can come from the network, so every field is checked.
 * Returns whether the command named something that exists.
 */
export function runRemoteCommand(input: unknown): boolean {
  const cmd = input as Partial<RemoteCommand> & Record<string, unknown>;
  const s = useApp.getState();
  switch (cmd?.name) {
    case 'next':
      s.next();
      return true;
    case 'prev':
      s.prev();
      return true;
    case 'clear': {
      const layer = CLEAR_LAYERS.find((l) => l === cmd.layer);
      if (layer) s.clear(layer);
      return !!layer;
    }
    case 'goto':
      if (s.ui.presentationId && Number.isInteger(cmd.index) && (cmd.index as number) >= 0) {
        s.goLive(s.ui.presentationId, cmd.index as number);
        return true;
      }
      return false;
    case 'open': {
      const playlist = s.doc.playlists.find((pl) => pl.id === s.ui.playlistId);
      const item = playlist?.items.find((it) => it.id === cmd.itemId);
      if (item?.type === 'presentation' && s.doc.presentations[item.presentationId]) {
        s.openPresentation(item.presentationId, item.id);
        return true;
      }
      return false;
    }
    case 'stageMessage':
      if (typeof cmd.text !== 'string') return false;
      s.setStageMessage(cmd.text.slice(0, 200));
      return true;
    case 'macro': {
      const macro = findByIdOrName(s.doc.macros, cmd.macro);
      if (macro) s.runMacro(macro.id);
      return !!macro;
    }
    case 'scene': {
      const scene = findByIdOrName(s.doc.scenes, cmd.scene);
      if (scene) s.triggerScene(scene.id);
      return !!scene;
    }
    case 'look': {
      const look = findByIdOrName(s.doc.looks, cmd.look);
      if (look && look.id !== s.doc.settings.lookId) s.edit((d) => void (d.settings.lookId = look.id));
      return !!look;
    }
    case 'timer': {
      const timer = findByIdOrName(s.doc.timers, cmd.timer);
      const op = TIMER_OPS.find((o) => o === cmd.op);
      if (!timer || !op) return false;
      s.runActions([{ id: 'cmd', type: 'timer', timerId: timer.id, op }]);
      return true;
    }
  }
  return false;
}

async function standaloneInfo(): Promise<ServerInfo | null> {
  if (!window.location.protocol.startsWith('http')) return null;
  try {
    const res = await fetch('api/info', { cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    const info = (await res.json()) as { app?: string; port: number; addresses: string[]; operator: string | null };
    if (info.app !== 'stagelight' || !info.operator) return null;
    return { running: true, port: info.port, token: info.operator, addresses: info.addresses, error: null };
  } catch {
    return null;
  }
}

/** Starts publishing to the network server (when there is one). Returns a stop function. */
export function startNetwork(): () => void {
  let stopped = false;
  let ws: WebSocket | null = null;
  let server: ServerInfo | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let deckTimer: ReturnType<typeof setTimeout> | null = null;
  let lastDeck = '';
  let lastConfig = '';
  const desktop = window.stagelight?.network ?? null;

  const base = () => {
    // Desktop: the server is on this machine. Standalone: it is where this page came from.
    return desktop ? `127.0.0.1:${server!.port}` : window.location.host;
  };
  const sendRaw = (msg: unknown) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };
  const sendState = () => sendRaw({ type: 'state', live: useApp.getState().live, sentAt: Date.now() });
  const sendConfig = (force = false) => {
    const { remote, pin } = useApp.getState().doc.settings.network;
    const raw = JSON.stringify({ type: 'config', remote, pin });
    if (force || raw !== lastConfig) {
      lastConfig = raw;
      sendRaw(JSON.parse(raw));
    }
  };
  const sendDeck = (force = false) => {
    const deck = buildDeck();
    const raw = JSON.stringify(deck);
    if (force || raw !== lastDeck) {
      lastDeck = raw;
      sendRaw({ type: 'deck', deck });
    }
  };

  const upload = async (id: string) => {
    if (!server?.token) return;
    try {
      const blob = await getBlob(id);
      if (!blob) return;
      const scheme = desktop ? 'http:' : window.location.protocol;
      await fetch(`${scheme}//${base()}/api/media/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${server.token}`, 'Content-Type': blob.type || 'application/octet-stream' },
        body: blob,
      });
    } catch (err) {
      console.warn('Media upload to the network server failed', err);
    }
  };

  const disconnect = () => {
    if (retry) clearTimeout(retry);
    retry = null;
    const old = ws;
    ws = null;
    old?.close();
    hostGone();
    useNet.setState({ clients: {}, remotes: 0 });
  };

  const connect = () => {
    if (stopped || !server?.running || !server.token) return;
    const proto = !desktop && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const sock = new WebSocket(`${proto}//${base()}/live?role=operator&token=${encodeURIComponent(server.token)}`);
    ws = sock;
    sock.onopen = () => {
      sendConfig(true);
      sendState();
      sendDeck(true);
    };
    sock.onmessage = (e) => {
      let msg: { type?: string; counts?: Record<string, number>; remotes?: number; id?: string; cmd?: unknown; reply?: string; from?: string; data?: unknown };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (msg.type === 'clients') useNet.setState({ clients: msg.counts ?? {}, remotes: msg.remotes ?? 0 });
      else if (msg.type === 'need-media' && typeof msg.id === 'string') void upload(msg.id);
      else if (msg.type === 'cmd') {
        const ok = runRemoteCommand(msg.cmd);
        // The HTTP API waits to hear whether the command meant anything.
        if (typeof msg.reply === 'string') sendRaw({ type: 'cmd-result', reply: msg.reply, ok });
      }
      else if (msg.type === 'rtc' && typeof msg.from === 'string') {
        const to = msg.from;
        void hostSignal(to, msg.data, (data) => sendRaw({ type: 'rtc', to, data }));
      } else if (msg.type === 'rtc-gone' && typeof msg.from === 'string') hostGone(msg.from);
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      hostGone();
      useNet.setState({ clients: {}, remotes: 0 });
      if (!stopped && server?.running) retry = setTimeout(connect, 1500);
    };
    sock.onerror = () => sock.close();
  };

  const apply = (info: ServerInfo, mode: NetStatus['mode']) => {
    const changed = !server || server.running !== info.running || server.port !== info.port || server.token !== info.token;
    server = info;
    useNet.setState({ mode, running: info.running, port: info.port, addresses: info.addresses, error: info.error });
    if (changed) {
      disconnect();
      connect();
    }
  };

  // Desktop: (re)start the hosted server whenever the setting changes.
  let lastWanted = '';
  const syncDesktop = async () => {
    if (!desktop) return;
    const { enabled, port } = useApp.getState().doc.settings.network;
    const wanted = `${enabled}:${port}`;
    if (wanted === lastWanted) return;
    lastWanted = wanted;
    try {
      const info = await desktop.set({ enabled, port });
      if (!stopped && wanted === lastWanted) apply(info, 'desktop');
    } catch (err) {
      useNet.setState({ mode: 'desktop', running: false, error: (err as Error).message });
    }
  };

  if (desktop) {
    useNet.setState({ mode: 'desktop' });
    void syncDesktop();
  } else {
    void standaloneInfo().then((info) => {
      if (info && !stopped) apply(info, 'standalone');
    });
  }

  let lastLive = useApp.getState().live;
  const unsub = useApp.subscribe((s) => {
    if (desktop) void syncDesktop();
    if (s.live !== lastLive) {
      lastLive = s.live;
      sendState();
    }
    sendConfig();
    // The deck is derived from a lot of state; rebuild it at most a few times a second.
    deckTimer ??= setTimeout(() => {
      deckTimer = null;
      sendDeck();
    }, 150);
  });

  return () => {
    stopped = true;
    unsub();
    if (deckTimer) clearTimeout(deckTimer);
    disconnect();
  };
}
