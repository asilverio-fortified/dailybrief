import { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Doc, Presentation, Theme } from '../types';
import { resetToDemo, useApp } from '../store/store';
import { parseSong } from '../lib/songParser';
import { newPresentation, presentationFromSong } from '../lib/presentation';
import { APP_NAME, clone, cloneSlide, downloadText, FONT_FAMILIES, fontLabel, makeSlide, uid } from '../lib/util';
import { isDesktop, listDisplays, type DisplayInfo } from '../outputs';
import { ScaledStage } from '../engine/Stage';
import { SlideView } from '../engine/SlideView';
import { ColorField, InlineEdit, Modal, NumberField, Toggle } from './ui';

// ------------------------------------------------------- new / import ------

const SAMPLE = `Song Title

Verse 1
First line of the verse
Second line of the verse

Chorus
First line of the chorus
Second line of the chorus`;

export function ImportDialog() {
  const themes = useApp((s) => s.doc.themes);
  const playlistId = useApp((s) => s.ui.playlistId);
  const { edit, setUI, openPresentation } = useApp.getState();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [lines, setLines] = useState(2);
  const [themeId, setThemeId] = useState(themes[0]?.id ?? '');
  const [category, setCategory] = useState<Presentation['category']>('song');
  const [addToPlaylist, setAddToPlaylist] = useState(playlistId !== null);
  const fileRef = useRef<HTMLInputElement>(null);

  const theme = themes.find((t) => t.id === themeId) ?? null;
  const parsed = useMemo(() => parseSong(text, { linesPerSlide: lines }), [text, lines]);
  const slideCount = parsed.groups.reduce((n, g) => n + g.slides.length, 0);
  const close = () => setUI({ dialog: null });

  const create = () => {
    let p: Presentation;
    if (text.trim()) {
      p = presentationFromSong(parsed, title.trim() || 'Untitled', theme);
      if (title.trim()) p.title = title.trim();
      p.category = category;
    } else {
      p = newPresentation(title.trim() || 'Untitled', theme, category);
      p.groups = [{ id: uid(), name: category === 'song' ? 'Verse 1' : 'Slides', color: '#3b82f6', slides: [makeSlide('', theme)] }];
    }
    const itemId = uid();
    edit((d) => {
      d.presentations[p.id] = p;
      if (addToPlaylist && playlistId) {
        d.playlists.find((pl) => pl.id === playlistId)?.items.push({ id: itemId, type: 'presentation', presentationId: p.id });
      }
    });
    openPresentation(p.id, addToPlaylist && playlistId ? itemId : null);
    setUI({ dialog: null, view: text.trim() ? 'show' : 'edit' });
  };

  return (
    <Modal
      title="New Presentation"
      onClose={close}
      width={720}
      footer={
        <>
          <span className="muted grow">
            {text.trim()
              ? `${parsed.groups.length} group${parsed.groups.length === 1 ? '' : 's'} · ${slideCount} slide${slideCount === 1 ? '' : 's'}${parsed.songNumber ? ` · CCLI #${parsed.songNumber}` : ''}`
              : 'Leave the text empty to start with a blank slide.'}
          </span>
          <button className="btn subtle" onClick={close}>Cancel</button>
          <button className="btn primary" onClick={create}>Create</button>
        </>
      }
    >
      <div className="form-grid">
        <label className="field span2">
          <span>Title</span>
          <input autoFocus value={title} placeholder={parsed.title ?? 'Untitled'} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span>Type</span>
          <select value={category} onChange={(e) => setCategory(e.target.value as Presentation['category'])}>
            <option value="song">Song</option>
            <option value="sermon">Sermon</option>
            <option value="general">General</option>
          </select>
        </label>
        <label className="field">
          <span>Theme</span>
          <select value={themeId} onChange={(e) => setThemeId(e.target.value)}>
            {themes.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Lines per slide</span>
          <select value={lines} onChange={(e) => setLines(Number(e.target.value))}>
            <option value={0}>Keep my line breaks</option>
            <option value={1}>1</option>
            <option value={2}>2</option>
            <option value={3}>3</option>
            <option value={4}>4</option>
          </select>
        </label>
        <div className="field">
          <span>From file</span>
          <button className="btn" onClick={() => fileRef.current?.click()}>Open .txt…</button>
          <input
            ref={fileRef}
            type="file"
            accept=".txt,text/plain"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setText(await file.text());
              if (!title) setTitle(file.name.replace(/\.[^.]+$/, ''));
            }}
          />
        </div>
      </div>
      <label className="field">
        <span>Lyrics or text — label sections (Verse 1, Chorus, Bridge…) and separate slides with a blank line</span>
        <textarea className="import-text" rows={13} spellCheck={false} value={text} placeholder={SAMPLE} onChange={(e) => setText(e.target.value)} />
      </label>
      {playlistId && <Toggle label="Add to the current playlist" checked={addToPlaylist} onChange={setAddToPlaylist} />}
    </Modal>
  );
}

// ------------------------------------------------------------- themes ------

function themePreview(theme: Theme) {
  const slide = makeSlide('Amazing grace\nHow sweet the sound', theme);
  return cloneSlide(slide);
}

export function ThemesDialog() {
  const themes = useApp((s) => s.doc.themes);
  const { edit, setUI } = useApp.getState();
  const [selected, setSelected] = useState(themes[0]?.id ?? '');
  const theme = themes.find((t) => t.id === selected) ?? themes[0];
  const patch = (fn: (t: Theme) => void, key?: string) =>
    edit((d) => {
      const t = d.themes.find((x) => x.id === theme.id);
      if (t) fn(t);
    }, key ? `theme-${key}-${theme.id}` : undefined);
  const preview = useMemo(() => (theme ? themePreview(theme) : null), [theme]);

  return (
    <Modal title="Themes" onClose={() => setUI({ dialog: null })} width={860}>
      <div className="themes">
        <div className="theme-list">
          {themes.map((t) => (
            <button key={t.id} className={`side-row ${t.id === theme?.id ? 'active' : ''}`} onClick={() => setSelected(t.id)}>
              <span className="grow ellipsis">{t.name}</span>
            </button>
          ))}
          <button
            className="btn subtle add-row"
            onClick={() => {
              const id = uid();
              edit((d) => void d.themes.push({ ...clone(theme ?? d.themes[0]), id, name: 'New Theme' }));
              setSelected(id);
            }}
          >
            + Duplicate as new
          </button>
        </div>
        {theme && preview && (
          <div className="theme-edit">
            <div className="row">
              <InlineEdit className="edit-title" value={theme.name} onCommit={(name) => patch((t) => void (t.name = name))} />
              <span className="grow" />
              <button
                className="icon-btn"
                aria-label="Delete theme"
                disabled={themes.length <= 1}
                onClick={() => {
                  edit((d) => void (d.themes = d.themes.filter((t) => t.id !== theme.id)));
                  setSelected(themes.find((t) => t.id !== theme.id)?.id ?? '');
                }}
              >
                <Trash2 size={15} />
              </button>
            </div>
            <ScaledStage width={520} className="checker">
              <SlideView slide={preview} />
            </ScaledStage>
            <div className="form-grid three">
              <label className="field">
                <span>Font</span>
                <select value={theme.style.fontFamily} onChange={(e) => patch((t) => void (t.style.fontFamily = e.target.value))}>
                  {FONT_FAMILIES.map((f) => (
                    <option key={f} value={f}>{fontLabel(f)}</option>
                  ))}
                </select>
              </label>
              <NumberField label="Size" value={theme.style.fontSize} min={8} onChange={(v) => patch((t) => void (t.style.fontSize = Math.max(8, v)), 'fs')} />
              <label className="field">
                <span>Weight</span>
                <select value={theme.style.fontWeight} onChange={(e) => patch((t) => void (t.style.fontWeight = Number(e.target.value)))}>
                  {[300, 400, 500, 600, 700, 800, 900].map((w) => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
              </label>
              <ColorField label="Text colour" value={theme.style.color} onChange={(v) => patch((t) => void (t.style.color = v), 'c')} />
              <label className="field">
                <span>Align</span>
                <select value={theme.style.align} onChange={(e) => patch((t) => void (t.style.align = e.target.value as Theme['style']['align']))}>
                  <option value="left">Left</option>
                  <option value="center">Centre</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <label className="field">
                <span>Vertical</span>
                <select value={theme.style.vAlign} onChange={(e) => patch((t) => void (t.style.vAlign = e.target.value as Theme['style']['vAlign']))}>
                  <option value="top">Top</option>
                  <option value="middle">Middle</option>
                  <option value="bottom">Bottom</option>
                </select>
              </label>
              <label className="field">
                <span>Background</span>
                <select
                  value={theme.background === null ? 'none' : 'solid'}
                  onChange={(e) => patch((t) => void (t.background = e.target.value === 'none' ? null : '#111418'))}
                >
                  <option value="none">None (media shows through)</option>
                  <option value="solid">Colour / gradient</option>
                </select>
              </label>
              {theme.background !== null && (
                <ColorField label="Background colour" value={theme.background} onChange={(v) => patch((t) => void (t.background = v), 'bg')} />
              )}
            </div>
            <div className="row wrap">
              <Toggle label="ALL CAPS" checked={theme.style.uppercase} onChange={(v) => patch((t) => void (t.style.uppercase = v))} />
              <Toggle label="Drop shadow" checked={theme.style.shadow.enabled} onChange={(v) => patch((t) => void (t.style.shadow.enabled = v))} />
              <Toggle label="Outline" checked={theme.style.stroke.enabled} onChange={(v) => patch((t) => void (t.style.stroke.enabled = v))} />
              <Toggle label="Shrink to fit" checked={theme.style.autoFit} onChange={(v) => patch((t) => void (t.style.autoFit = v))} />
            </div>
            <p className="hint">
              For full control, style a slide in the editor and choose <b>Save as theme…</b>. Apply a theme to a presentation from the Theme menu above its slides.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ----------------------------------------------------------- settings ------

export function SettingsDialog() {
  const settings = useApp((s) => s.doc.settings);
  const { edit, setUI, replaceDoc } = useApp.getState();
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const desktop = isDesktop();

  useEffect(() => {
    void listDisplays().then(setDisplays);
  }, []);

  const displaySelect = (which: 'audience' | 'stage') => (
    <label className="field">
      <span>{which === 'audience' ? 'Audience screen' : 'Stage screen'}</span>
      <select
        value={settings.displays[which] ?? ''}
        onChange={(e) => edit((d) => void (d.settings.displays[which] = e.target.value === '' ? null : Number(e.target.value)))}
      >
        <option value="">Windowed (choose later)</option>
        {displays.map((d, i) => (
          <option key={d.id} value={d.id}>
            Display {i + 1} — {d.label || `${d.width}×${d.height}`}{d.primary ? ' (main)' : ''}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Modal title="Settings" onClose={() => setUI({ dialog: null })} width={620}>
      <h3 className="form-title">Screens</h3>
      {desktop ? (
        <div className="form-grid">
          {displaySelect('audience')}
          {displaySelect('stage')}
        </div>
      ) : (
        <p className="hint">
          Running in a browser: open an output from the toolbar, drag its window onto the projector or stage monitor, then double-click it to go fullscreen. The desktop app can pin each output to a display automatically.
        </p>
      )}

      <h3 className="form-title">Stage display</h3>
      <div className="row wrap">
        <Toggle label="Clock" checked={settings.stage.showClock} onChange={(v) => edit((d) => void (d.settings.stage.showClock = v))} />
        <Toggle label="Next slide" checked={settings.stage.showNext} onChange={(v) => edit((d) => void (d.settings.stage.showNext = v))} />
        <Toggle label="Slide notes" checked={settings.stage.showNotes} onChange={(v) => edit((d) => void (d.settings.stage.showNotes = v))} />
      </div>

      <h3 className="form-title">Media transition</h3>
      <div className="form-grid">
        <label className="field">
          <span>Background change</span>
          <select
            value={settings.mediaTransition.type}
            onChange={(e) => edit((d) => void (d.settings.mediaTransition.type = e.target.value as 'cut' | 'dissolve'))}
          >
            <option value="cut">Cut</option>
            <option value="dissolve">Dissolve</option>
          </select>
        </label>
        <NumberField
          label="Duration"
          suffix="ms"
          min={0}
          step={50}
          value={settings.mediaTransition.duration}
          onChange={(v) => edit((d) => void (d.settings.mediaTransition.duration = Math.max(0, v)), 'mt')}
        />
      </div>

      <h3 className="form-title">Copyright</h3>
      <div className="form-grid">
        <Toggle
          label="Show song credits on the first slide"
          checked={settings.copyright.enabled}
          onChange={(v) => edit((d) => void (d.settings.copyright.enabled = v))}
        />
        <label className="field">
          <span>CCLI licence number</span>
          <input
            value={settings.copyright.licenseNumber}
            onChange={(e) => edit((d) => void (d.settings.copyright.licenseNumber = e.target.value), 'ccli')}
          />
        </label>
      </div>

      <h3 className="form-title">Library</h3>
      <div className="row wrap">
        <button
          className="btn"
          onClick={() => downloadText(`${APP_NAME.toLowerCase()}-library-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(useApp.getState().doc))}
        >
          Export backup
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()}>Restore backup…</button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              const doc = JSON.parse(await file.text()) as Doc;
              if (doc.version !== 1 || !doc.presentations || !Array.isArray(doc.playlists)) throw new Error('Not a library backup');
              if (confirm('Replace the current library with this backup?')) replaceDoc(doc);
            } catch (err) {
              alert(`Could not restore: ${(err as Error).message}`);
            }
          }}
        />
        <button
          className="btn subtle danger"
          onClick={() => confirm('Replace everything with the demo library?') && resetToDemo()}
        >
          Reset to demo content
        </button>
      </div>
      <p className="hint">Backups contain presentations, playlists, themes, timers and messages. Imported media files stay on this computer.</p>
    </Modal>
  );
}

// ---------------------------------------------------------- shortcuts ------

const SHORTCUTS: [string, string][] = [
  ['→  ↓  Space', 'Next slide (rolls into the next playlist item)'],
  ['←  ↑', 'Previous slide'],
  ['1–9, C, B, P, T…', 'Jump to a group by its hotkey (shown on the slide)'],
  ['F1', 'Clear all layers'],
  ['F2 / F3 / F4 / F5', 'Clear slide / media / props / message'],
  ['⌘E', 'Toggle the slide editor'],
  ['⌘B', 'Scripture'],
  ['⌘N', 'New presentation'],
  ['⌘Z / ⇧⌘Z', 'Undo / redo'],
  ['Delete', 'Remove the selected object (editor)'],
  ['Arrows / ⇧Arrows', 'Nudge the selected object 1 / 10 px (editor)'],
  ['⌘D', 'Duplicate the selected object (editor)'],
];

export function ShortcutsDialog() {
  const { setUI } = useApp.getState();
  return (
    <Modal title="Keyboard Shortcuts" onClose={() => setUI({ dialog: null })} width={520}>
      <table className="shortcuts">
        <tbody>
          {SHORTCUTS.map(([keys, what]) => (
            <tr key={keys}>
              <td><kbd>{keys}</kbd></td>
              <td>{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">On Windows and Linux use Ctrl in place of ⌘.</p>
    </Modal>
  );
}
