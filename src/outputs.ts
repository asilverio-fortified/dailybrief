// Opening and closing output windows. In a browser these are pop-up windows the
// operator drags to a projector and makes fullscreen; in the desktop shell the
// main process places them fullscreen on the configured display.
import type { Screen } from './types';
import { requestClose } from './store/sync';

export interface DisplayInfo {
  id: number;
  label: string;
  width: number;
  height: number;
  primary: boolean;
}

export interface DesktopNetworkInfo {
  running: boolean;
  port: number | null;
  token: string | null;
  addresses: string[];
  error: string | null;
}

interface DesktopBridge {
  isDesktop: true;
  getDisplays: () => Promise<DisplayInfo[]>;
  network: {
    /** Starts, restarts or stops the network server to match the settings. */
    set: (opts: { enabled: boolean; port: number }) => Promise<DesktopNetworkInfo>;
  };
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

const wins: Record<string, Window | null> = {};

export function outputUrl(screen: Pick<Screen, 'id' | 'display'>): string {
  const url = new URL(window.location.href);
  url.hash = '';
  // Served from the network server the operator page may sit at "/"; outputs
  // opened locally always use the query form so they share this window's storage.
  const params = new URLSearchParams({ view: 'output', screen: screen.id });
  if (screen.display !== null) params.set('display', String(screen.display));
  url.search = `?${params}`;
  return url.toString();
}

export function openOutput(screen: Screen): boolean {
  const existing = wins[screen.id];
  if (existing && !existing.closed) {
    existing.focus();
    return true;
  }
  const w = window.open(outputUrl(screen), `stagelight-${screen.id}`, 'popup=yes,width=1280,height=720');
  wins[screen.id] = w;
  return !!w;
}

export function closeOutput(screenId: string): void {
  const w = wins[screenId];
  if (w && !w.closed) w.close();
  wins[screenId] = null;
  // Windows opened before a reload are no longer reachable by handle; ask them to close.
  requestClose(screenId);
}
