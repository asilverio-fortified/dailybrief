import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileWarning, FolderOpen, Upload } from 'lucide-react';
import { useApp } from '../store/store';
import { importMediaFile } from '../store/mediaStore';
import { IMPORT_ACCEPT, mimeForName, planImport, readImportFiles, type ImportOutcome, type SourceFile } from '../lib/import';
import { uid } from '../lib/util';
import { Modal, Toggle } from './ui';

const KNOWN_EXT = new RegExp(`\\.(${IMPORT_ACCEPT.replace(/\./g, '').split(',').join('|')}|png|jpe?g|gif|webp|mp4|m4v|mov|webm)$`, 'i');

interface Done {
  presentations: number;
  playlists: number;
  media: number;
}

/** Brings songs, presentations and playlists over from other programs. */
export function ImportFilesDialog() {
  const themes = useApp((s) => s.doc.themes);
  const presentations = useApp((s) => s.doc.presentations);
  const playlistId = useApp((s) => s.ui.playlistId);
  const { edit, setUI, openPresentation } = useApp.getState();
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [themeId, setThemeId] = useState(themes[0]?.id ?? '');
  const [lines, setLines] = useState(0);
  const [skipExisting, setSkipExisting] = useState(true);
  const [makePlaylists, setMakePlaylists] = useState(true);
  const [withMedia, setWithMedia] = useState(true);
  const [addToPlaylist, setAddToPlaylist] = useState(false);
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const close = () => setUI({ dialog: null });

  const theme = themes.find((t) => t.id === themeId) ?? null;
  const plan = useMemo(
    () => outcome && planImport(outcome, { theme, linesPerSlide: lines, existing: Object.values(presentations), skipExisting, makePlaylists }),
    // The plan is rebuilt for the preview counts; ids are regenerated on import anyway.
    [outcome, theme, lines, presentations, skipExisting, makePlaylists],
  );

  const read = async (list: File[], fromFolder: boolean) => {
    // A library folder holds plenty we do not read; only report what the user picked by hand.
    const picked = list.filter((f) => !f.name.startsWith('.') && (!fromFolder || KNOWN_EXT.test(f.name)));
    if (!picked.length) return;
    setBusy(true);
    try {
      const sources: SourceFile[] = [];
      for (const f of picked) sources.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      const next = readImportFiles(sources);
      // Picking again adds to what is already listed.
      setOutcome((prev) =>
        prev
          ? {
              presentations: [...prev.presentations, ...next.presentations],
              playlists: [...prev.playlists, ...next.playlists],
              media: [...prev.media, ...next.media],
              skipped: [...prev.skipped, ...next.skipped],
            }
          : next,
      );
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!plan || !outcome) return;
    setBusy(true);
    try {
      let media = 0;
      if (withMedia) {
        for (const m of outcome.media) {
          const item = await importMediaFile(new File([m.bytes as BlobPart], m.name, { type: mimeForName(m.name) }));
          if (item) {
            edit((d) => void d.media.push(item));
            media++;
          }
        }
      }
      edit((d) => {
        for (const p of plan.presentations) d.presentations[p.id] = p;
        d.playlists.push(...plan.playlists);
        if (addToPlaylist && playlistId) {
          const target = d.playlists.find((pl) => pl.id === playlistId);
          for (const p of plan.presentations) target?.items.push({ id: uid(), type: 'presentation', presentationId: p.id });
        }
      });
      if (plan.playlists[0]) setUI({ playlistId: plan.playlists[0].id });
      else if (plan.presentations[0]) {
        if (!addToPlaylist) setUI({ playlistId: null });
        openPresentation(plan.presentations[0].id, null);
      }
      setDone({ presentations: plan.presentations.length, playlists: plan.playlists.length, media });
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const parts = [
      `${done.presentations} presentation${done.presentations === 1 ? '' : 's'}`,
      done.playlists ? `${done.playlists} playlist${done.playlists === 1 ? '' : 's'}` : '',
      done.media ? `${done.media} media file${done.media === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    return (
      <Modal title="Import" onClose={close} width={520} footer={<><span className="grow" /><button className="btn primary" onClick={close}>Done</button></>}>
        <p className="import-done"><CheckCircle2 size={18} /> Imported {parts.join(', ')}.</p>
        <p className="hint">Everything is in the Library. Imported slides use the theme you chose; change it per presentation from the Theme menu above the slides.</p>
      </Modal>
    );
  }

  const count = plan?.presentations.length ?? 0;
  const slideCount = plan?.presentations.reduce((n, p) => n + p.groups.reduce((m, g) => m + g.slides.length, 0), 0) ?? 0;

  return (
    <Modal
      title="Import"
      onClose={close}
      width={760}
      footer={
        <>
          <span className="muted grow">
            {plan
              ? `${count} presentation${count === 1 ? '' : 's'} · ${slideCount} slides${plan.playlists.length ? ` · ${plan.playlists.length} playlist${plan.playlists.length === 1 ? '' : 's'}` : ''}`
              : 'Nothing is changed until you press Import.'}
          </span>
          <button className="btn subtle" onClick={close}>Cancel</button>
          <button className="btn primary" disabled={busy || (!count && !plan?.playlists.length && !(withMedia && outcome?.media.length))} onClick={run}>
            {busy ? 'Working…' : 'Import'}
          </button>
        </>
      }
    >
      <div
        className={`import-drop ${over ? 'drag-over' : ''} ${outcome ? 'compact' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void read(Array.from(e.dataTransfer.files), false);
        }}
      >
        <Upload size={22} />
        <div>
          <b>{outcome ? 'Add more files' : 'Drop files here'}</b>
          {!outcome && (
            <p className="hint">
              ProPresenter documents, bundles and playlists (.pro, .pro6, .proBundle, .proPlaylist) · OpenLyrics · ChordPro ·
              SongSelect (.usr) · PowerPoint text (.pptx) · plain text
            </p>
          )}
        </div>
        <span className="grow" />
        <button className="btn" onClick={() => filesRef.current?.click()}>Choose files…</button>
        <button className="btn" onClick={() => folderRef.current?.click()}><FolderOpen size={14} /> Choose a folder…</button>
        <input
          ref={filesRef}
          type="file"
          multiple
          hidden
          aria-label="Files to import"
          accept={IMPORT_ACCEPT}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            e.target.value = '';
            void read(list, false);
          }}
        />
        <input
          ref={folderRef}
          type="file"
          multiple
          hidden
          aria-label="Folder to import"
          {...({ webkitdirectory: '' } as object)}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            e.target.value = '';
            void read(list, true);
          }}
        />
      </div>

      {outcome && plan && (
        <>
          <div className="import-list">
            <table className="grid-table">
              <thead>
                <tr><th>Title</th><th>From</th><th>Groups</th><th>Slides</th></tr>
              </thead>
              <tbody>
                {outcome.presentations.map((p, i) => {
                  const dup = skipExisting && plan.duplicates.includes(p.data.title);
                  return (
                    <tr key={i} className={dup ? 'muted-row' : ''}>
                      <td>{p.data.title}{dup && <span className="badge">ALREADY IN LIBRARY</span>}</td>
                      <td className="muted">{p.format}</td>
                      <td>{p.data.groups.length}</td>
                      <td>{p.data.groups.reduce((n, g) => n + g.slides.length, 0)}</td>
                    </tr>
                  );
                })}
                {!outcome.presentations.length && (
                  <tr><td colSpan={4} className="muted">No presentations were found in these files.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {outcome.skipped.length > 0 && (
            <div className="import-skipped">
              <b><FileWarning size={14} /> {outcome.skipped.length} file{outcome.skipped.length === 1 ? '' : 's'} could not be imported</b>
              <ul>
                {outcome.skipped.slice(0, 30).map((s, i) => (
                  <li key={i}><span>{s.name}</span> — {s.reason}</li>
                ))}
                {outcome.skipped.length > 30 && <li>…and {outcome.skipped.length - 30} more</li>}
              </ul>
            </div>
          )}

          <div className="form-grid import-options">
            <label className="field">
              <span>Theme for imported slides</span>
              <select value={themeId} onChange={(e) => setThemeId(e.target.value)}>
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Lines per slide</span>
              <select value={lines} onChange={(e) => setLines(Number(e.target.value))}>
                <option value={0}>Keep slides as they are</option>
                <option value={2}>At most 2</option>
                <option value={3}>At most 3</option>
                <option value={4}>At most 4</option>
              </select>
            </label>
          </div>
          <div className="import-toggles">
            <Toggle label="Skip titles that are already in the library" checked={skipExisting} onChange={setSkipExisting} />
            {outcome.playlists.length > 0 && (
              <Toggle
                label={`Create the ${outcome.playlists.length} playlist${outcome.playlists.length === 1 ? '' : 's'} found in these files`}
                checked={makePlaylists}
                onChange={setMakePlaylists}
              />
            )}
            {outcome.media.length > 0 && (
              <Toggle
                label={`Add ${outcome.media.length} picture${outcome.media.length === 1 ? '' : 's'} or video${outcome.media.length === 1 ? '' : 's'} to the media bin`}
                checked={withMedia}
                onChange={setWithMedia}
              />
            )}
            {playlistId && !plan.playlists.length && (
              <Toggle label="Add the imported presentations to the current playlist" checked={addToPlaylist} onChange={setAddToPlaylist} />
            )}
          </div>
          {plan.unmatched.length > 0 && (
            <p className="hint">
              {plan.unmatched.length} playlist {plan.unmatched.length === 1 ? 'entry refers' : 'entries refer'} to a presentation that is not
              among these files or in the library ({plan.unmatched.slice(0, 3).join(', ')}{plan.unmatched.length > 3 ? '…' : ''}); import
              those documents too to complete the playlist.
            </p>
          )}
          <p className="hint">
            Words, sections, slide order, arrangements, notes and song credits are imported. Fonts, colours, backgrounds and
            media cues are not — slides take the theme chosen here.
          </p>
        </>
      )}
    </Modal>
  );
}
