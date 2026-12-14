import { BookOpen, FolderInput, Keyboard, Layers, MonitorPlay, MonitorSpeaker, Palette, Pencil, Plus, Presentation, Redo2, Settings, Type, Undo2 } from 'lucide-react';
import { useApp, type View } from '../store/store';
import { useNet } from '../store/network';
import type { Screen } from '../types';
import { closeOutput, openOutput } from '../outputs';
import { APP_NAME } from '../lib/util';
import { mediaSlots } from '../lib/scenes';

const VIEWS: { id: View; label: string; icon: typeof Pencil }[] = [
  { id: 'show', label: 'Show', icon: Presentation },
  { id: 'edit', label: 'Edit', icon: Pencil },
  { id: 'reflow', label: 'Reflow', icon: Type },
  { id: 'bible', label: 'Bible', icon: BookOpen },
];

export function Toolbar({ outputs }: { outputs: Record<string, number> }) {
  const view = useApp((s) => s.ui.view);
  const canUndo = useApp((s) => s.past.length > 0);
  const canRedo = useApp((s) => s.future.length > 0);
  const screens = useApp((s) => s.doc.screens);
  const network = useNet((s) => s.clients);
  // The tally: is anything on a screen right now?
  const onAir = useApp((s) => {
    const l = s.live;
    return !!(l.slide || l.announcement || l.video || l.message || l.props.length || mediaSlots(l).length);
  });
  const { setUI, undo, redo } = useApp.getState();

  const toggleOutput = (screen: Screen) => {
    if (outputs[screen.id] > 0) closeOutput(screen.id);
    else if (!openOutput(screen)) {
      alert('The output window was blocked. Allow pop-ups for this page and try again.');
    }
  };

  return (
    <header className="toolbar">
      <div
        className={`tally ${onAir ? 'on' : ''}`}
        role="status"
        title={onAir ? `${APP_NAME} is showing something on a screen` : `${APP_NAME} is showing nothing — every screen is clear`}
      >
        <i />
        {onAir ? 'Live' : 'Nothing live'}
      </div>

      <div className="seg view-switch" role="tablist" aria-label="View">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            role="tab"
            aria-selected={view === v.id}
            className={view === v.id ? 'on' : ''}
            onClick={() => setUI({ view: v.id, editTarget: { kind: 'slide' }, elementId: null })}
          >
            <v.icon size={14} />
            {v.label}
          </button>
        ))}
      </div>

      <span className="tool-sep" />
      <button className="tool-btn" onClick={() => setUI({ dialog: 'import' })} title="Make a new presentation" aria-label="New…"><Plus size={15} /><span className="tool-label">New…</span></button>
      <button className="tool-btn" onClick={() => setUI({ dialog: 'importFiles' })} title="Import songs and presentations from other programs" aria-label="Import…"><FolderInput size={15} /><span className="tool-label">Import…</span></button>
      <button className="tool-btn" onClick={() => setUI({ dialog: 'themes' })} title="Edit the themes slides are built from" aria-label="Themes…"><Palette size={15} /><span className="tool-label">Themes…</span></button>

      <span className="tool-sep" />
      <div className="tool-group">
        <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Undo (⌘Z)" aria-label="Undo"><Undo2 size={16} /></button>
        <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Redo (⇧⌘Z)" aria-label="Redo"><Redo2 size={16} /></button>
      </div>

      <span className="grow" />

      <div className="output-btns">
        {screens.map((screen) => {
          const local = outputs[screen.id] ?? 0;
          const remote = network[screen.id] ?? 0;
          const Icon = screen.kind === 'stage' ? MonitorSpeaker : MonitorPlay;
          return (
            <button
              key={screen.id}
              className={`tool-btn output-btn ${local > 0 ? 'on' : ''} ${remote > 0 ? 'net' : ''}`}
              aria-pressed={local > 0}
              onClick={() => toggleOutput(screen)}
              title={
                (local > 0 ? `Close the ${screen.name} window` : `Open ${screen.name} in a window`) +
                (remote > 0 ? ` · ${remote} on the network` : '')
              }
            >
              <Icon size={15} />
              {screen.name}
              {remote > 0 && <span className="net-count" aria-label={`${remote} network outputs`}>{remote}</span>}
              <span className="dot" />
            </button>
          );
        })}
      </div>
      <span className="tool-sep" />
      <button className="icon-btn" onClick={() => setUI({ dialog: 'screens' })} title="Screens and looks" aria-label="Screens and looks"><Layers size={16} /></button>
      <button className="icon-btn" onClick={() => setUI({ dialog: 'shortcuts' })} title="Keyboard shortcuts" aria-label="Keyboard shortcuts"><Keyboard size={16} /></button>
      <button className="icon-btn" onClick={() => setUI({ dialog: 'settings' })} title="Settings" aria-label="Settings"><Settings size={16} /></button>
    </header>
  );
}
