import { beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '../store';
import { seedDoc } from '../seed';
import { flatten, stepIndex } from '../../lib/presentation';

const state = () => useApp.getState();
const byTitle = (title: string) => Object.values(state().doc.presentations).find((p) => p.title === title)!;

beforeEach(() => {
  state().replaceDoc(seedDoc());
  useApp.setState({ autoPaused: { slide: false, announcement: false } });
});

describe('stepIndex', () => {
  it('skips disabled slides and only wraps when looping', () => {
    const p = byTitle('Announcements');
    const flat = flatten(p).map((f, i) => ({ ...f, slide: { ...f.slide, enabled: i !== 1 } }));
    expect(stepIndex(flat, 0, 1, false)).toBe(2);
    expect(stepIndex(flat, 2, 1, false)).toBe(-1);
    expect(stepIndex(flat, 2, 1, true)).toBe(0);
    expect(stepIndex(flat, 0, -1, true)).toBe(2);
    expect(stepIndex(flat, 0, -1, false)).toBe(-1);
  });

  it('has nowhere to go when the only enabled slide is the current one', () => {
    const flat = flatten(byTitle('Announcements')).map((f, i) => ({ ...f, slide: { ...f.slide, enabled: i === 1 } }));
    expect(stepIndex(flat, 1, 1, true)).toBe(-1);
  });
});

describe('announcement layer', () => {
  it('plays on its own layer and leaves the slide layer alone', () => {
    const song = byTitle('Amazing Grace');
    const ann = byTitle('Announcements');
    state().goLive(song.id, 1);
    state().goLive(ann.id, 0);
    expect(state().live.slide?.presentationId).toBe(song.id);
    expect(state().live.slide?.index).toBe(1);
    expect(state().live.announcement?.presentationId).toBe(ann.id);
    expect(state().live.announcement?.copyright).toBeNull();
    state().clear('announcements');
    expect(state().live.announcement).toBeNull();
    expect(state().live.slide?.index).toBe(1);
  });

  it('arms a timer, moves on when it fires, and loops', () => {
    const ann = byTitle('Announcements');
    state().goLive(ann.id, 0);
    const first = state().live.announcement!;
    expect(first.auto?.ms).toBe(8000);
    state().autoAdvance('announcement', 'stale-key');
    expect(state().live.announcement!.index).toBe(0);
    state().autoAdvance('announcement', first.key);
    expect(state().live.announcement!.index).toBe(1);
    state().goLive(ann.id, 2);
    state().autoAdvance('announcement', state().live.announcement!.key);
    expect(state().live.announcement!.index).toBe(0);
  });

  it('stops at the last slide when not looping', () => {
    const ann = byTitle('Announcements');
    state().setAdvance(ann.id, { seconds: 5, loop: false });
    state().goLive(ann.id, 1);
    expect(state().live.announcement!.auto?.ms).toBe(5000);
    state().autoAdvance('announcement', state().live.announcement!.key);
    expect(state().live.announcement!.index).toBe(2);
    expect(state().live.announcement!.auto).toBeNull();
  });

  it('holds and resumes, and forgets the hold when another loop starts', () => {
    const ann = byTitle('Announcements');
    state().goLive(ann.id, 0);
    state().setAutoPaused('announcement', true);
    expect(state().live.announcement!.auto).toBeNull();
    state().step('announcement', 1);
    expect(state().live.announcement!.index).toBe(1);
    expect(state().live.announcement!.auto).toBeNull();
    state().setAutoPaused('announcement', false);
    expect(state().live.announcement!.auto).not.toBeNull();
    state().setAutoPaused('announcement', true);
    state().clear('announcements');
    state().goLive(ann.id, 0);
    expect(state().live.announcement!.auto).not.toBeNull();
  });

  it('re-arms a live slide when the timing changes, and disarms when turned off', () => {
    const ann = byTitle('Announcements');
    state().goLive(ann.id, 0);
    state().setAdvance(ann.id, { seconds: 20, loop: true });
    expect(state().live.announcement!.auto?.ms).toBe(20000);
    state().setAdvance(ann.id, null);
    expect(state().live.announcement!.auto).toBeNull();
  });

  it('Next and Previous follow the open presentation', () => {
    const song = byTitle('Amazing Grace');
    const ann = byTitle('Announcements');
    state().goLive(song.id, 0);
    state().openPresentation(ann.id);
    state().next();
    expect(state().live.announcement?.index).toBe(0);
    state().next();
    expect(state().live.announcement?.index).toBe(1);
    state().prev();
    state().prev();
    expect(state().live.announcement?.index).toBe(2);
    expect(state().live.slide?.index).toBe(0);
    state().openPresentation(song.id);
    state().next();
    expect(state().live.slide?.index).toBe(1);
    expect(state().live.announcement?.index).toBe(2);
  });

  it('takes a presentation off the layer it leaves', () => {
    const ann = byTitle('Announcements');
    state().goLive(ann.id, 0);
    state().setDestination(ann.id, 'slides');
    expect(state().live.announcement).toBeNull();
    state().goLive(ann.id, 0);
    expect(state().live.slide?.presentationId).toBe(ann.id);
  });

  it('a slide-layer presentation can advance by itself too, and a looping one wraps on Next', () => {
    const song = byTitle('Amazing Grace');
    state().openPresentation(song.id);
    state().setAdvance(song.id, { seconds: 3, loop: true });
    const last = flatten(song).length - 1;
    state().goLive(song.id, last);
    expect(state().live.slide!.auto?.ms).toBe(3000);
    state().next();
    expect(state().live.slide!.presentationId).toBe(song.id);
    expect(state().live.slide!.index).toBe(0);
  });
});

describe('playlist roll-over', () => {
  it('passes over announcement loops on the way to the next item', () => {
    const welcome = byTitle('Welcome & Countdown');
    const playlist = state().doc.playlists[0];
    const item = playlist.items.find((i) => i.type === 'presentation' && i.presentationId === welcome.id)!;
    useApp.setState((s) => ({ ui: { ...s.ui, playlistId: playlist.id } }));
    state().openPresentation(welcome.id, item.id);
    state().goLive(welcome.id, flatten(welcome).length - 1);
    state().next();
    expect(state().live.slide?.presentationTitle).toBe('Amazing Grace');
    expect(state().live.announcement).toBeNull();
  });
});
