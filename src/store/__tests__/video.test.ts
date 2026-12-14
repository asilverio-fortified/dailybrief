import { beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '../store';
import { inputInUse } from '../videoLink';
import { cameraError, cameraLabel } from '../camera';
import { seedDoc } from '../seed';
import { newStageElement } from '../../lib/stage';
import type { VideoInput } from '../../types';

const camera = (id: string, patch: Partial<VideoInput> = {}): VideoInput => ({
  id, name: `Camera ${id}`, deviceId: `device-${id}`, deviceLabel: 'Webcam', fit: 'cover', mirror: false, ...patch,
});

describe('video inputs', () => {
  beforeEach(() => {
    useApp.getState().replaceDoc(seedDoc());
    useApp.getState().edit((d) => void d.videoInputs.push(camera('a'), camera('b')));
  });

  it('sends an input to the video layer and clears it on its own', () => {
    const s = useApp.getState();
    s.goLive(Object.keys(s.doc.presentations)[0], 0);
    s.triggerVideo('a');
    expect(useApp.getState().live.video?.input.id).toBe('a');
    s.triggerVideo('missing');
    expect(useApp.getState().live.video?.input.id).toBe('a');
    s.clear('video');
    expect(useApp.getState().live.video).toBeNull();
    expect(useApp.getState().live.slide).not.toBeNull();
  });

  it('is cleared by Clear All', () => {
    useApp.getState().triggerVideo('a');
    useApp.getState().clear('all');
    expect(useApp.getState().live.video).toBeNull();
  });

  it('follows changes to the live input and goes when it is deleted', () => {
    const s = useApp.getState();
    s.triggerVideo('a');
    const key = useApp.getState().live.video!.key;
    s.edit((d) => void (d.videoInputs[0].mirror = true));
    expect(useApp.getState().live.video).toMatchObject({ key, input: { mirror: true } });
    expect(useApp.getState().live.videoInputs).toHaveLength(2);
    s.edit((d) => void (d.videoInputs = d.videoInputs.filter((v) => v.id !== 'a')));
    expect(useApp.getState().live.video).toBeNull();
  });

  it('only counts an input as in use when it is live or on a stage layout a screen shows', () => {
    const s = useApp.getState();
    expect(inputInUse(useApp.getState().live, 'a')).toBe(false);
    s.triggerVideo('a');
    expect(inputInUse(useApp.getState().live, 'a')).toBe(true);
    expect(inputInUse(useApp.getState().live, 'b')).toBe(false);

    // On a layout nobody is showing: still not in use.
    s.edit((d) => void d.stageLayouts[2].elements.push(newStageElement('input', { inputId: 'b' })));
    expect(inputInUse(useApp.getState().live, 'b')).toBe(false);
    s.edit((d) => void (d.screens.find((x) => x.kind === 'stage')!.stageLayoutId = d.stageLayouts[2].id));
    expect(inputInUse(useApp.getState().live, 'b')).toBe(true);
  });

  it('re-routes a stage screen as soon as its layout is edited or switched', () => {
    const s = useApp.getState();
    expect(useApp.getState().live.screens.stage.stageLayout?.id).toBe('stage-standard');
    s.edit((d) => void (d.stageLayouts[0].background = '#101010'));
    expect(useApp.getState().live.screens.stage.stageLayout?.background).toBe('#101010');
    s.edit((d) => void (d.screens.find((x) => x.kind === 'stage')!.stageLayoutId = 'stage-lyrics'));
    expect(useApp.getState().live.screens.stage.stageLayout?.name).toBe('Lyrics, large');
    s.undo();
    expect(useApp.getState().live.screens.stage.stageLayout?.id).toBe('stage-standard');
  });

  it('reads camera names and problems the way an operator would', () => {
    expect(cameraLabel('HD Pro Webcam C920 (046d:082d)')).toBe('HD Pro Webcam C920');
    expect(cameraLabel('Cam Link 4K')).toBe('Cam Link 4K');
    expect(cameraError({ name: 'NotAllowedError' })).toMatch(/not allowed/);
    expect(cameraError({ name: 'NotFoundError' })).toBe('Not connected');
    expect(cameraError({ name: 'NotReadableError' })).toMatch(/another program/);
    expect(cameraError(null)).toMatch(/Could not open/);
  });
});
