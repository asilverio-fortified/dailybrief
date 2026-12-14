import { beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '../store';
import { seedDoc } from '../seed';
import { runRemoteCommand } from '../network';
import { describeAction } from '../../lib/actions';
import { flatten } from '../../lib/presentation';
import { describeScene, liveTargets, mediaOn, mediaSlots, sceneFromLive, sceneIsLive } from '../../lib/scenes';
import { migrateDoc } from '../../lib/looks';
import type { MediaItem } from '../../types';

const app = () => useApp.getState();
const live = () => app().live;
const video = (id: string, patch: Partial<MediaItem> = {}): MediaItem =>
  ({ id, name: `Video ${id}`, kind: 'video', fit: 'cover', loop: true, muted: true, duration: 30, role: 'background', ...patch }) as MediaItem;
const shown = (screenId: string) => mediaOn(live(), screenId)?.item.id ?? null;

describe('media per screen', () => {
  beforeEach(() => {
    app().replaceDoc(seedDoc());
    app().edit((d) => void d.media.push(video('left'), video('right'), video('film', { role: 'foreground', loop: false, muted: false })));
  });

  it('a screen can be sent something different from the rest', () => {
    app().triggerMedia('bg-ocean');
    app().triggerMedia('left', false, 'sides');
    expect(shown('main')).toBe('bg-ocean');
    expect(shown('stream')).toBe('bg-ocean');
    expect(shown('sides')).toBe('left');
    expect(liveTargets(live(), 'left')).toEqual(['sides']);
    expect(liveTargets(live(), 'bg-ocean')).toEqual(['all']);
    // Changing what every screen shows leaves the screen with its own alone.
    app().triggerMedia('bg-ember');
    expect(shown('main')).toBe('bg-ember');
    expect(shown('sides')).toBe('left');
    // Taking its own away, it shows what the others show.
    app().clearMediaAt('screen:sides');
    expect(shown('sides')).toBe('bg-ember');
    // And the other way round: the shared item can go while a screen keeps its own.
    app().triggerMedia('right', false, 'main');
    app().clearMediaAt('media');
    expect(shown('main')).toBe('right');
    expect(shown('sides')).toBeNull();
  });

  it('only audience screens take media, and only media that is a picture', () => {
    app().triggerMedia('left', false, 'stage');
    app().triggerMedia('left', false, 'nowhere');
    expect(live().screenMedia).toEqual({});
    app().edit((d) => void d.media.push({ ...video('song'), kind: 'audio' }));
    app().triggerMedia('song', false, 'sides');
    expect(live().screenMedia).toEqual({});
  });

  it('each video has its own transport', () => {
    app().triggerMedia('left', false, 'main');
    app().triggerMedia('right', false, 'sides');
    expect(mediaSlots(live()).map((s) => s.target)).toEqual(['screen:main', 'screen:sides']);
    app().transport('screen:main', { type: 'pause' });
    expect(live().screenMedia.main.playback.playing).toBe(false);
    expect(live().screenMedia.sides.playback.playing).toBe(true);
    app().transport('screen:sides', { type: 'seek', time: 12 });
    expect(live().screenMedia.sides.playback.offset).toBe(12);
    expect(live().screenMedia.main.playback.offset).toBeLessThan(1);
  });

  it('a foreground video sent to one screen leaves the slide for the others', () => {
    const p = Object.values(app().doc.presentations).find((x) => x.category === 'song')!;
    app().goLive(p.id, 0);
    app().triggerMedia('film', false, 'sides');
    expect(live().slide).not.toBeNull();
    // Sent to every screen it has the room to itself, as before.
    app().triggerMedia('film');
    expect(live().slide).toBeNull();
  });

  it('clearing media clears every screen; settings changed on a playing item apply at once', () => {
    app().triggerMedia('bg-ocean');
    app().triggerMedia('left', false, 'sides');
    app().edit((d) => void (d.media.find((m) => m.id === 'left')!.fit = 'contain'));
    expect(live().screenMedia.sides.item.fit).toBe('contain');
    app().setMediaInfo('left', { duration: 44 });
    expect(live().screenMedia.sides.item.duration).toBe(44);
    app().clear('media');
    expect(live().media).toBeNull();
    expect(live().screenMedia).toEqual({});
  });

  it('a screen that is removed takes its own media with it', () => {
    app().triggerMedia('left', false, 'sides');
    app().edit((d) => void (d.screens = d.screens.filter((s) => s.id !== 'sides')));
    expect(live().screenMedia).toEqual({});
  });
});

describe('scenes', () => {
  beforeEach(() => {
    app().replaceDoc(seedDoc());
    app().edit((d) => {
      d.media.push(video('left'), video('right'), video('centre'));
      d.scenes.push({ id: 'triple', name: 'Triple wide', color: '#fff', all: 'centre', screens: { main: 'left', sides: 'right' } });
    });
  });

  it('takes the whole media layer live at once, with every video starting together', () => {
    app().triggerScene('triple');
    expect(shown('main')).toBe('left');
    expect(shown('sides')).toBe('right');
    expect(shown('stream')).toBe('centre');
    const starts = mediaSlots(live()).map((s) => s.media.playback.at);
    expect(new Set(starts).size).toBe(1);
    expect(sceneIsLive(app().doc.scenes.find((s) => s.id === 'triple')!, app().doc, live())).toBe(true);
  });

  it('replaces what was there, and leaves alone what is already right', () => {
    app().triggerScene('triple');
    const before = live();
    app().triggerScene('scene-walk-in');
    expect(shown('main')).toBe('bg-ocean');
    expect(shown('sides')).toBe('bg-violet');
    expect(live().screenMedia.main).toBeUndefined();
    // Worship changes the room; the same scene again restarts nothing.
    const walkIn = live();
    app().triggerScene('scene-walk-in');
    expect(live().media).toBe(walkIn.media);
    expect(live().screenMedia.sides).toBe(walkIn.screenMedia.sides);
    expect(before.media).not.toBe(walkIn.media);
    // A scene with nothing for every screen clears the shared item.
    app().edit((d) => void d.scenes.push({ id: 'sides-only', name: 'Sides only', color: '#fff', all: null, screens: { sides: 'left' } }));
    app().triggerScene('sides-only');
    expect(live().media).toBeNull();
    expect(shown('sides')).toBe('left');
  });

  it('skips what no longer exists', () => {
    app().edit((d) => {
      d.media = d.media.filter((m) => m.id !== 'left');
      d.screens = d.screens.filter((s) => s.id !== 'sides');
    });
    app().triggerScene('triple');
    expect(live().screenMedia).toEqual({});
    expect(shown('main')).toBe('centre');
    expect(describeScene(app().doc.scenes.find((s) => s.id === 'triple')!, app().doc)).toBe('Every screen: Video centre');
    app().triggerScene('gone');
    expect(shown('main')).toBe('centre');
  });

  it('can be made from what the screens are showing', () => {
    app().triggerMedia('bg-dawn');
    app().triggerMedia('left', false, 'sides');
    const scene = sceneFromLive(app().doc, live(), 'Now');
    expect(scene).toMatchObject({ name: 'Now', all: 'bg-dawn', screens: { sides: 'left' } });
    expect(describeScene(scene, app().doc)).toBe('Other screens: Golden Dawn · Sides: Video left');
  });

  it('runs from macros, slides and controllers', () => {
    app().runActions([{ id: 'a', type: 'scene', sceneId: 'triple' }]);
    expect(shown('sides')).toBe('right');
    expect(describeAction({ id: 'a', type: 'scene', sceneId: 'triple' }, app().doc)).toBe('Scene: Triple wide');
    expect(describeAction({ id: 'a', type: 'scene', sceneId: 'gone' }, app().doc)).toBeNull();
    expect(runRemoteCommand({ name: 'scene', scene: 'worship' })).toBe(true);
    expect(shown('sides')).toBe('bg-ember');
    expect(runRemoteCommand({ name: 'scene', scene: 'no such scene' })).toBe(false);
  });

  it('a media action can name a screen, and a slide does not restart what is already there', () => {
    const action = { id: 'a', type: 'media', mediaId: 'left', screenId: 'sides' } as const;
    expect(describeAction(action, app().doc)).toBe('Background: Video left on Sides');
    expect(describeAction({ ...action, screenId: 'gone' }, app().doc)).toBeNull();
    app().runActions([action], 'slide');
    const first = live().screenMedia.sides;
    expect(first.item.id).toBe('left');
    expect(live().media).toBeNull();
    app().runActions([action], 'slide');
    expect(live().screenMedia.sides).toBe(first);
    app().runActions([action]);
    expect(live().screenMedia.sides).not.toBe(first);
  });
});

describe('transitions on slides and presentations', () => {
  beforeEach(() => app().replaceDoc(seedDoc()));

  it('a slide arrives with its own transition, else its presentation\'s, else the show\'s', () => {
    const p = Object.values(app().doc.presentations).find((x) => x.category === 'song')!;
    app().goLive(p.id, 0);
    expect(live().slide!.transition).toBeNull();
    app().edit((d) => void (d.presentations[p.id].transition = { type: 'push', duration: 600, direction: 'left' }));
    app().goLive(p.id, 1);
    expect(live().slide!.transition).toMatchObject({ type: 'push' });
    const slideId = flatten(app().doc.presentations[p.id])[2].slide.id;
    app().edit((d) => {
      for (const g of d.presentations[p.id].groups) for (const s of g.slides) if (s.id === slideId) s.transition = { type: 'iris', duration: 900 };
    });
    app().goLive(p.id, 2);
    expect(live().slide!.transition).toMatchObject({ type: 'iris' });
  });

  it('documents from before scenes and transitions are brought up to date', () => {
    const old = JSON.parse(JSON.stringify(seedDoc())) as Record<string, unknown> & { settings: Record<string, unknown> };
    old.version = 6;
    delete old.scenes;
    old.settings.slideTransition = { type: 'dissolve', duration: 350 };
    old.settings.mediaTransition = { type: 'cut', duration: 900 };
    const doc = migrateDoc(old)!;
    expect(doc.version).toBe(7);
    expect(doc.scenes).toEqual([]);
    expect(doc.settings.slideTransition).toEqual({ type: 'dissolve', duration: 350 });
    expect(doc.settings.mediaTransition).toEqual({ type: 'cut', duration: 900 });
  });
});
