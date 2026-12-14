// Carries a video input to outputs on other devices. Those devices cannot open
// the operator's camera, so the operator's window sends them the picture
// peer-to-peer (WebRTC), with the network server passing the few set-up
// messages between the two. No relay servers are used: this is for one local
// network, like everything else the network server does.
import type { LiveState } from '../types';
import { acquireCamera } from './camera';
import { useApp } from './store';

export type VideoSignal =
  | { kind: 'want'; session: string; inputId: string }
  | { kind: 'offer' | 'answer'; session: string; sdp: string }
  | { kind: 'ice'; session: string; candidate: RTCIceCandidateInit }
  | { kind: 'unavailable'; session: string }
  | { kind: 'stop'; session: string };

const isSignal = (d: unknown): d is VideoSignal =>
  !!d && typeof d === 'object' && typeof (d as VideoSignal).kind === 'string' && typeof (d as VideoSignal).session === 'string';

// ---------------------------------------------------------------- viewer ----

type Send = (signal: VideoSignal) => void;

interface Watcher {
  session: string;
  handle: (signal: VideoSignal) => void;
  restart: () => void;
}

let viewerSend: Send | null = null;
const watchers = new Set<Watcher>();

/** Output side: the connection to the server came up (with a way to send) or went down (null). */
export function setViewerLink(send: Send | null): void {
  viewerSend = send;
  if (send) for (const w of watchers) w.restart();
}

/** Output side: a set-up message from the operator arrived. */
export function viewerSignal(data: unknown): void {
  if (!isSignal(data)) return;
  for (const w of watchers) if (w.session === data.session) w.handle(data);
}

/** Output side: receive an input's picture from the operator. Returns a stop function. */
export function watchRemoteInput(inputId: string, onStream: (stream: MediaStream | null) => void): () => void {
  let pc: RTCPeerConnection | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let pending: RTCIceCandidateInit[] = [];

  const close = () => {
    if (pc) {
      pc.ontrack = pc.onicecandidate = pc.onconnectionstatechange = null;
      pc.close();
      pc = null;
    }
    pending = [];
  };
  const later = () => {
    if (stopped || retry) return;
    retry = setTimeout(() => {
      retry = null;
      watcher.restart();
    }, 2000);
  };

  const watcher: Watcher = {
    session: '',
    restart: () => {
      if (stopped) return;
      if (watcher.session) viewerSend?.({ kind: 'stop', session: watcher.session });
      close();
      onStream(null);
      watcher.session = Math.random().toString(36).slice(2);
      viewerSend?.({ kind: 'want', session: watcher.session, inputId });
    },
    handle: (signal) => {
      const session = watcher.session;
      if (signal.kind === 'unavailable') return later();
      if (signal.kind === 'offer') {
        close();
        const conn = new RTCPeerConnection();
        pc = conn;
        conn.ontrack = (e) => onStream(e.streams[0] ?? new MediaStream([e.track]));
        conn.onicecandidate = (e) => e.candidate && viewerSend?.({ kind: 'ice', session, candidate: e.candidate.toJSON() });
        conn.onconnectionstatechange = () => {
          if (conn.connectionState === 'failed' || conn.connectionState === 'closed') {
            onStream(null);
            later();
          }
        };
        void (async () => {
          try {
            await conn.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
            for (const c of pending.splice(0)) await conn.addIceCandidate(c).catch(() => {});
            const answer = await conn.createAnswer();
            await conn.setLocalDescription(answer);
            viewerSend?.({ kind: 'answer', session, sdp: answer.sdp ?? '' });
          } catch {
            if (pc === conn) later();
          }
        })();
      } else if (signal.kind === 'ice') {
        if (pc?.remoteDescription) void pc.addIceCandidate(signal.candidate).catch(() => {});
        else pending.push(signal.candidate);
      }
    },
  };

  watchers.add(watcher);
  watcher.restart();
  return () => {
    stopped = true;
    watchers.delete(watcher);
    if (retry) clearTimeout(retry);
    if (watcher.session) viewerSend?.({ kind: 'stop', session: watcher.session });
    close();
  };
}

// ------------------------------------------------------------------ host ----

interface Peer {
  pc: RTCPeerConnection;
  inputId: string;
  release: () => void;
}

const peers = new Map<string, Peer>();
const peerKey = (from: string, session: string) => `${from}:${session}`;

/** An input is only sent while it is actually on a screen: live, or part of a stage layout in use. */
export function inputInUse(live: LiveState, inputId: string): boolean {
  if (live.video?.input.id === inputId) return true;
  return Object.values(live.screens).some((s) => s.stageLayout?.elements.some((e) => e.kind === 'input' && e.inputId === inputId));
}

function drop(key: string): void {
  const peer = peers.get(key);
  if (!peer) return;
  peers.delete(key);
  peer.pc.onicecandidate = null;
  peer.pc.close();
  peer.release();
}

let enforcing = false;

/** Stops sending an input the moment it leaves the screens, whether or not the receiver lets go. */
function enforceUse(): void {
  if (enforcing) return;
  enforcing = true;
  useApp.subscribe((state, before) => {
    if (state.live === before.live || !peers.size) return;
    for (const [key, peer] of [...peers]) if (!inputInUse(state.live, peer.inputId)) drop(key);
  });
}

/** Operator side: a set-up message from the output `from` arrived. `reply` sends one back to it. */
export async function hostSignal(from: string, data: unknown, reply: Send): Promise<void> {
  if (!isSignal(data)) return;
  const key = peerKey(from, data.session);
  if (data.kind === 'stop') return drop(key);
  if (data.kind === 'want') {
    drop(key);
    const { doc, live } = useApp.getState();
    const input = doc.videoInputs.find((v) => v.id === data.inputId);
    if (!input || !inputInUse(live, input.id) || peers.size >= 16) return reply({ kind: 'unavailable', session: data.session });
    const held = acquireCamera(input.deviceId, input.deviceLabel);
    try {
      const stream = await held.stream;
      if (!inputInUse(useApp.getState().live, input.id)) throw new Error('no longer on screen');
      const pc = new RTCPeerConnection();
      peers.set(key, { pc, inputId: input.id, release: held.release });
      enforceUse();
      for (const track of stream.getVideoTracks()) {
        const sender = pc.addTrack(track, stream);
        // A local network has room for a good picture; the default is tuned for the internet.
        const params = sender.getParameters();
        if (params.encodings?.[0]) {
          params.encodings[0].maxBitrate = 8_000_000;
          void sender.setParameters(params).catch(() => {});
        }
      }
      pc.onicecandidate = (e) => e.candidate && reply({ kind: 'ice', session: data.session, candidate: e.candidate.toJSON() });
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(key);
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      reply({ kind: 'offer', session: data.session, sdp: offer.sdp ?? '' });
    } catch {
      if (peers.has(key)) drop(key);
      else held.release();
      reply({ kind: 'unavailable', session: data.session });
    }
    return;
  }
  const peer = peers.get(key);
  if (!peer) return;
  if (data.kind === 'answer') await peer.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp }).catch(() => drop(key));
  else if (data.kind === 'ice') await peer.pc.addIceCandidate(data.candidate).catch(() => {});
}

/** Operator side: an output went away (or, with no id, the server connection dropped). */
export function hostGone(from?: string): void {
  for (const key of [...peers.keys()]) {
    if (from === undefined || key.startsWith(`${from}:`)) drop(key);
  }
}
