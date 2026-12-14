import { useState } from 'react';
import { Blend, EyeOff, Plus, Repeat, Timer, X, Zap } from 'lucide-react';
import type { ID, Presentation } from '../types';
import { useApp } from '../store/store';
import { ScaledStage } from '../engine/Stage';
import { SlideView } from '../engine/SlideView';
import { activeArrangement, addSlide, applyTheme, flatten, layerOf, nudgeSlide, removeSlide, startGroupAt } from '../lib/presentation';
import { cloneSlide, labelStyle, uid } from '../lib/util';
import { describeAction, MEDIA_DRAG } from '../lib/actions';
import { describeTransition } from '../lib/transitions';
import { InlineEdit, useContextMenu } from './ui';

const ADVANCE_SECONDS = [3, 5, 8, 10, 15, 20, 30, 45, 60, 90, 120];

/** Which layer a presentation plays on, and whether it moves on by itself. */
function PlaybackTools({ p }: { p: Presentation }) {
  const { setAdvance, setDestination } = useApp.getState();
  const adv = p.advance ?? null;
  const choices = adv && !ADVANCE_SECONDS.includes(adv.seconds) ? [...ADVANCE_SECONDS, adv.seconds].sort((a, b) => a - b) : ADVANCE_SECONDS;
  return (
    <>
      <label className="mini-select" title="Announcements play on their own layer, so a loop keeps running while you drive the service">
        <span>Layer</span>
        <select
          aria-label="Layer"
          value={p.destination ?? 'slides'}
          onChange={(e) => setDestination(p.id, e.target.value as 'slides' | 'announcements')}
        >
          <option value="slides">Slides</option>
          <option value="announcements">Announcements</option>
        </select>
      </label>
      <label className="mini-select" title="Move to the next slide automatically">
        <span>Advance</span>
        <select
          aria-label="Advance"
          value={adv?.seconds ?? 0}
          onChange={(e) => {
            const seconds = Number(e.target.value);
            // A loop is what announcements are for; a song should stop at its last slide.
            setAdvance(p.id, seconds ? { seconds, loop: adv?.loop ?? layerOf(p) === 'announcement' } : null);
          }}
        >
          <option value={0}>By hand</option>
          {choices.map((s) => (
            <option key={s} value={s}>Every {s}s</option>
          ))}
        </select>
      </label>
      {adv && (
        <button
          className={`icon-btn ${adv.loop ? 'on' : ''}`}
          title={adv.loop ? 'Loops — click to stop at the last slide' : 'Stops at the last slide — click to loop'}
          aria-label="Loop presentation"
          aria-pressed={adv.loop}
          onClick={() => setAdvance(p.id, { ...adv, loop: !adv.loop })}
        >
          <Repeat size={15} />
        </button>
      )}
    </>
  );
}

const GROUP_NAMES = ['Intro', 'Verse 1', 'Verse 2', 'Verse 3', 'Verse 4', 'Pre-Chorus', 'Chorus', 'Bridge', 'Tag', 'Interlude', 'Outro', 'Blank'];

function ArrangementBar({ p }: { p: Presentation }) {
  const { edit } = useApp.getState();
  const arr = activeArrangement(p);
  const [drag, setDrag] = useState<number | null>(null);
  const mutate = (fn: (pp: Presentation) => void) => edit((d) => fn(d.presentations[p.id]));

  return (
    <div className="arr-bar">
      <label className="arr-select">
        <span>Arrangement</span>
        <select
          value={p.activeArrangementId ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '__new') {
              const id = uid();
              mutate((pp) => {
                pp.arrangements.push({ id, name: `Arrangement ${pp.arrangements.length + 1}`, groupIds: pp.groups.map((g) => g.id) });
                pp.activeArrangementId = id;
              });
            } else {
              mutate((pp) => void (pp.activeArrangementId = v || null));
            }
          }}
        >
          <option value="">Master</option>
          {p.arrangements.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
          <option value="__new">+ New arrangement…</option>
        </select>
      </label>

      {arr && (
        <>
          <div className="arr-seq" onDragOver={(e) => e.preventDefault()}>
            {arr.groupIds.map((gid, i) => {
              const g = p.groups.find((x) => x.id === gid);
              if (!g) return null;
              return (
                <span
                  key={`${gid}-${i}`}
                  className="chip"
                  style={labelStyle(g.color)}
                  draggable
                  onDragStart={() => setDrag(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (drag === null || drag === i) return;
                    mutate((pp) => {
                      const a = pp.arrangements.find((x) => x.id === arr.id)!;
                      const [moved] = a.groupIds.splice(drag, 1);
                      a.groupIds.splice(i, 0, moved);
                    });
                    setDrag(null);
                  }}
                >
                  {g.name}
                  <button
                    aria-label={`Remove ${g.name}`}
                    onClick={() => mutate((pp) => void pp.arrangements.find((x) => x.id === arr.id)!.groupIds.splice(i, 1))}
                  >
                    <X size={11} />
                  </button>
                </span>
              );
            })}
            {!arr.groupIds.length && <span className="muted">Click a group below to build the order</span>}
          </div>
          <div className="arr-pool">
            <span className="muted">Add:</span>
            {p.groups.map((g) => (
              <button
                key={g.id}
                className="chip ghost"
                style={{ borderColor: g.color }}
                onClick={() => mutate((pp) => void pp.arrangements.find((x) => x.id === arr.id)!.groupIds.push(g.id))}
              >
                <i style={{ background: g.color }} />
                {g.name}
              </button>
            ))}
            <span className="grow" />
            <InlineEdit
              className="arr-name"
              value={arr.name}
              onCommit={(name) => mutate((pp) => void (pp.arrangements.find((x) => x.id === arr.id)!.name = name))}
            />
            <button
              className="btn subtle"
              onClick={() =>
                mutate((pp) => {
                  pp.arrangements = pp.arrangements.filter((x) => x.id !== arr.id);
                  pp.activeArrangementId = null;
                })
              }
            >
              Delete
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function ShowView() {
  const pid = useApp((s) => s.ui.presentationId);
  const p = useApp((s) => (pid ? s.doc.presentations[pid] : undefined));
  const themes = useApp((s) => s.doc.themes);
  const thumb = useApp((s) => s.doc.settings.thumbSize);
  const selected = useApp((s) => s.ui.slideId);
  // The slide this presentation has live, on whichever layer it plays on.
  const liveSlide = useApp((s) => (p ? s.live[layerOf(p)] : null));
  const doc = useApp((s) => s.doc);
  const { edit, goLive, setUI } = useApp.getState();
  const [openMenu, menuEl] = useContextMenu();
  const [dropOn, setDropOn] = useState<number | null>(null);

  if (!p) {
    return (
      <section className="center empty-state">
        <h2>No presentation selected</h2>
        <p>Pick one from the library or a playlist, or create a new one with <b>New</b> in the toolbar.</p>
      </section>
    );
  }

  const flat = flatten(p);
  const theme = themes.find((t) => t.id === p.themeId) ?? null;
  const mutate = (fn: (pp: Presentation) => void) => edit((d) => fn(d.presentations[p.id]));
  const liveIndex = liveSlide?.presentationId === p.id ? liveSlide.index : -1;

  /** Media dragged from the bin becomes an action on the slide it lands on. */
  const dropMedia = (slideId: ID, mediaId: ID) => {
    const item = doc.media.find((m) => m.id === mediaId);
    if (!item) return;
    const type = item.kind === 'audio' ? ('audio' as const) : ('media' as const);
    mutate((pp) => {
      for (const g of pp.groups)
        for (const s of g.slides)
          if (s.id === slideId) {
            // One background and one track per slide: a new one replaces the old.
            s.actions = [...(s.actions ?? []).filter((a) => a.type !== type), { id: uid(), type, mediaId }];
          }
    });
  };

  const slideMenu = (slideId: ID, index: number, enabled: boolean) => [
    { label: 'Edit slide', onClick: () => setUI({ view: 'edit', slideId, elementId: null, editTarget: { kind: 'slide' } }) },
    { label: 'Actions and timing…', onClick: () => setUI({ slideId, dialog: 'slideActions' }) },
    { label: 'Transition…', onClick: () => setUI({ slideId, dialog: 'transition', transitionFor: { kind: 'slide', presentationId: p.id, slideId } }) },
    {
      label: 'New slide after',
      onClick: () => {
        let id = '';
        mutate((pp) => void (id = addSlide(pp, slideId, theme)));
        setUI({ slideId: id });
      },
    },
    {
      label: 'Duplicate',
      onClick: () =>
        mutate((pp) => {
          for (const g of pp.groups) {
            const i = g.slides.findIndex((s) => s.id === slideId);
            if (i >= 0) g.slides.splice(i + 1, 0, cloneSlide(g.slides[i]));
          }
        }),
    },
    { label: 'Move earlier', disabled: index === 0, onClick: () => mutate((pp) => nudgeSlide(pp, slideId, -1)) },
    { label: 'Move later', disabled: index === flat.length - 1, onClick: () => mutate((pp) => nudgeSlide(pp, slideId, 1)) },
    {
      label: enabled ? 'Disable (skip when advancing)' : 'Enable',
      onClick: () =>
        mutate((pp) => {
          for (const g of pp.groups) for (const s of g.slides) if (s.id === slideId) s.enabled = !s.enabled;
        }),
    },
    { label: '', separator: true },
    ...GROUP_NAMES.map((name) => ({
      label: `Start “${name}” here`,
      onClick: () => mutate((pp) => startGroupAt(pp, slideId, name)),
    })),
    { label: '', separator: true },
    { label: 'Delete slide', danger: true, onClick: () => mutate((pp) => removeSlide(pp, slideId)) },
  ];

  return (
    <section className="center show-view">
      <header className="pres-head">
        <div className="pres-title">
          <InlineEdit value={p.title} onCommit={(title) => mutate((pp) => void (pp.title = title))} />
          <span className="muted">{flat.length} slide{flat.length === 1 ? '' : 's'}</span>
        </div>
        <div className="pres-tools">
          <PlaybackTools p={p} />
          <button
            className={`btn subtle pres-transition ${p.transition ? 'on' : ''}`}
            aria-label="Presentation transition"
            title={p.transition ? `This presentation's own transition: ${describeTransition(p.transition)}` : 'Slides arrive with the show\'s transition — click to give this presentation its own'}
            onClick={() => setUI({ dialog: 'transition', transitionFor: { kind: 'presentation', presentationId: p.id } })}
          >
            <Blend size={14} />
            <span>{p.transition ? describeTransition(p.transition) : 'Transition'}</span>
          </button>
          <label className="mini-select">
            <span>Theme</span>
            <select
              value=""
              onChange={(e) => {
                const t = themes.find((x) => x.id === e.target.value);
                if (t) mutate((pp) => applyTheme(pp, t));
              }}
            >
              <option value="" disabled>{theme ? theme.name : 'Apply…'}</option>
              {themes.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
          <input
            className="zoom"
            type="range"
            min={140}
            max={420}
            step={10}
            value={thumb}
            title="Thumbnail size"
            aria-label="Thumbnail size"
            onChange={(e) => edit((d) => void (d.settings.thumbSize = Number(e.target.value)), 'thumb')}
          />
        </div>
      </header>

      <ArrangementBar p={p} />

      <div className="slide-grid" style={{ ['--thumb' as string]: `${thumb}px` }}>
        {flat.map((f) => (
          <button
            key={`${f.index}-${f.slide.id}`}
            className={`slide-cell ${f.index === liveIndex ? 'live' : ''} ${selected === f.slide.id && liveSlide?.slideId !== f.slide.id ? 'selected' : ''} ${f.slide.enabled ? '' : 'disabled'} ${f.firstOfGroup ? 'group-start' : ''}`}
            data-slide-index={f.index}
            aria-current={f.index === liveIndex ? 'true' : undefined}
            data-drop={dropOn === f.index || undefined}
            onClick={() => goLive(p.id, f.index)}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(MEDIA_DRAG)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (dropOn !== f.index) setDropOn(f.index);
            }}
            onDragLeave={() => setDropOn((i) => (i === f.index ? null : i))}
            onDrop={(e) => {
              const mediaId = e.dataTransfer.getData(MEDIA_DRAG);
              setDropOn(null);
              if (!mediaId) return;
              e.preventDefault();
              dropMedia(f.slide.id, mediaId);
            }}
            onContextMenu={(e) => {
              setUI({ slideId: f.slide.id });
              openMenu(e, slideMenu(f.slide.id, f.index, f.slide.enabled));
            }}
          >
            <ScaledStage width={thumb} className="checker">
              <SlideView slide={f.slide} />
            </ScaledStage>
            <div className="cell-foot" style={labelStyle(f.group.color)}>
              <span className="num">{f.index + 1}</span>
              {f.index === liveIndex && <span className="live-tag">Live</span>}
              <span className="grow ellipsis">{f.group.name}</span>
              {typeof f.slide.advance === 'number' && (
                <span className="cell-badge" data-badge="timing" title={`Goes to the next slide after ${f.slide.advance} s`}>
                  <Timer size={11} />
                  {f.slide.advance}s
                </span>
              )}
              {f.slide.transition && (
                <span className="cell-badge" data-badge="transition" title={`Arrives with its own transition: ${describeTransition(f.slide.transition)}`}>
                  <Blend size={11} />
                </span>
              )}
              {!!f.slide.actions?.length && (
                <span
                  className="cell-badge"
                  data-badge="actions"
                  title={f.slide.actions.map((a) => describeAction(a, doc) ?? 'Missing target').join('\n')}
                >
                  <Zap size={11} />
                  {f.slide.actions.length}
                </span>
              )}
              {!f.slide.enabled && <EyeOff size={12} />}
              {f.firstOfGroup && f.group.hotkey && <kbd>{f.group.hotkey.toUpperCase()}</kbd>}
            </div>
          </button>
        ))}
        <button
          className="slide-cell add-cell"
          style={{ width: thumb }}
          onClick={() => {
            let id = '';
            mutate((pp) => void (id = addSlide(pp, null, theme)));
            setUI({ view: 'edit', slideId: id, elementId: null, editTarget: { kind: 'slide' } });
          }}
          title="Add slide"
        >
          <Plus size={22} />
          <span>Add slide</span>
        </button>
      </div>
      {menuEl}
    </section>
  );
}
