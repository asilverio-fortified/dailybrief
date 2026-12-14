// Audio playlists: which track comes next, and how tracks hand over.
import type { AudioPlaylist, Doc, MediaItem } from '../types';
import { clipLength } from './playback';
import { uid } from './util';

export const CROSSFADES = [0, 1, 2, 3, 5, 8, 12];

export function newAudioPlaylist(doc: Doc, name?: string): AudioPlaylist {
  return { id: uid(), name: name ?? `Playlist ${doc.audioPlaylists.length + 1}`, trackIds: [], shuffle: false, loop: true, crossfade: 3 };
}

/** The tracks of a playlist that still exist, in its own order. */
export function playlistTracks(playlist: AudioPlaylist, media: MediaItem[]): MediaItem[] {
  const byId = new Map(media.filter((m) => m.kind === 'audio').map((m) => [m.id, m]));
  return playlist.trackIds.map((id) => byId.get(id)).filter((m): m is MediaItem => !!m);
}

/** Fisher–Yates; `random` is injectable so tests can pin the order. */
export function shuffled<T>(list: T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The order a playlist will play in: its own order, or mixed once per pass
 * when it shuffles. `first` puts a chosen track at the front of a shuffle;
 * `notFirst` keeps a new pass from opening with the track that just ended.
 */
export function playOrder(
  playlist: AudioPlaylist,
  media: MediaItem[],
  opts: { first?: string; notFirst?: string; random?: () => number } = {},
): string[] {
  const ids = playlistTracks(playlist, media).map((m) => m.id);
  if (!playlist.shuffle) return ids;
  const order = shuffled(ids, opts.random);
  if (opts.first) {
    const at = order.indexOf(opts.first);
    if (at > 0) [order[0], order[at]] = [order[at], order[0]];
  } else if (opts.notFirst && order.length > 1 && order[0] === opts.notFirst) {
    [order[0], order[1]] = [order[1], order[0]];
  }
  return order;
}

export interface PlaylistSpot {
  order: string[];
  index: number;
}

/**
 * Where a playlist goes from the track that is playing. Follows edits made
 * to the playlist while it plays (tracks added, removed, reordered). Null
 * means there is nothing further: the playlist is over.
 */
export function stepPlaylist(
  at: PlaylistSpot,
  currentId: string,
  playlist: AudioPlaylist,
  media: MediaItem[],
  dir: 1 | -1,
  random?: () => number,
): PlaylistSpot | null {
  const ids = playlistTracks(playlist, media).map((m) => m.id);
  if (!ids.length) return null;
  const order = playlist.shuffle
    ? [...at.order.filter((id) => ids.includes(id)), ...ids.filter((id) => !at.order.includes(id))]
    : ids;
  let here = order[at.index] === currentId ? at.index : order.indexOf(currentId);
  // The playing track was taken out of the list: "next" is whatever now sits in its place.
  if (here < 0) here = Math.min(at.index, order.length) - (dir > 0 ? 1 : 0);
  const index = here + dir;
  if (index < 0) return { order, index: playlist.loop ? order.length - 1 : 0 };
  if (index >= order.length) {
    if (!playlist.loop) return null;
    return { order: playlist.shuffle ? playOrder(playlist, media, { notFirst: currentId, random }) : order, index: 0 };
  }
  return { order, index };
}

/** How long two tracks overlap: the playlist's crossfade, but never more than half of the shorter one. */
export function overlapSeconds(crossfade: number, ending: MediaItem, next?: MediaItem): number {
  let s = Math.max(0, crossfade || 0);
  for (const item of [ending, next]) {
    const len = item && clipLength(item);
    if (len) s = Math.min(s, len / 2);
  }
  return s;
}

/** Equal-power fade curve: `t` 0→1 gives a gain that keeps two crossing tracks at an even loudness. */
export const fadeGain = (t: number): number => Math.sin((Math.min(1, Math.max(0, t)) * Math.PI) / 2);
