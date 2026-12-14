import { beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '../store';
import { runRemoteCommand } from '../network';
import { seedDoc } from '../seed';
import { ACTION_KINDS, describeAction, findByIdOrName, macroLoops, newAction, newMacro } from '../../lib/actions';
import { flatten } from '../../lib/presentation';
import type { Action, MediaItem, VideoInput } from '../../types';

const app = () => useApp.getState();
const firstPresentation = () => Object.values(app().doc.presentations).find((p) => flatten(p).length >= 3)!;
const slideAt = (pid: string, index: number) => flatten(app().doc.presentations[pid])[index].slide;
const setActions = (pid: string, index: number, actions: Action[], advance?: number) => {
  const id = slideAt(pid, index).id;
  app().edit((d) => {
    for (const g of d.presentations[pid].groups)
      for (const s of g.slides)
        if (s.id === id) {
          s.actions = actions;
          if (advance !== undefined) s.advance = advance;
        }
  });
};
const backgrounds = () => app().doc.media.filter((m) => m.kind !== 'audio');

const track: MediaItem = { id: 'track', name: 'Walk-in music', kind: 'audio', src: '', fit: 'cover', loop: true, muted: false } as MediaItem;
const film: MediaItem = { id: 'film', name: 'Welcome film', kind: 'video', src: '', fit: 'cover', loop: false, muted: false, role: 'foreground' } as MediaItem;
const camera: VideoInput = { id: 'cam', name: 'Camera 1', deviceId: 'd', deviceLabel: 'Webcam', fit: 'cover', mirror: false };

describe('actions', () => {
  beforeEach(() => {
    app().replaceDoc(seedDoc());
    app().edit((d) => {
      d.media.push(track, film);
      d.videoInputs.push(camera);
    });
  });

  it('a slide sets off its actions each time it goes live', () => {
    const p = firstPresentation();
    const [a, b] = backgrounds();
    const timer = app().doc.timers[0];
    setActions(p.id, 1, [
      { id: '1', type: 'media', mediaId: b.id },
      { id: '2', type: 'timer', timerId: timer.id, op: 'restart' },
      { id: '3', type: 'stageMessage', text: 'Band ready' },
    ]);
    app().triggerMedia(a.id);
    app().goLive(p.id, 0);
    expect(app().live.media?.item.id).toBe(a.id);
    expect(app().live.stageMessage).toBe('');

    app().goLive(p.id, 1);
    expect(app().live.media?.item.id).toBe(b.id);
    expect(app().live.timers[timer.id]?.status).toBe('running');
    expect(app().live.stageMessage).toBe('Band ready');
    expect(app().live.slide?.index).toBe(1);
  });

  it('slides sharing a background, a track or a camera do not restart them', () => {
    const p = firstPresentation();
    const [a] = backgrounds();
    const actions: Action[] = [
      { id: '1', type: 'media', mediaId: a.id },
      { id: '2', type: 'audio', mediaId: 'track' },
      { id: '3', type: 'video', inputId: 'cam' },
    ];
    setActions(p.id, 0, actions);
    setActions(p.id, 1, actions);
    app().goLive(p.id, 0);
    const keys = [app().live.media!.key, app().live.audio!.key, app().live.video!.key];
    app().goLive(p.id, 1);
    expect([app().live.media!.key, app().live.audio!.key, app().live.video!.key]).toEqual(keys);
    // A macro, though, starts them again: that is what pressing it means.
    app().runActions(actions);
    expect(app().live.media!.key).not.toBe(keys[0]);
    expect(app().live.audio!.key).not.toBe(keys[1]);
  });

  it('a slide never clears itself, and its foreground video plays with it', () => {
    const p = firstPresentation();
    app().toggleProp(app().doc.props[0].id);
    setActions(p.id, 0, [
      { id: '1', type: 'clear', layer: 'all' },
      { id: '2', type: 'clear', layer: 'slide' },
      { id: '3', type: 'media', mediaId: 'film' },
    ]);
    app().goLive(p.id, 0);
    expect(app().live.slide?.index).toBe(0);
    expect(app().live.props).toEqual([]);
    expect(app().live.media?.item.id).toBe('film');
    // From the bin or a macro, a foreground video takes the slide off.
    app().runActions([{ id: 'x', type: 'media', mediaId: 'film' }]);
    expect(app().live.slide).toBeNull();
  });

  it('shows and hides props and messages without toggling the wrong way', () => {
    const prop = app().doc.props[0];
    const message = app().doc.messages[0];
    const show: Action[] = [
      { id: '1', type: 'prop', propId: prop.id, op: 'show' },
      { id: '2', type: 'message', messageId: message.id, op: 'show', values: {} },
    ];
    app().runActions(show);
    app().runActions(show);
    expect(app().live.props.map((p) => p.id)).toEqual([prop.id]);
    expect(app().live.message?.messageId).toBe(message.id);
    const hide: Action[] = [
      { id: '1', type: 'prop', propId: prop.id, op: 'hide' },
      { id: '2', type: 'message', messageId: message.id, op: 'hide' },
    ];
    app().runActions(hide);
    app().runActions(hide);
    expect(app().live.props).toEqual([]);
    expect(app().live.message).toBeNull();
  });

  it('switches the look and the stage layout, and ignores targets that are gone', () => {
    app().edit((d) => void d.looks.push({ ...JSON.parse(JSON.stringify(d.looks[0])), id: 'look-2', name: 'Lower thirds' }));
    const layouts = app().doc.stageLayouts;
    const stage = app().doc.screens.find((s) => s.kind === 'stage')!;
    app().runActions([
      { id: '1', type: 'look', lookId: 'look-2' },
      { id: '2', type: 'stageLayout', layoutId: layouts[2].id, screenId: null },
      { id: '3', type: 'look', lookId: 'nope' },
      { id: '4', type: 'stageLayout', layoutId: 'nope', screenId: null },
      { id: '5', type: 'timer', timerId: 'nope', op: 'start' },
      { id: '6', type: 'media', mediaId: 'nope' },
      { id: '7', type: 'macro', macroId: 'nope' },
    ]);
    expect(app().doc.settings.lookId).toBe('look-2');
    expect(app().doc.screens.find((s) => s.id === stage.id)!.stageLayoutId).toBe(layouts[2].id);
    expect(app().live.screens[stage.id].stageLayout?.id).toBe(layouts[2].id);
  });

  it('timer actions start, pause, reset and restart', () => {
    const timer = app().doc.timers[0];
    const run = (op: 'start' | 'pause' | 'reset' | 'restart') => app().runActions([{ id: op, type: 'timer', timerId: timer.id, op }]);
    run('start');
    expect(app().live.timers[timer.id].status).toBe('running');
    run('pause');
    expect(app().live.timers[timer.id].status).toBe('paused');
    run('restart');
    expect(app().live.timers[timer.id].status).toBe('running');
    run('reset');
    expect(app().live.timers[timer.id]).toBeUndefined();
  });

  it('runs the demo macros', () => {
    const names = app().doc.macros.map((m) => m.name);
    expect(names).toEqual(['Walk-in', 'Worship', 'Sermon', 'Blackout']);
    for (const m of app().doc.macros) for (const a of m.actions) expect(describeAction(a, app().doc), `${m.name}: ${a.type}`).not.toBeNull();

    app().runMacro('macro-walk-in');
    expect(app().live.media).not.toBeNull();
    expect(app().live.props.length).toBe(1);
    app().goLive(firstPresentation().id, 0);
    app().runMacro('macro-blackout');
    expect(app().live.slide).toBeNull();
    expect(app().live.media).toBeNull();
    expect(app().live.props).toEqual([]);
  });

  it('macros can run macros, but a circle stops', () => {
    app().edit((d) => {
      d.macros.push(
        { id: 'a', name: 'A', color: '#fff', actions: [{ id: '1', type: 'stageMessage', text: 'from A' }, { id: '2', type: 'macro', macroId: 'b' }] },
        { id: 'b', name: 'B', color: '#fff', actions: [{ id: '1', type: 'prop', propId: d.props[0].id, op: 'show' }, { id: '2', type: 'macro', macroId: 'a' }] },
      );
    });
    expect(macroLoops(app().doc, 'a', 'b')).toBe(true);
    expect(macroLoops(app().doc, 'a', 'macro-sermon')).toBe(false);
    app().runMacro('a');
    expect(app().live.stageMessage).toBe('from A');
    expect(app().live.props.length).toBe(1);
  });

  it("a slide's own timing wins over the presentation's", () => {
    const p = firstPresentation();
    setActions(p.id, 1, [], 12);
    app().goLive(p.id, 0);
    expect(app().live.slide?.auto).toBeNull();
    const before = Date.now();
    app().goLive(p.id, 1);
    const at = app().live.slide!.auto!.at;
    expect(at).toBeGreaterThanOrEqual(before + 12000);
    expect(at).toBeLessThanOrEqual(Date.now() + 12000);
    // It moves on once, then waits: the next slide has no timing of its own.
    app().autoAdvance('slide', app().live.slide!.key);
    expect(app().live.slide?.index).toBe(2);
    expect(app().live.slide?.auto).toBeNull();

    app().setAdvance(p.id, { seconds: 30, loop: false });
    app().goLive(p.id, 1);
    expect(app().live.slide!.auto!.at).toBeLessThanOrEqual(Date.now() + 12000);
    app().goLive(p.id, 0);
    expect(app().live.slide!.auto!.at).toBeGreaterThan(Date.now() + 29000);
  });
});

describe('action helpers', () => {
  beforeEach(() => app().replaceDoc(seedDoc()));

  it('describes actions and notices missing targets', () => {
    const doc = app().doc;
    expect(describeAction({ id: '1', type: 'clear', layer: 'all' }, doc)).toBe('Clear everything');
    expect(describeAction({ id: '1', type: 'timer', timerId: doc.timers[0].id, op: 'restart' }, doc)).toBe(`Restart timer: ${doc.timers[0].name}`);
    expect(describeAction({ id: '1', type: 'stageMessage', text: ' ' }, doc)).toBe('Clear the stage message');
    expect(describeAction({ id: '1', type: 'prop', propId: 'gone', op: 'show' }, doc)).toBeNull();
    expect(describeAction({ id: '1', type: 'macro', macroId: 'macro-sermon' }, doc)).toBe('Macro: Sermon');
  });

  it('makes new actions only when there is something to point at', () => {
    const doc = app().doc;
    expect(newAction('audio', doc)).toBeNull();
    expect(newAction('video', doc)).toBeNull();
    expect(newAction('media', doc)).toMatchObject({ type: 'media', mediaId: doc.media[0].id });
    expect(newAction('macro', doc, { macroId: doc.macros[0].id })).toMatchObject({ macroId: doc.macros[1].id });
    expect(newMacro(doc).name).toBe('Macro 5');
    // …and the menu says why a kind cannot be added.
    const missing = Object.fromEntries(ACTION_KINDS.map((k) => [k.type, k.missing(doc)]));
    expect(missing.audio).toBe('Import audio first');
    expect(missing.video).toBe('Add a camera first');
    expect(missing.media).toBeNull();
    expect(missing.clear).toBeNull();
    for (const k of ACTION_KINDS) expect(newAction(k.type, doc) === null, k.type).toBe(missing[k.type] !== null);
  });

  it('finds things by id or by name', () => {
    const { macros } = app().doc;
    expect(findByIdOrName(macros, 'macro-sermon')?.name).toBe('Sermon');
    expect(findByIdOrName(macros, '  walk-IN ')?.id).toBe('macro-walk-in');
    expect(findByIdOrName(macros, '')).toBeUndefined();
    expect(findByIdOrName(macros, 42)).toBeUndefined();
    expect(findByIdOrName(macros, { name: 'Sermon' })).toBeUndefined();
  });
});

describe('controller commands', () => {
  beforeEach(() => app().replaceDoc(seedDoc()));

  it('run macros, looks and timers by name and say whether they meant anything', () => {
    const timer = app().doc.timers[0];
    expect(runRemoteCommand({ name: 'macro', macro: 'Walk-in' })).toBe(true);
    expect(app().live.props.length).toBe(1);
    expect(runRemoteCommand({ name: 'macro', macro: 'No such thing' })).toBe(false);
    expect(runRemoteCommand({ name: 'timer', timer: timer.name, op: 'pause' })).toBe(true);
    expect(app().live.timers[timer.id].status).toBe('paused');
    expect(runRemoteCommand({ name: 'timer', timer: timer.name, op: 'explode' })).toBe(false);
    expect(runRemoteCommand({ name: 'look', look: app().doc.looks[0].name })).toBe(true);
    expect(runRemoteCommand({ name: 'look', look: 'x' })).toBe(false);
    expect(runRemoteCommand({ name: 'clear', layer: 'all' })).toBe(true);
    expect(app().live.props).toEqual([]);
    expect(runRemoteCommand({ name: 'clear', layer: 'everything' })).toBe(false);
    expect(runRemoteCommand({ name: 'goto', index: -1 })).toBe(false);
    expect(runRemoteCommand({ name: 'format-disk' })).toBe(false);
    expect(runRemoteCommand(null)).toBe(false);
    expect(runRemoteCommand('next')).toBe(false);
  });
});
