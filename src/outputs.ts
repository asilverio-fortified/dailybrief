// Opening and closing output windows. In a browser these are pop-up windows the
// operator drags to a projector and makes fullscreen; in the desktop shell the
// main process places them fullscreen on the configured display.
import type { ScreenKind } from './store/sync';

export interface DisplayInfo {
  id: number;
  label: string;
  width: number;
  height: number;
  primary: boolean;
}

interface DesktopBridge {
  isDesktop: true;
  getDisplays: () => Promise<DisplayInfo[]>;
}

declare global {
  interface Window {
    stagelight?: DesktopBridge;
  }
}

export const isDesktop = (): boolean => !!window.stagelight?.isDesktop;

export async function listDisplays(): Promise<DisplayInfo[]> {
  return window.stagelight ? window.stagelight.getDisplays() : [];
}

const wins: Partial<Record<ScreenKind, Window | null>> = {};

export function outputUrl(screen: ScreenKind, displayId: number | null = null): string {
  const url = new URL(window.location.href);
  url.hash = '';
  url.search = `?view=${screen}${displayId !== null ? `&display=${displayId}` : ''}`;
  return url.toString();
}

export function openOutput(screen: ScreenKind, displayId: number | null = null): boolean {
  const existing = wins[screen];
  if (existing && !existing.closed) {
    existing.focus();
    return true;
  }
  const w = window.open(outputUrl(screen, displayId), `stagelight-${screen}`, 'popup=yes,width=1280,height=720');
  wins[screen] = w;
  return !!w;
}

export function closeOutput(screen: ScreenKind): void {
  const w = wins[screen];
  if (w && !w.closed) w.close();
  wins[screen] = null;
  // Windows opened before a reload are no longer reachable by handle; ask them to close.
  const ch = new BroadcastChannel('stagelight-live-v1');
  ch.postMessage({ type: 'close', screen });
  ch.close();
}
