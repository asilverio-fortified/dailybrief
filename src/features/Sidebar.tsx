import { useMemo, useState } from 'react';
import { BookOpen, FileText, GripVertical, Library, ListMusic, Megaphone, Music, Plus, Search } from 'lucide-react';
import type { ID, Playlist, Presentation } from '../types';
import { useApp } from '../store/store';
import { clone, cloneSlide, PALETTE, uid } from '../lib/util';
import { InlineEdit, useContextMenu, type MenuItem } from './ui';

function categoryIcon(p: Presentation) {
  if (p.destination === 'announcements') return <Megaphone size={14} />;
  if (p.category === 'song') return <Music size={14} />;
  if (p.category === 'scripture') return <BookOpen size={14} />;
  return <FileText size={14} />;
}

export function duplicatePresentation(p: Presentation): Presentation {
  const copy: Presentation = clone(p);
  copy.id = uid();
  copy.title = `${p.title} copy`;
  const idMap = new Map<ID, ID>();
  copy.groups = copy.groups.map((g) => {
    const id = uid();
    idMap.set(g.id, id);
    return { ...g, id, slides: g.slides.map(cloneSlide) };
  });
  copy.arrangements = copy.arrangements.map((a) => {
    const id = uid();
    if (copy.activeArrangementId === a.id) copy.activeArrangementId = id;
    return { ...a, id, groupIds: a.groupIds.map((gid) => idMap.get(gid) ?? gid) };
  });
  copy.createdAt = copy.updatedAt = Date.now();
  return copy;
}

export function Sidebar() {
  const doc = useApp((s) => s.doc);
  const ui = useApp((s) => s.ui);
  const liveId = useApp((s) => s.live.slide?.presentationId ?? null);
  const loopId = useApp((s) => s.live.announcement?.presentationId ?? null);
  const { edit, setUI, openPresentation } = useApp.getState();
  const [openMenu, menuEl] = useContextMenu();
  const [quickAdd, setQuickAdd] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const playlist: Playlist | null = doc.playlists.find((p) => p.id === ui.playlistId) ?? null;

  const library = useMemo(() => {
    const q = ui.search.trim().toLowerCase();
    return Object.values(doc.presentations)
      .filter((p) => !q || p.title.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [doc.presentations, ui.search]);

  const quickMatches = useMemo(() => {
    const q = quickAdd.trim().toLowerCase();
    if (!q) return [];
    return Object.values(doc.presentations)
      .filter((p) => p.title.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title))
      .slice(0, 8);
  }, [doc.presentations, quickAdd]);

  const addPlaylist = () => {
    const id = uid();
    edit((d) => void d.playlists.push({ id, name: 'New Playlist', items: [] }));
    setUI({ playlistId: id });
  };

  const addToPlaylist = (playlistId: ID, presentationId: ID) =>
    edit((d) => {
      d.playlists.find((p) => p.id === playlistId)?.items.push({ id: uid(), type: 'presentation', presentationId });
    });

  const deletePresentation = (p: Presentation) => {
    if (!confirm(`Delete “${p.title}” from the library? It will also be removed from every playlist.`)) return;
    edit((d) => {
      delete d.presentations[p.id];
      for (const pl of d.playlists) {
        pl.items = pl.items.filter((it) => !(it.type === 'presentation' && it.presentationId === p.id));
      }
    });
    if (ui.presentationId === p.id) setUI({ presentationId: null, playlistItemId: null, slideId: null });
  };

  const presentationMenu = (p: Presentation): MenuItem[] => [
    ...doc.playlists.map((pl) => ({ label: `Add to “${pl.name}”`, onClick: () => addToPlaylist(pl.id, p.id) })),
    { label: '', separator: true },
    {
      label: 'Duplicate',
      onClick: () => {
        const copy = duplicatePresentation(p);
        edit((d) => void (d.presentations[copy.id] = copy));
        openPresentation(copy.id);
      },
    },
    { label: 'Delete from Library', danger: true, onClick: () => deletePresentation(p) },
  ];

  const moveItem = (from: number, to: number) =>
    edit((d) => {
      const pl = d.playlists.find((x) => x.id === ui.playlistId);
      if (!pl || from === to) return;
      const [it] = pl.items.splice(from, 1);
      pl.items.splice(to > from ? to - 1 : to, 0, it);
    });

  return (
    <aside className="sidebar">
      <div className="side-section">
        <div className="side-head">
          <span>Playlists</span>
          <button className="icon-btn" onClick={addPlaylist} title="New playlist" aria-label="New playlist"><Plus size={15} /></button>
        </div>
        <div className="side-list side-sources">
          <button className={`side-row ${ui.playlistId === null ? 'active' : ''}`} onClick={() => setUI({ playlistId: null })}>
            <Library size={14} />
            <span className="grow">Library</span>
            <span className="count">{Object.keys(doc.presentations).length}</span>
          </button>
          {doc.playlists.map((pl) => (
            <button
              key={pl.id}
              className={`side-row ${ui.playlistId === pl.id ? 'active' : ''}`}
              onClick={() => setUI({ playlistId: pl.id })}
              onContextMenu={(e) =>
                openMenu(e, [
                  {
                    label: 'Duplicate',
                    onClick: () =>
                      edit((d) => {
                        d.playlists.push({ id: uid(), name: `${pl.name} copy`, items: pl.items.map((i) => ({ ...i, id: uid() })) });
                      }),
                  },
                  {
                    label: 'Delete playlist',
                    danger: true,
                    onClick: () => {
                      if (!confirm(`Delete playlist “${pl.name}”? Presentations stay in the library.`)) return;
                      edit((d) => void (d.playlists = d.playlists.filter((x) => x.id !== pl.id)));
                      if (ui.playlistId === pl.id) setUI({ playlistId: null });
                    },
                  },
                ])
              }
            >
              <ListMusic size={14} />
              <InlineEdit
                className="grow"
                value={pl.name}
                onCommit={(name) => edit((d) => void (d.playlists.find((x) => x.id === pl.id)!.name = name))}
              />
              <span className="count">{pl.items.filter((i) => i.type === 'presentation').length}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="side-section grow">
        <div className="side-head">
          <span>{playlist ? playlist.name : 'Library'}</span>
          {playlist && (
            <button
              className="icon-btn"
              title="Add header"
              aria-label="Add header"
              onClick={() =>
                edit((d) => {
                  d.playlists.find((x) => x.id === playlist.id)!.items.push({
                    id: uid(), type: 'header', title: 'New Section', color: PALETTE[playlist.items.length % PALETTE.length],
                  });
                })
              }
            >
              <Plus size={15} />
            </button>
          )}
        </div>

        {!playlist && (
          <>
            <div className="search-box">
              <Search size={13} />
              <input
                placeholder="Search library"
                value={ui.search}
                onChange={(e) => setUI({ search: e.target.value })}
              />
            </div>
            <div className="side-list">
              {library.map((p) => (
                <button
                  key={p.id}
                  className={`side-row ${ui.presentationId === p.id ? 'active' : ''}`}
                  onClick={() => openPresentation(p.id)}
                  onContextMenu={(e) => openMenu(e, presentationMenu(p))}
                >
                  {categoryIcon(p)}
                  <span className="grow ellipsis">{p.title}</span>
                  {(liveId === p.id || loopId === p.id) && <span className="live-dot" title="Live" />}
                </button>
              ))}
              {!library.length && <div className="empty-hint">No presentations match.</div>}
            </div>
          </>
        )}

        {playlist && (
          <>
            <div className="side-list" onDragOver={(e) => e.preventDefault()}>
              {playlist.items.map((it, i) => {
                const dragProps = {
                  draggable: true,
                  onDragStart: () => setDragIndex(i),
                  onDragEnd: () => {
                    setDragIndex(null);
                    setDropIndex(null);
                  },
                  onDragOver: (e: React.DragEvent) => {
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setDropIndex(e.clientY > r.top + r.height / 2 ? i + 1 : i);
                  },
                  onDrop: () => {
                    if (dragIndex !== null && dropIndex !== null) moveItem(dragIndex, dropIndex);
                    setDragIndex(null);
                    setDropIndex(null);
                  },
                };
                const dropClass = dropIndex === i ? 'drop-before' : dropIndex === i + 1 && i === playlist.items.length - 1 ? 'drop-after' : '';
                const remove = () =>
                  edit((d) => {
                    const pl = d.playlists.find((x) => x.id === playlist.id)!;
                    pl.items = pl.items.filter((x) => x.id !== it.id);
                  });
                if (it.type === 'header') {
                  return (
                    <div
                      key={it.id}
                      className={`side-header-row ${dropClass}`}
                      {...dragProps}
                      onContextMenu={(e) =>
                        openMenu(e, [
                          ...PALETTE.slice(0, 8).map((c) => ({
                            label: 'Colour',
                            swatch: c,
                            onClick: () =>
                              edit((d) => {
                                const h = d.playlists.find((x) => x.id === playlist.id)!.items.find((x) => x.id === it.id);
                                if (h?.type === 'header') h.color = c;
                              }),
                          })),
                          { label: '', separator: true },
                          { label: 'Remove header', danger: true, onClick: remove },
                        ])
                      }
                    >
                      <i className="side-dot" style={{ background: it.color }} />
                      <InlineEdit
                        value={it.title}
                        onCommit={(title) =>
                          edit((d) => {
                            const h = d.playlists.find((x) => x.id === playlist.id)!.items.find((x) => x.id === it.id);
                            if (h?.type === 'header') h.title = title;
                          })
                        }
                      />
                    </div>
                  );
                }
                if (it.type !== 'presentation') return null;
                const p = doc.presentations[it.presentationId];
                if (!p) return null;
                return (
                  <button
                    key={it.id}
                    className={`side-row ${ui.playlistItemId === it.id ? 'active' : ''} ${dropClass}`}
                    {...dragProps}
                    onClick={() => openPresentation(p.id, it.id)}
                    onContextMenu={(e) => openMenu(e, [{ label: 'Remove from Playlist', danger: true, onClick: remove }])}
                  >
                    <GripVertical size={12} className="grip" />
                    {categoryIcon(p)}
                    <span className="grow ellipsis">{p.title}</span>
                    {(liveId === p.id || loopId === p.id) && <span className="live-dot" title="Live" />}
                  </button>
                );
              })}
              {!playlist.items.length && <div className="empty-hint">Empty playlist. Add presentations below.</div>}
            </div>
            <div className="quick-add">
              <div className="search-box">
                <Plus size={13} />
                <input
                  placeholder="Add from library…"
                  value={quickAdd}
                  onChange={(e) => setQuickAdd(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && quickMatches[0]) {
                      addToPlaylist(playlist.id, quickMatches[0].id);
                      setQuickAdd('');
                    }
                    if (e.key === 'Escape') setQuickAdd('');
                  }}
                />
              </div>
              {quickMatches.length > 0 && (
                <div className="quick-results">
                  {quickMatches.map((p) => (
                    <button
                      key={p.id}
                      className="side-row"
                      onClick={() => {
                        addToPlaylist(playlist.id, p.id);
                        setQuickAdd('');
                      }}
                    >
                      {categoryIcon(p)}
                      <span className="grow ellipsis">{p.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {menuEl}
    </aside>
  );
}
