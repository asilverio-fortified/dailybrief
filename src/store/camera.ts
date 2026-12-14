// Cameras and capture devices on this computer. Every window that shows an
// input opens the device itself (browsers let windows of one app share a
// camera), so nothing has to be passed between windows. Within a window an
// open device is shared by everything that shows it.
import { useEffect, useState } from 'react';

interface Entry {
  promise: Promise<MediaStream>;
  stream: MediaStream | null;
  refs: number;
  closing: ReturnType<typeof setTimeout> | null;
}

const entries = new Map<string, Entry>();

/** Cameras need a secure page: the desktop app, or the operator opened on this computer (localhost). */
export function camerasAvailable(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

export function cameraError(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access was not allowed';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Not connected';
  if (name === 'NotReadableError' || name === 'AbortError') return 'In use by another program';
  if (name === 'Unavailable') return 'Cameras need the desktop app, or the operator open on this computer';
  return 'Could not open the camera';
}

/** Camera names end in a USB id nobody needs to read, e.g. "HD Webcam (046d:0825)". */
export const cameraLabel = (label: string) => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim();

async function open(deviceId: string, label: string): Promise<MediaStream> {
  if (!camerasAvailable()) throw Object.assign(new Error('unavailable'), { name: 'Unavailable' });
  const ask = (id: string) =>
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(id ? { deviceId: { exact: id } } : {}),
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30 },
      },
    });
  try {
    return await ask(deviceId);
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (!deviceId || !label || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw err;
    // A device's id belongs to one browser profile and changes when its site data is cleared
    // (and between private windows). Its name does not, so find the device by name instead.
    const devices = await navigator.mediaDevices.enumerateDevices();
    const match = devices.find((d) => d.kind === 'videoinput' && d.deviceId && cameraLabel(d.label) === label);
    if (!match) throw err;
    return ask(match.deviceId);
  }
}

/** Opens a device (or joins whoever already has it open here). Call `release` when done. */
export function acquireCamera(deviceId: string, label = ''): { stream: Promise<MediaStream>; release: () => void } {
  let entry = entries.get(deviceId);
  if (!entry) {
    const created: Entry = { promise: open(deviceId, label), stream: null, refs: 0, closing: null };
    const forget = () => {
      if (entries.get(deviceId) === created) entries.delete(deviceId);
    };
    created.promise.then((stream) => {
      created.stream = stream;
      // Unplugged: forget it, so the next attempt opens the device afresh.
      stream.getVideoTracks()[0]?.addEventListener('ended', forget);
    }, forget);
    entries.set(deviceId, created);
    entry = created;
  }
  const held = entry;
  held.refs++;
  if (held.closing) {
    clearTimeout(held.closing);
    held.closing = null;
  }
  let released = false;
  return {
    stream: held.promise,
    release: () => {
      if (released) return;
      released = true;
      held.refs--;
      if (held.refs > 0) return;
      // Hold on briefly: a cross-fade or a change of tab lets go and asks again at once.
      held.closing = setTimeout(() => {
        if (held.refs > 0) return;
        held.stream?.getTracks().forEach((t) => t.stop());
        if (entries.get(deviceId) === held) entries.delete(deviceId);
      }, 1500);
    },
  };
}

export interface CameraState {
  stream: MediaStream | null;
  /** Why there is no picture, in words for the operator; null while opening or showing. */
  error: string | null;
}

/** A live stream from a device for as long as the component is mounted; retries while it is missing. */
export function useCamera(deviceId: string | null | undefined, label = ''): CameraState {
  const [state, setState] = useState<CameraState>({ stream: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (deviceId === null || deviceId === undefined) {
      setState({ stream: null, error: null });
      return;
    }
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const again = () => {
      retry = setTimeout(() => alive && setAttempt((n) => n + 1), 3000);
    };
    const held = acquireCamera(deviceId, label);
    held.stream.then(
      (stream) => {
        if (!alive) return;
        setState({ stream, error: null });
        stream.getVideoTracks()[0]?.addEventListener('ended', () => {
          if (!alive) return;
          setState({ stream: null, error: 'Not connected' });
          again();
        });
      },
      (err) => {
        if (!alive) return;
        setState({ stream: null, error: cameraError(err) });
        // A device that is plugged back in, or permission given later, is picked up by itself.
        if ((err as { name?: string }).name !== 'Unavailable') again();
      },
    );
    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
      held.release();
    };
  }, [deviceId, label, attempt]);

  return state;
}

export interface CameraDevice {
  deviceId: string;
  label: string;
}

/**
 * The cameras on this computer. Browsers hide their names until the user has
 * allowed camera access once; `ask` requests that when names are missing.
 */
export async function listCameras(ask = false): Promise<CameraDevice[]> {
  if (!camerasAvailable()) return [];
  const videoInputs = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  let devices = await videoInputs();
  if (ask && !devices.some((d) => d.label)) {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    stream.getTracks().forEach((t) => t.stop());
    devices = await videoInputs();
  }
  return devices.filter((d) => d.deviceId).map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }));
}
