import { beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '../store';
import { seedDoc } from '../seed';
import { describeAction } from '../../lib/actions';
import { flatten } from '../../lib/presentation';
import type { MediaItem } from '../../types';

const app = () => useApp.getState();
const track = (id: string, duration = 180, patch: Partial<MediaItem> = {}): MediaItem =>
  ({ id, name: `Track ${id}`, kind: 'audio', fit: 'cover', loop: false, muted: false, duration, ...patch }) as MediaItem;
const audio = () => app().live.audio;
/** Moves a playback's anchor back, as if that much time had passed. */
const elapse = (seconds: number) =>
  useApp.setState((s) => {
    if (s.live.audio) s.live.audio.playback.at -= seconds * 1000;
  });

describe('audio playlists in the store', () => {
  beforeEach(() => {
    app().replaceDoc(seedDoc());
    app().edit((d) => {
      d.media.push(track('a'), track('b', 120, { loop: true }), track('c', 6));
      d.audioPlaylists.push({ id: 'walk-in', name: 'Walk-in', trackIds: ['a', 'b', 'c'], shuffle: false, loop: false, crossfade: 4 });
    });
  });

  it('starts from the top, or from a chosen track', () => {
    app().playAudioPlaylist('walk-in');
    expect(audio()).toMatchObject({ item: { id: 'a' }, fadeIn: 0, playlist: { id: 'walk-in', name: 'Walk-in', order: ['a', 'b', 'c'], index: 0 } });
    app().playAudioPlaylist('walk-in', 'b');
    expect(audio()!.playlist!.index).toBe(1);
    // In a playlist a track plays once, whatever its own loop setting; over playing music it fades in.
    expect(audio()!.item.loop).toBe(false);
    expect(audio()!.fadeIn).toBe(1.5);
    app().playAudioPlaylist('nope');
    expect(audio()!.item.id).toBe('b');
  });

  it('hands over at the end of a track with the playlist crossfade', () => {
    app().playAudioPlaylist('walk-in');
    app().audioStep(1, true);
    expect(audio()).toMatchObject({ item: { id: 'b' }, fadeIn: 4, playlist: { index: 1 } });
    app().audioStep(1, true);
    // Into a 6-second track, the overlap is held to half of it.
    expect(audio()).toMatchObject({ item: { id: 'c' }, fadeIn: 3, playlist: { index: 2 } });
    // After the last track a playlist that does not repeat is over.
    app().audioStep(1, true);
    expect(audio()).toBeNull();
  });

  it('starts over when it repeats', () => {
    app().edit((d) => void (d.audioPlaylists[0].loop = true));
    app().playAudioPlaylist('walk-in', 'c');
    app().audioStep(1, true);
    expect(audio()).toMatchObject({ item: { id: 'a' }, playlist: { index: 0 } });
  });

  it('Next and Previous by hand use the general fade; Previous restarts a track that is under way', () => {
    app().playAudioPlaylist('walk-in', 'b');
    app().audioStep(1);
    expect(audio()).toMatchObject({ item: { id: 'c' }, fadeIn: 1.5 });
    app().audioStep(-1);
    expect(audio()!.item.id).toBe('b');
    elapse(20);
    const key = audio()!.key;
    app().audioStep(-1);
    expect(audio()!.key).toBe(key);
    expect(audio()!.playback.offset).toBe(0);
    app().audioStep(-1);
    expect(audio()!.item.id).toBe('a');
  });

  it('lines up the next track without starting it while paused', () => {
    app().playAudioPlaylist('walk-in');
    app().transport('audio', { type: 'pause' });
    app().audioStep(1);
    expect(audio()).toMatchObject({ item: { id: 'b' }, fadeIn: 0, playback: { playing: false, offset: 0 } });
  });

  it('follows the playlist being renamed, edited or deleted while it plays', () => {
    app().playAudioPlaylist('walk-in');
    app().edit((d) => void (d.audioPlaylists[0].name = 'Before the service'));
    expect(audio()!.playlist!.name).toBe('Before the service');
    app().edit((d) => void (d.audioPlaylists[0].trackIds = ['a', 'c']));
    app().audioStep(1, true);
    expect(audio()!.item.id).toBe('c');
    // Settings changed on the playing track apply, but it still plays once.
    app().edit((d) => void Object.assign(d.media.find((m) => m.id === 'c')!, { volume: 0.4, loop: true }));
    expect(audio()!.item).toMatchObject({ volume: 0.4, loop: false });
    const key = audio()!.key;
    app().edit((d) => void (d.audioPlaylists = []));
    expect(audio()).toMatchObject({ key, item: { id: 'c' } });
    expect(audio()!.playlist).toBeUndefined();
  });

  it('a single track crosses over what is playing, and starts at once over silence', () => {
    app().triggerAudio('a');
    expect(audio()!.fadeIn).toBe(0);
    expect(audio()!.playlist).toBeUndefined();
    app().triggerAudio('b');
    expect(audio()!.fadeIn).toBe(1.5);
    expect(audio()!.item.loop).toBe(true);
    app().transport('audio', { type: 'pause' });
    app().triggerAudio('a');
    expect(audio()!.fadeIn).toBe(0);
  });

  it('can be started by a macro or a slide, and a slide does not restart it', () => {
    const action = { id: '1', type: 'audioPlaylist' as const, playlistId: 'walk-in' };
    expect(describeAction(action, app().doc)).toBe('Audio playlist: Walk-in');
    expect(describeAction({ ...action, playlistId: 'gone' }, app().doc)).toBeNull();
    app().runActions([action]);
    expect(audio()!.playlist!.id).toBe('walk-in');
    app().audioStep(1);
    const key = audio()!.key;
    app().runActions([action], 'slide');
    expect(audio()!.key).toBe(key);
    app().runActions([action]);
    expect(audio()).toMatchObject({ item: { id: 'a' } });
    expect(audio()!.key).not.toBe(key);
  });
});

describe('trimmed clips in the store', () => {
  beforeEach(() => {
    app().replaceDoc(seedDoc());
    app().edit((d) => void d.media.push(track('a', 60, { inPoint: 10, outPoint: 25 })));
    app().triggerAudio('a');
  });

  it('the transport works within the clip', () => {
    app().transport('audio', { type: 'seek', time: 99 });
    expect(audio()!.playback.offset).toBe(15);
    app().transport('audio', { type: 'seek', time: 5 });
    expect(audio()!.playback.offset).toBe(5);
    // Played from its end, a clip starts over.
    elapse(60);
    app().transport('audio', { type: 'toggle' });
    expect(audio()!.playback).toMatchObject({ playing: true, offset: 0 });
  });

  it('follows the points being moved while it plays', () => {
    app().edit((d) => void Object.assign(d.media.find((m) => m.id === 'a')!, { inPoint: 20, outPoint: 30 }));
    expect(audio()!.item).toMatchObject({ inPoint: 20, outPoint: 30 });
    app().transport('audio', { type: 'seek', time: 99 });
    expect(audio()!.playback.offset).toBe(10);
  });

  it('leaves untimed slides and other layers alone', () => {
    const p = Object.values(app().doc.presentations).find((x) => flatten(x).length > 1)!;
    app().goLive(p.id, 0);
    app().clear('audio');
    expect(audio()).toBeNull();
    expect(app().live.slide).not.toBeNull();
  });
});
