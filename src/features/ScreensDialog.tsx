import { useEffect, useState } from 'react';
import { LayoutDashboard, Monitor, MonitorSpeaker, Plus, Trash2 } from 'lucide-react';
import type { ID, LayerId, Look, Screen, ScreenLook } from '../types';
import { useApp } from '../store/store';
import { useNet } from '../store/network';
import { fullScreenLook, LAYERS, screenLook } from '../lib/looks';
import { clone, uid } from '../lib/util';
import { isDesktop, listDisplays, type DisplayInfo } from '../outputs';
import { InlineEdit, Modal } from './ui';
import { MasksPanel } from './MasksPanel';

type Tab = 'screens' | 'looks' | 'masks';
const TABS: { id: Tab; label: string }[] = [
  { id: 'screens', label: 'Screens' },
  { id: 'looks', label: 'Looks' },
  { id: 'masks', label: 'Masks' },
];

/** Screens (the outputs that exist) and Looks (what each one is fed). */
export function ScreensDialog() {
  const screens = useApp((s) => s.doc.screens);
  const looks = useApp((s) => s.doc.looks);
  const themes = useApp((s) => s.doc.themes);
  const masks = useApp((s) => s.doc.masks);
  const stageLayouts = useApp((s) => s.doc.stageLayouts);
  const [tab, setTab] = useState<Tab>('looks');
  const [maskId, setMaskId] = useState<string | null>(null);
  const liveLookId = useApp((s) => s.doc.settings.lookId);
  const net = useNet();
  const { edit, setUI } = useApp.getState();
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [lookId, setLookId] = useState(liveLookId);
  const desktop = isDesktop();
  const look = looks.find((l) => l.id === lookId) ?? looks[0];
  const audience = screens.filter((s) => s.kind === 'audience');
  const base = net.running && net.addresses[0] && net.port ? `http://${net.addresses[0]}:${net.port}` : null;

  useEffect(() => {
    void listDisplays().then(setDisplays);
  }, []);

  const patchScreen = (id: ID, p: Partial<Screen>, key?: string) =>
    edit((d) => void Object.assign(d.screens.find((s) => s.id === id)!, p), key ? `screen-${key}-${id}` : undefined);

  const addScreen = (kind: Screen['kind']) =>
    edit((d) => {
      const n = d.screens.filter((s) => s.kind === kind).length + 1;
      d.screens.push({
        id: uid(), name: kind === 'stage' ? `Stage ${n}` : `Screen ${n}`, kind, background: 'black', display: null,
      });
    });

  const removeScreen = (id: ID) =>
    edit((d) => {
      d.screens = d.screens.filter((s) => s.id !== id);
      for (const l of d.looks) delete l.screens[id];
    });

  const patchLook = (screenId: ID, fn: (sl: ScreenLook) => void) =>
    edit((d) => {
      const l = d.looks.find((x) => x.id === look.id);
      if (!l) return;
      l.screens[screenId] ??= fullScreenLook();
      fn(l.screens[screenId]);
    });

  return (
    <Modal title="Screens and looks" onClose={() => setUI({ dialog: null })} width={1000}>
      <div className="seg dialog-tabs" role="tablist" aria-label="Screens and looks">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'masks' && <MasksPanel maskId={maskId} onSelect={setMaskId} />}

      {tab === 'screens' && (
      <>
      <table className="grid-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Shows</th>
            <th>Background</th>
            {desktop && <th>Display</th>}
            {base && <th>Network address</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {screens.map((s) => {
            const lastOfKind = screens.filter((x) => x.kind === s.kind).length <= 1;
            return (
              <tr key={s.id}>
                <td>
                  <span className="screen-name">
                    {s.kind === 'stage' ? <MonitorSpeaker size={14} /> : <Monitor size={14} />}
                    <InlineEdit value={s.name} onCommit={(name) => patchScreen(s.id, { name })} />
                  </span>
                </td>
                <td className="muted">
                  {s.kind === 'stage' ? (
                    <span className="row tight">
                      <select
                        value={stageLayouts.find((l) => l.id === s.stageLayoutId)?.id ?? stageLayouts[0]?.id ?? ''}
                        aria-label={`${s.name} layout`}
                        title="Stage layout"
                        onChange={(e) => patchScreen(s.id, { stageLayoutId: e.target.value })}
                      >
                        {stageLayouts.map((l) => (
                          <option key={l.id} value={l.id}>{l.name}</option>
                        ))}
                      </select>
                      <button className="icon-btn" title="Edit stage layouts" aria-label="Edit stage layouts" onClick={() => setUI({ dialog: 'stage' })}>
                        <LayoutDashboard size={14} />
                      </button>
                    </span>
                  ) : (
                    'Audience layers'
                  )}
                </td>
                <td>
                  {s.kind === 'audience' ? (
                    <select
                      value={s.background}
                      aria-label={`${s.name} background`}
                      onChange={(e) => patchScreen(s.id, { background: e.target.value as Screen['background'] })}
                    >
                      <option value="black">Black</option>
                      <option value="transparent">Transparent (key over video)</option>
                      <option value="green">Chroma green</option>
                    </select>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                {desktop && (
                  <td>
                    <select
                      value={s.display ?? ''}
                      aria-label={`${s.name} display`}
                      onChange={(e) => patchScreen(s.id, { display: e.target.value === '' ? null : Number(e.target.value) })}
                    >
                      <option value="">Window</option>
                      {displays.map((d, i) => (
                        <option key={d.id} value={d.id}>
                          Display {i + 1} — {d.label || `${d.width}×${d.height}`}{d.primary ? ' (main)' : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                )}
                {base && <td><code className="token">{`${base}/${s.id}`}</code></td>}
                <td>
                  <button
                    className="icon-btn"
                    aria-label={`Delete ${s.name}`}
                    disabled={lastOfKind}
                    title={lastOfKind ? 'At least one screen of each kind is kept' : 'Delete screen'}
                    onClick={() => removeScreen(s.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="row">
        <button className="btn subtle" onClick={() => addScreen('audience')}><Plus size={14} /> Audience screen</button>
        <button className="btn subtle" onClick={() => addScreen('stage')}><Plus size={14} /> Stage screen</button>
      </div>
      {!desktop && !base && (
        <p className="hint">Open a screen from the toolbar and drag its window to the right display. The desktop app can pin each screen to a display.</p>
      )}
      </>
      )}

      {tab === 'looks' && (
      <>
      <p className="hint">
        A look decides which layers reach each audience screen, how slide text is styled there, and whether the screen is
        masked. Switch looks live from the preview panel — full-screen lyrics in the room while the stream gets lower
        thirds, or announcements looping in the lobby while the room follows the service.
      </p>
      <div className="looks">
        <div className="theme-list">
          {looks.map((l) => (
            <button key={l.id} className={`side-row ${l.id === look.id ? 'active' : ''}`} onClick={() => setLookId(l.id)}>
              <span className="grow ellipsis">{l.name}</span>
              {l.id === liveLookId && <span className="badge live">LIVE</span>}
            </button>
          ))}
          <button
            className="btn subtle add-row"
            onClick={() => {
              const copy: Look = { ...clone(look), id: uid(), name: `${look.name} copy` };
              edit((d) => void d.looks.push(copy));
              setLookId(copy.id);
            }}
          >
            <Plus size={14} /> Duplicate look
          </button>
        </div>
        <div className="look-edit">
          <div className="row look-head">
            <InlineEdit
              className="edit-title"
              value={look.name}
              onCommit={(name) => edit((d) => void (d.looks.find((l) => l.id === look.id)!.name = name))}
            />
            <span className="grow" />
            {look.id !== liveLookId && (
              <button className="btn" onClick={() => edit((d) => void (d.settings.lookId = look.id))}>Make live</button>
            )}
            <button
              className="icon-btn"
              aria-label="Delete look"
              disabled={looks.length <= 1}
              onClick={() => {
                const next = looks.find((l) => l.id !== look.id)!;
                edit((d) => {
                  d.looks = d.looks.filter((l) => l.id !== look.id);
                  if (d.settings.lookId === look.id) d.settings.lookId = next.id;
                });
                setLookId(next.id);
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
          <table className="grid-table">
            <thead>
              <tr>
                <th>Screen</th>
                {LAYERS.map((l) => (
                  <th key={l.id} className="tick" title={l.label}>{l.short ?? l.label}</th>
                ))}
                <th>Slide text style</th>
                <th>Mask</th>
              </tr>
            </thead>
            <tbody>
              {audience.map((s) => {
                const sl = screenLook(look, s.id);
                return (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    {LAYERS.map((l) => (
                      <td key={l.id} className="tick">
                        <input
                          type="checkbox"
                          aria-label={`${s.name}: ${l.label}`}
                          checked={sl.layers[l.id as LayerId]}
                          onChange={(e) => patchLook(s.id, (x) => void (x.layers[l.id as LayerId] = e.target.checked))}
                        />
                      </td>
                    ))}
                    <td>
                      <select
                        value={sl.themeId ?? ''}
                        aria-label={`${s.name}: slide text style`}
                        onChange={(e) => patchLook(s.id, (x) => void (x.themeId = e.target.value || null))}
                      >
                        <option value="">As designed</option>
                        {themes.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        value={sl.maskId ?? ''}
                        aria-label={`${s.name}: mask`}
                        onChange={(e) => {
                          patchLook(s.id, (x) => void (x.maskId = e.target.value || null));
                          // The mask just picked is the one to adjust if the operator opens Masks next.
                          if (e.target.value) setMaskId(e.target.value);
                        }}
                      >
                        <option value="">None</option>
                        {masks.map((m) => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}
    </Modal>
  );
}
