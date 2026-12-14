import { useEffect, useState } from 'react';
import { useApp, type ClearLayer } from './store/store';
import type { SlideLayer } from './lib/presentation';
import { steadyTimeout } from './lib/steadyTimer';
import { startBroadcast } from './store/sync';
import { startNetwork } from './store/network';
import { Toolbar } from './features/Toolbar';
import { Sidebar } from './features/Sidebar';
import { ShowView } from './features/ShowView';
import { EditView } from './features/EditView';
import { ReflowView } from './features/ReflowView';
import { BibleView } from './features/BibleView';
import { PreviewPanel } from './features/PreviewPanel';
import { Dock } from './features/Dock';
import { ImportDialog, SettingsDialog, ShortcutsDialog, ThemesDialog } from './features/Dialogs';
import { ScreensDialog } from './features/ScreensDialog';
import { StageLayoutDialog } from './features/StageLayoutDialog';
import { ImportFilesDialog } from './features/ImportFilesDialog';
import { AudioEngine } from './features/AudioEngine';
import { MacrosDialog, SlideActionsDialog } from './features/ActionsEditor';
import { ControlDialog } from './features/ControlDialog';
import { TrimDialog } from './features/TrimDialog';
import { TransitionDialog } from './features/TransitionDialog';
import { startMidi } from './store/midi';

const CLEAR_KEYS: Record<string, ClearLayer> = {
  F1: 'all', F2: 'slide', F3: 'media', F4: 'props', F5: 'messages', F6: 'audio', F7: 'announcements', F8: 'video',
};

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useApp.getState();
      const mod = e.metaKey || e.ctrlKey;
      const typing = !!(e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]');

      if (CLEAR_KEYS[e.key]) {
        e.preventDefault();
        s.clear(CLEAR_KEYS[e.key]);
        return;
      }
      if (s.ui.dialog) return;

      if (mod && !typing) {
        const k = e.key.toLowerCase();
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) s.redo();
          else s.undo();
          return;
        }
        if (k === 'y') {
          e.preventDefault();
          s.redo();
          return;
        }
      }
      if (mod) {
        const k = e.key.toLowerCase();
        if (k === 'e') {
          e.preventDefault();
          s.setUI({ view: s.ui.view === 'edit' ? 'show' : 'edit', editTarget: { kind: 'slide' }, elementId: null });
        } else if (k === 'b') {
          e.preventDefault();
          s.setUI({ view: s.ui.view === 'bible' ? 'show' : 'bible' });
        } else if (k === 'n' && !e.shiftKey) {
          e.preventDefault();
          s.setUI({ dialog: 'import' });
        }
        return;
      }

      if (typing || e.altKey || s.ui.view !== 'show') return;

      const blurButton = () => {
        // A focused button would also "click" on Space/Enter; drop focus so the key only advances.
        if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
      };
      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
        case ' ':
          e.preventDefault();
          blurButton();
          s.next();
          return;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
          e.preventDefault();
          blurButton();
          s.prev();
          return;
      }
      if (e.key.length === 1 && s.jumpToGroupHotkey(e.key.toLowerCase())) {
        e.preventDefault();
        blurButton();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Moves a layer on when its slide's time is up (presentations set to advance by themselves). */
function useAutoAdvance(layer: SlideLayer) {
  const key = useApp((s) => s.live[layer]?.key);
  const at = useApp((s) => s.live[layer]?.auto?.at);
  useEffect(() => {
    if (!key || at === undefined) return;
    return steadyTimeout(() => useApp.getState().autoAdvance(layer, key), Math.max(0, at - Date.now()));
  }, [layer, key, at]);
}

/** Keeps the live slide visible in the grid as the operator advances. */
function useFollowLive() {
  const index = useApp((s) => s.live.slide?.index);
  const key = useApp((s) => s.live.slide?.key);
  useEffect(() => {
    if (index === undefined) return;
    document.querySelector(`.slide-grid [data-slide-index="${index}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [index, key]);
}

export function App() {
  const view = useApp((s) => s.ui.view);
  const dialog = useApp((s) => s.ui.dialog);
  // Output windows open on this machine, per screen id.
  const [outputs, setOutputs] = useState<Record<string, number>>({});

  useGlobalShortcuts();
  useFollowLive();
  useAutoAdvance('slide');
  useAutoAdvance('announcement');
  useEffect(() => startBroadcast(setOutputs), []);
  useEffect(() => startNetwork(), []);
  useEffect(() => startMidi(), []);

  return (
    <div className={`app view-${view}`}>
      <Toolbar outputs={outputs} />
      <Sidebar />
      {view === 'show' && <ShowView />}
      {view === 'edit' && <EditView />}
      {view === 'reflow' && <ReflowView />}
      {view === 'bible' && <BibleView />}
      <PreviewPanel />
      <Dock />
      <AudioEngine />
      {dialog === 'import' && <ImportDialog />}
      {dialog === 'importFiles' && <ImportFilesDialog />}
      {dialog === 'themes' && <ThemesDialog />}
      {dialog === 'settings' && <SettingsDialog />}
      {dialog === 'screens' && <ScreensDialog />}
      {dialog === 'stage' && <StageLayoutDialog />}
      {dialog === 'shortcuts' && <ShortcutsDialog />}
      {dialog === 'slideActions' && <SlideActionsDialog />}
      {dialog === 'macros' && <MacrosDialog />}
      {dialog === 'control' && <ControlDialog />}
      {dialog === 'trim' && <TrimDialog />}
      {dialog === 'transition' && <TransitionDialog />}
    </div>
  );
}
