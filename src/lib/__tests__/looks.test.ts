import { describe, expect, it } from 'vitest';
import { defaultLooks, migrateDoc, newPin, resolveScreens, screenLook, themedSlide } from '../looks';
import { makeSlide, makeTextElement, primaryTextElement } from '../util';
import { seedDoc } from '../../store/seed';
import { getRoute } from '../../route';
import type { Doc } from '../../types';

describe('looks', () => {
  const doc = seedDoc();

  it('routes layers and themes per screen from the active look', () => {
    const screens = resolveScreens(doc);
    expect(Object.keys(screens)).toEqual(['main', 'stream', 'sides', 'stage']);
    // A screen the look does not mention gets everything.
    expect(screens.sides.layers.media).toBe(true);
    expect(screens.sides.id).toBe('sides');
    expect(screens.main.layers).toEqual({ video: true, media: true, slide: true, announcements: true, props: true, messages: true });
    expect(screens.main.theme).toBeNull();
    expect(screens.stream.layers.media).toBe(false);
    expect(screens.stream.layers.video).toBe(false);
    expect(screens.stream.theme?.id).toBe('theme-lower');
    expect(screens.stream.background).toBe('transparent');
    expect(screens.stage.kind).toBe('stage');
    // A stage screen with no choice made shows the first layout; audience screens carry none.
    expect(screens.stage.stageLayout?.id).toBe('stage-standard');
    expect(screens.main.stageLayout).toBeNull();
  });

  it('gives a stage screen the layout it was assigned', () => {
    const screens = doc.screens.map((s) => (s.kind === 'stage' ? { ...s, stageLayoutId: 'stage-speaker' } : s));
    expect(resolveScreens({ ...doc, screens }).stage.stageLayout?.name).toBe('Speaker');
    const gone = doc.screens.map((s) => (s.kind === 'stage' ? { ...s, stageLayoutId: 'deleted' } : s));
    expect(resolveScreens({ ...doc, screens: gone }).stage.stageLayout?.id).toBe('stage-standard');
  });

  it('follows a change of look and falls back when the look is missing', () => {
    const full = resolveScreens({ ...doc, settings: { ...doc.settings, lookId: 'look-full' } });
    expect(full.stream.layers.media).toBe(true);
    expect(full.stream.theme).toBeNull();
    const missing = resolveScreens({ ...doc, settings: { ...doc.settings, lookId: 'gone' } });
    expect(missing.stream.theme?.id).toBe('theme-lower');
  });

  it('gives screens a look does not mention every layer', () => {
    expect(screenLook(defaultLooks(doc.themes)[0], 'brand-new')).toEqual({
      layers: { video: true, media: true, slide: true, announcements: true, props: true, messages: true },
      themeId: null,
      maskId: null,
    });
    expect(screenLook(undefined, 'main').themeId).toBeNull();
  });

  it('restyles a slide for a themed screen without touching the original', () => {
    const lower = doc.themes.find((t) => t.id === 'theme-lower')!;
    const slide = makeSlide('Amazing grace\nhow sweet the sound', doc.themes[0]);
    const before = JSON.stringify(slide);
    const themed = themedSlide(slide, lower);
    const main = primaryTextElement(themed)!;
    expect(main.text).toBe('Amazing grace\nhow sweet the sound');
    expect({ x: main.x, y: main.y, w: main.w, h: main.h }).toEqual(lower.box);
    expect(main.style).toEqual(lower.style);
    expect(themed.background).toEqual(lower.background);
    expect(JSON.stringify(slide)).toBe(before);
    // Same inputs give the same object, so outputs do not re-render needlessly.
    expect(themedSlide(slide, lower)).toBe(themed);
  });

  it('keeps a scripture reference under the lower-third text and drops other elements', () => {
    const lower = doc.themes.find((t) => t.id === 'theme-lower')!;
    const slide = makeSlide('For God so loved the world', doc.themes[0]);
    slide.elements.push(makeTextElement('John 3:16 (KJV)', null, { name: 'reference', x: 100, y: 900, w: 1720, h: 80 }));
    slide.elements.push(makeTextElement('', null, { type: 'shape', x: 0, y: 0, w: 1920, h: 20 }));
    const themed = themedSlide(slide, lower);
    expect(themed.elements).toHaveLength(2);
    const ref = themed.elements.find((e) => e.name === 'reference')!;
    expect(ref.text).toContain('John 3:16');
    expect(ref.y).toBeGreaterThanOrEqual(lower.box.y + lower.box.h);
    expect(ref.y + ref.h).toBeLessThanOrEqual(1080);
  });
});

describe('migrateDoc', () => {
  it('upgrades a version 1 library and keeps its display choices', () => {
    const v2 = seedDoc();
    const v1 = JSON.parse(JSON.stringify(v2)) as Record<string, any>;
    v1.version = 1;
    delete v1.screens;
    delete v1.looks;
    delete v1.settings.lookId;
    delete v1.settings.network;
    v1.settings.displays = { audience: 7, stage: null };

    const out = migrateDoc(v1) as Doc;
    expect(out.version).toBe(7);
    expect(out.screens.map((s) => s.id)).toEqual(['main', 'stream', 'stage']);
    expect(out.screens[0].display).toBe(7);
    expect(out.looks.length).toBeGreaterThan(0);
    expect(out.looks.some((l) => l.id === out.settings.lookId)).toBe(true);
    expect(out.settings.network.enabled).toBe(false);
    expect(out.settings.network.remote).toBe(false);
    expect(out.settings.network.pin).toMatch(/^\d{6}$/);
    expect('displays' in out.settings).toBe(false);
  });

  it('upgrades a version 2 library: announcements reach every screen, masks start empty', () => {
    const v2 = JSON.parse(JSON.stringify(seedDoc())) as Record<string, any>;
    v2.version = 2;
    delete v2.masks;
    for (const look of v2.looks) {
      for (const sl of Object.values<any>(look.screens)) {
        delete sl.layers.announcements;
        delete sl.maskId;
      }
    }
    v2.looks[0].screens.main.maskId = 'gone';

    const out = migrateDoc(v2) as Doc;
    expect(out.version).toBe(7);
    expect(out.masks).toEqual([]);
    expect(out.looks[0].screens.stream.layers.announcements).toBe(true);
    expect(out.looks[0].screens.stream.layers.media).toBe(false);
    expect(out.looks[0].screens.main.maskId).toBeNull();
    expect(resolveScreens(out).main.mask).toBeNull();
  });

  it('upgrades a version 3 library: the old stage switches become its Standard layout', () => {
    const v3 = JSON.parse(JSON.stringify(seedDoc())) as Record<string, any>;
    v3.version = 3;
    delete v3.videoInputs;
    delete v3.stageLayouts;
    v3.settings.stage = { showClock: false, showNext: true, showNotes: false, timerId: 'timer-1' };
    for (const look of v3.looks) for (const sl of Object.values<any>(look.screens)) delete sl.layers.video;
    v3.screens.find((s: any) => s.kind === 'stage').stageLayoutId = 'not-there';

    const out = migrateDoc(v3) as Doc;
    expect(out.version).toBe(7);
    expect(out.videoInputs).toEqual([]);
    expect(out.settings.stage).toEqual({ timerId: 'timer-1' });
    const kinds = out.stageLayouts[0].elements.map((e) => e.kind);
    expect(out.stageLayouts[0].name).toBe('Standard');
    expect(kinds).toContain('current');
    expect(kinds).toContain('next');
    expect(kinds).not.toContain('clock');
    expect(kinds).not.toContain('notes');
    expect(out.stageLayouts.map((l) => l.name)).toEqual(['Standard', 'Lyrics, large', 'Speaker']);
    expect(out.screens.find((s) => s.kind === 'stage')!.stageLayoutId).toBeNull();
    // The camera follows the choice already made for backgrounds: none on the keyed stream.
    expect(out.looks[0].screens.main.layers.video).toBe(true);
    expect(out.looks[0].screens.stream.layers.video).toBe(false);
  });

  it('upgrades a version 4 library: macros and controller bindings start empty', () => {
    const v4 = JSON.parse(JSON.stringify(seedDoc())) as Record<string, any>;
    v4.version = 4;
    delete v4.macros;
    delete v4.settings.midi;
    const out = migrateDoc(v4) as Doc;
    expect(out.version).toBe(7);
    expect(out.macros).toEqual([]);
    expect(out.settings.midi).toEqual({ enabled: false, bindings: [] });
    expect(out.stageLayouts.length).toBe(3);
  });

  it('upgrades a version 5 library: no audio playlists yet, and a fade for stopping music', () => {
    const v5 = JSON.parse(JSON.stringify(seedDoc())) as Record<string, any>;
    v5.version = 5;
    delete v5.audioPlaylists;
    delete v5.settings.audio;
    const out = migrateDoc(v5) as Doc;
    expect(out.version).toBe(7);
    expect(out.audioPlaylists).toEqual([]);
    expect(out.settings.audio).toEqual({ fade: 1.5 });
    expect(out.macros.length).toBe(4);
  });

  it('leaves a current library alone and rejects other data', () => {
    const doc = seedDoc();
    const pin = doc.settings.network.pin;
    const out = migrateDoc(JSON.parse(JSON.stringify(doc)))!;
    expect(out.settings.network.pin).toBe(pin);
    expect(out.screens).toEqual(doc.screens);
    expect(out.scenes).toEqual(doc.scenes);
    expect(migrateDoc(null)).toBeNull();
    expect(migrateDoc({ version: 99, presentations: {}, playlists: [], settings: {} })).toBeNull();
    expect(migrateDoc({ hello: 'world' })).toBeNull();
  });

  it('makes six-digit PINs', () => {
    for (let i = 0; i < 50; i++) expect(newPin()).toMatch(/^[1-9]\d{5}$/);
  });
});

describe('getRoute', () => {
  const at = (pathname: string, search = '', protocol = 'http:') => getRoute({ pathname, search, protocol });

  it('opens the operator by default', () => {
    expect(at('/')).toEqual({ kind: 'operator' });
    expect(at('/index.html', '', 'app:')).toEqual({ kind: 'operator' });
  });
  it('reads local output windows from the query', () => {
    expect(at('/', '?view=output&screen=stream')).toEqual({ kind: 'output', screenId: 'stream', network: false });
    expect(at('/index.html', '?view=output&screen=abc&display=2', 'app:')).toEqual({ kind: 'output', screenId: 'abc', network: false });
    expect(at('/', '?view=audience')).toEqual({ kind: 'output', screenId: 'main', network: false });
    expect(at('/', '?view=stage')).toEqual({ kind: 'output', screenId: 'stage', network: false });
  });
  it('reads network outputs and the remote from the path', () => {
    expect(at('/stage')).toEqual({ kind: 'output', screenId: 'stage', network: true });
    expect(at('/stream', '?clean')).toEqual({ kind: 'output', screenId: 'stream', network: true });
    expect(at('/remote')).toEqual({ kind: 'remote' });
    expect(at('/a/b')).toEqual({ kind: 'operator' });
  });
});
