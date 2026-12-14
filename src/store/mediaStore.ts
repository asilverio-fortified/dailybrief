// Media files live in IndexedDB as blobs keyed by media id, so every window of
// the app (operator + outputs) can read them without going through the network.
import { createStore, del, get, set } from 'idb-keyval';
import { useEffect, useState } from 'react';
import type { ID, MediaItem } from '../types';
import { uid } from '../lib/util';

const blobs = createStore('stagelight-media', 'blobs');

export const putBlob = (id: ID, blob: Blob) => set(id, blob, blobs);
export const deleteBlob = (id: ID) => {
  urlCache.delete(id);
  return del(id, blobs);
};

export const getBlob = (id: ID) => get<Blob>(id, blobs);

const urlCache = new Map<ID, Promise<string | null>>();
let networkMedia = false;

/**
 * Outputs on other devices have no local media store; they fetch files from
 * the network server, which pulls them from the operator on first use.
 */
export function setNetworkMediaMode(on: boolean): void {
  networkMedia = on;
}

/** True in an output served to another device: it has no local media store and no access to the operator's cameras. */
export const isNetworkOutput = (): boolean => networkMedia;

/** URL for a media item: an object URL for the stored blob, or a server URL on network outputs. */
export function mediaUrl(id: ID): Promise<string | null> {
  if (networkMedia) return Promise.resolve(`/media/${encodeURIComponent(id)}`);
  let p = urlCache.get(id);
  if (!p) {
    p = get<Blob>(id, blobs)
      .then((blob) => (blob ? URL.createObjectURL(blob) : null))
      .catch(() => null);
    urlCache.set(id, p);
  }
  return p;
}

export function useMediaUrl(id: ID | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (id) mediaUrl(id).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [id]);
  return url;
}

function canvasThumb(source: CanvasImageSource, sw: number, sh: number): string {
  const w = 320;
  const h = Math.max(1, Math.round((sh / sw) * w)) || 180;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.72);
}

function imageThumb(url: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(canvasThumb(img, img.naturalWidth, img.naturalHeight));
    img.onerror = () => resolve(undefined);
    img.src = url;
  });
}

function videoThumb(url: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const done = (v?: string) => {
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => done(undefined), 5000);
    video.muted = true;
    video.preload = 'auto';
    video.onloadeddata = () => {
      video.currentTime = Math.min(1, (video.duration || 2) / 2);
    };
    video.onseeked = () => {
      try {
        done(canvasThumb(video, video.videoWidth, video.videoHeight));
      } catch {
        done(undefined);
      }
    };
    video.onerror = () => done(undefined);
    video.src = url;
  });
}

function mediaDuration(url: string, kind: 'video' | 'audio'): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    const done = (v?: number) => {
      clearTimeout(timer);
      resolve(v && Number.isFinite(v) && v > 0 ? v : undefined);
    };
    const timer = setTimeout(() => done(undefined), 5000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => done(el.duration);
    el.onerror = () => done(undefined);
    el.src = url;
  });
}

/** Stores a user-selected file and returns its library entry (null if unsupported). */
export async function importMediaFile(file: File): Promise<MediaItem | null> {
  const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : null;
  if (!kind) return null;
  const id = uid();
  await putBlob(id, file);
  const url = URL.createObjectURL(file);
  urlCache.set(id, Promise.resolve(url));
  const thumb = kind === 'image' ? await imageThumb(url) : kind === 'video' ? await videoThumb(url) : undefined;
  const duration = kind === 'image' ? undefined : await mediaDuration(url, kind);
  return {
    id,
    name: file.name.replace(/\.[^.]+$/, ''),
    kind,
    mime: file.type,
    thumb,
    fit: 'cover',
    // Videos come in as silent looping backgrounds; audio plays once, out loud.
    loop: kind !== 'audio',
    muted: kind !== 'audio',
    ...(duration ? { duration } : {}),
  };
}
