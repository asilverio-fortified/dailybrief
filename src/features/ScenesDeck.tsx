import { useState } from 'react';
import { Camera, EyeOff, Play, Plus, X } from 'lucide-react';
import type { ID, MediaItem, Scene } from '../types';
import { useApp } from '../store/store';
import { MediaThumb } from '../engine/SlideView';
import { audienceScreens, describeScene, mediaAt, newScene, sceneFromLive, sceneIsLive, screenTarget, type MediaTarget } from '../lib/scenes';
import { InlineEdit, Modal, useContextMenu } from './ui';

interface Picking {
  sceneId: ID;
  /** null = the "every screen" row */
  screenId: ID | null;
}

/**
 * The scenes grid: a row for every screen, a column for every scene. A column
 * is one button for the whole room — each screen its own picture — and any
 * single cell can be sent to its screen by itself.
 */
export function ScenesDeck() {
  const scenes = useApp((s) => s.doc.scenes);
  const media = useApp((s) => s.doc.media);
  const allScreens = useApp((s) => s.doc.screens);
  const live = useApp((s) => s.live);
  const { edit, triggerScene, triggerMedia, clearMediaAt } = useApp.getState();
  const [picking, setPicking] = useState<Picking | null>(null);
  const [openMenu, menuEl] = useContextMenu();
  const screens = audienceScreens(allScreens);
  const visual = media.filter((m) => m.kind !== 'audio');
  const doc = { media, screens: allScreens };
  const rows: { id: ID | null; name: string; target: MediaTarget }[] = [
    { id: null, name: 'Every screen', target: 'media' },
    ...screens.map((sc) => ({ id: sc.id, name: sc.name, target: screenTarget(sc.id) })),
  ];
  const anythingLive = !!live.media || Object.keys(live.screenMedia).length > 0;

  const mutate = (sceneId: ID, fn: (sc: Scene) => void) =>
    edit((d) => {
      const sc = d.scenes.find((x) => x.id === sceneId);
      if (sc) fn(sc);
    });
  const assign = (at: Picking, mediaId: ID | null) =>
    mutate(at.sceneId, (sc) => {
      if (at.screenId === null) sc.all = mediaId;
      else if (mediaId) sc.screens[at.screenId] = mediaId;
      else delete sc.screens[at.screenId];
    });
  const itemAt = (scene: Scene, screenId: ID | null): MediaItem | undefined => {
    const id = screenId === null ? scene.all : scene.screens[screenId];
    return visual.find((m) => m.id === id);
  };
  const pickingScene = picking && scenes.find((sc) => sc.id === picking.sceneId);
  const pickingRow = picking && rows.find((r) => r.id === picking.screenId);

  return (
    <div className="dock-body scenes">
      <div className="scene-grid" style={{ gridTemplateColumns: `148px repeat(${scenes.length}, 112px) 150px` }} role="grid" aria-label="Scenes">
        <div className="scene-corner">
          <span className="panel-sub">Screens ↓ · Scenes →</span>
        </div>
        {scenes.map((sc) => {
          const on = sceneIsLive(sc, doc, live);
          return (
            <div key={sc.id} className={`scene-head ${on ? 'live' : ''}`} data-scene={sc.id} style={{ ['--scene' as string]: sc.color }} title={describeScene(sc, doc)}>
              <button className="scene-go" aria-label={`Take ${sc.name} live`} aria-pressed={on} onClick={() => triggerScene(sc.id)}>
                <Play size={13} />
              </button>
              <InlineEdit className="scene-name ellipsis" value={sc.name} onCommit={(name) => mutate(sc.id, (x) => void (x.name = name))} />
              <button className="icon-btn scene-x" aria-label={`Delete scene ${sc.name}`} title="Delete this scene" onClick={() => edit((d) => void (d.scenes = d.scenes.filter((x) => x.id !== sc.id)))}>
                <X size={12} />
              </button>
            </div>
          );
        })}
        <div className="scene-add">
          <button
            className="btn subtle"
            onClick={() => {
              const sc = newScene(useApp.getState().doc);
              edit((d) => void d.scenes.push(sc));
            }}
          >
            <Plus size={14} /> New scene
          </button>
        </div>

        {rows.map((row, r) => {
          const cur = mediaAt(live, row.target);
          const off = row.id !== null && live.screens[row.id] && !live.screens[row.id].layers.media;
          return (
            <div key={row.id ?? 'all'} className="scene-row" role="row" data-row={row.id ?? 'all'}>
              <div className={`scene-row-head ${cur ? 'live' : ''}`}>
                <span className="ellipsis" title={row.name}>{row.name}</span>
                {off && (
                  <span className="scene-off" title="The look in use keeps media off this screen. Change the look to see media here.">
                    <EyeOff size={12} />
                  </span>
                )}
                {cur && (
                  <button
                    className="icon-btn"
                    aria-label={row.id === null ? 'Clear the media every screen shares' : `Clear ${row.name}'s own media`}
                    title={row.id === null ? `Showing ${cur.item.name} — click to clear` : `Showing ${cur.item.name} — click to go back to what every screen shows`}
                    onClick={() => clearMediaAt(row.target)}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              {scenes.map((sc) => {
                const item = itemAt(sc, row.id);
                const inherited = !item && row.id !== null ? itemAt(sc, null) : undefined;
                const at = { sceneId: sc.id, screenId: row.id };
                if (!item) {
                  return (
                    <button
                      key={sc.id}
                      className={`scene-cell empty ${inherited ? 'inherits' : ''}`}
                      aria-label={`Choose media for ${row.name} in ${sc.name}`}
                      title={inherited ? `Same as every screen (${inherited.name}) — click to give ${row.name} something different` : 'Choose media'}
                      onClick={() => setPicking(at)}
                    >
                      {inherited && <MediaThumb item={inherited} />}
                      <Plus size={14} />
                    </button>
                  );
                }
                return (
                  <button
                    key={sc.id}
                    className={`scene-cell ${cur?.item.id === item.id ? 'live' : ''}`}
                    aria-label={`${item.name}: send to ${row.name}`}
                    title={`${item.name} — click to send it to ${row.id === null ? 'every screen' : row.name} now; right-click to change`}
                    onClick={() => triggerMedia(item.id, false, row.id)}
                    onContextMenu={(e) =>
                      openMenu(e, [
                        { label: 'Change…', onClick: () => setPicking(at) },
                        { label: row.id === null ? 'Nothing here' : 'Same as every screen', onClick: () => assign(at, null) },
                      ])
                    }
                  >
                    <MediaThumb item={item} />
                    <span className="scene-cell-name ellipsis">{item.name}</span>
                  </button>
                );
              })}
              {r === 0 ? (
                <div className="scene-add">
                  <button
                    className="btn subtle"
                    disabled={!anythingLive}
                    title={anythingLive ? 'Make a scene of what the screens are showing now' : 'Send media to the screens first'}
                    onClick={() => {
                      const sc = sceneFromLive(useApp.getState().doc, useApp.getState().live);
                      edit((d) => void d.scenes.push(sc));
                    }}
                  >
                    <Camera size={14} /> Save what is live
                  </button>
                </div>
              ) : (
                <div />
              )}
            </div>
          );
        })}
      </div>
      {!scenes.length && (
        <p className="hint pad">
          A scene is one button for every screen: a background for the room and something different on the side screens, say.
          Make one here, or send media to the screens and save what is live.
        </p>
      )}
      {picking && pickingScene && pickingRow && (
        <Modal title={`${pickingRow.name} in ${pickingScene.name}`} onClose={() => setPicking(null)} width={760}>
          <p className="hint">
            {picking.screenId === null
              ? 'What every screen shows in this scene, unless a screen is given something of its own.'
              : `What ${pickingRow.name} shows in this scene instead of what every screen shows.`}
          </p>
          <div className="media-bin scene-picker">
            <button
              className="media-cell import"
              onClick={() => {
                assign(picking, null);
                setPicking(null);
              }}
            >
              <span>{picking.screenId === null ? 'Nothing' : 'Same as every screen'}</span>
            </button>
            {visual.map((m) => (
              <button
                key={m.id}
                className={`media-cell ${itemAt(pickingScene, picking.screenId)?.id === m.id ? 'live' : ''}`}
                onClick={() => {
                  assign(picking, m.id);
                  setPicking(null);
                }}
              >
                <MediaThumb item={m} />
                <span className="media-name ellipsis">{m.name}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {menuEl}
    </div>
  );
}
