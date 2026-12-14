import { useEffect, useRef, useState } from 'react';
import type { VideoInput } from '../types';
import { useCamera } from '../store/camera';
import { isNetworkOutput } from '../store/mediaStore';
import { watchRemoteInput } from '../store/videoLink';

/** The input's stream: straight from the device on this computer, or sent by the operator to other devices. */
function useInputStream(input: VideoInput): { stream: MediaStream | null; error: string | null } {
  const remote = isNetworkOutput();
  const local = useCamera(remote ? null : input.deviceId, input.deviceLabel);
  const [sent, setSent] = useState<MediaStream | null>(null);
  useEffect(() => {
    if (!remote) return;
    return watchRemoteInput(input.id, setSent);
  }, [remote, input.id]);
  return remote ? { stream: sent, error: null } : local;
}

/**
 * A live camera filling its box. `status` shows why there is no picture —
 * wanted in the operator's window, never on a screen the room can see.
 */
export function VideoInputView({ input, status = false }: { input: VideoInput; status?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const { stream, error } = useInputStream(input);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) void el.play().catch(() => {});
  }, [stream]);

  return (
    <div className="media-fill video-input" data-input={input.id} data-state={stream ? 'live' : error ? 'error' : 'opening'}>
      <video
        ref={ref}
        autoPlay
        muted
        playsInline
        style={{ objectFit: input.fit, transform: input.mirror ? 'scaleX(-1)' : undefined, visibility: stream ? 'visible' : 'hidden' }}
      />
      {status && !stream && <div className="video-input-status">{error ?? 'Opening…'}</div>}
    </div>
  );
}
