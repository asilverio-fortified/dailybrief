import { BookOpen, Keyboard, MonitorPlay, MonitorSpeaker, Palette, Pencil, Plus, Presentation, Redo2, Settings, Type, Undo2 } from 'lucide-react';
import { useApp, type View } from '../store/store';
import type { ScreenKind } from '../store/sync';
import { closeOutput, openOutput } from '../outputs';
import { APP_NAME } from '../lib/util';

const VIEWS: { id: View; label: string; icon: typeof Pencil }[] = [
  { id: 'show', label: 'Show', icon: Presentation },
  { id: 'edit', label: 'Edit', icon: Pencil },
  { id: 'reflow', label: 'Reflow', icon: Type },
  { id: 'bible', label: 'Bible', icon: BookOpen },
];

export function Toolbar({ outputs }: { outputs: Record<ScreenKind, number> }) {
  const view = useApp((s) => s.ui.view);
  const canUndo = useApp((s) => s.past.length > 0);
  const canRedo = useApp((s) => s.future.length > 0);
  const displays = useApp((s) => s.doc.settings.displays);
  const { setUI, undo, redo } = useApp.getState();

  const toggleOutput = (screen: ScreenKind) => {
    if (outputs[screen] > 0) closeOutput(screen);
    else if (!openOutput(screen, displays[screen])) {
      alert('The output window was blocked. Allow pop-ups for this page and try again.');
    }
  };

  return (
    <header className="toolbar">
      <div className="brand">
        <span className="brand-mark" />
        {APP_NAME}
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

      <button className="btn" onClick={() => setUI({ dialog: 'import' })}><Plus size={14} /> New</button>
      <button className="btn" onClick={() => setUI({ dialog: 'themes' })}><Palette size={14} /> Themes</button>

      <div className="tool-group">
        <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Undo (⌘Z)" aria-label="Undo"><Undo2 size={16} /></button>
        <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Redo (⇧⌘Z)" aria-label="Redo"><Redo2 size={16} /></button>
      </div>

      <span className="grow" />

      <button
        className={`btn output-btn ${outputs.audience > 0 ? 'on' : ''}`}
        onClick={() => toggleOutput('audience')}
        title={outputs.audience > 0 ? 'Close the audience output' : 'Open the audience output'}
      >
        <MonitorPlay size={15} />
        Audience
        <span className="dot" />
      </button>
      <button
        className={`btn output-btn ${outputs.stage > 0 ? 'on' : ''}`}
        onClick={() => toggleOutput('stage')}
        title={outputs.stage > 0 ? 'Close the stage display' : 'Open the stage display'}
      >
        <MonitorSpeaker size={15} />
        Stage
        <span className="dot" />
      </button>

      <button className="icon-btn" onClick={() => setUI({ dialog: 'shortcuts' })} title="Keyboard shortcuts" aria-label="Keyboard shortcuts"><Keyboard size={16} /></button>
      <button className="icon-btn" onClick={() => setUI({ dialog: 'settings' })} title="Settings" aria-label="Settings"><Settings size={16} /></button>
    </header>
  );
}
