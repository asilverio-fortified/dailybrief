import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, LayoutDashboard, Pause, Play, Send, SlidersHorizontal, X } from 'lucide-react';
import type { LiveSlide, LiveState, Screen } from '../types';
import type { SlideLayer } from '../lib/presentation';
import { useApp } from '../store/store';
import { FitStage } from '../engine/Stage';
import { OutputView } from '../engine/Output';
import { StageView } from '../engine/StageDisplay';
import { labelStyle, slideText } from '../lib/util';
import { MEDIA_DRAG } from '../lib/actions';
import { mediaSlots, screenTarget } from '../lib/scenes';
import { describeTransition } from '../lib/transitions';
import { Transport } from './Transport';

function ClearButton({ label, hotkey, active, onClick, all }: {
  label: string;
  hotkey: string;
  active: boolean;
  onClick: () => void;
  all?: boolean;
}) {
  return (
    <button className={`clear-btn ${active ? 'active' : ''} ${all ? 'all' : ''}`} onClick={onClick} title={`Clear ${label} (${hotkey})`}>
      <span>{label}</span>
      <kbd>{hotkey}</kbd>
    </button>
  );
}

/** How long until a self-advancing slide moves on. Driven by the clock, so it survives re-renders. */
function AutoProgress({ auto }: { auto: LiveSlide['auto'] }) {
  const style = useMemo(
    () => (auto ? { animationDuration: `${auto.ms}ms`, animationDelay: `${Math.min(0, auto.at - auto.ms - Date.now())}ms` } : undefined),
    [auto],
  );
  return <div className="auto-bar">{auto && <i key={auto.at} style={style} />}</div>;
}

/** Hold / resume for a layer whose presentation advances by itself. */
function AutoToggle({ layer, what }: { layer: SlideLayer; what: string }) {
  const paused = useApp((s) => s.autoPaused[layer]);
  const { setAutoPaused } = useApp.getState();
  return (
    <button
      className="btn transport-play"
      title={paused ? 'Resume advancing' : 'Hold on this slide'}
      aria-label={paused ? `Resume ${what}` : `Hold ${what}`}
      onClick={() => setAutoPaused(layer, !paused)}
    >
      {paused ? <Play size={15} /> : <Pause size={15} />}
    </button>
  );
}

/** What the announcement layer is showing, with its own controls. */
function AnnouncementStrip() {
  const cur = useApp((s) => s.live.announcement);
  const timed = useApp((s) => !!(cur && s.doc.presentations[cur.presentationId]?.advance));
  const { step } = useApp.getState();
  if (!cur) return null;
  return (
    <div className="media-transport announcement" role="group" aria-label="Announcements">
      <div className="transport-head">
        <span className="panel-sub">Announcements</span>
        <span className="ellipsis">{cur.presentationTitle}</span>
        <span className="transport-time">{cur.index + 1}<em> / {cur.total}</em></span>
      </div>
      {timed && <AutoProgress auto={cur.auto} />}
      <div className="transport-buttons">
        <button className="icon-btn" title="Previous announcement" aria-label="Previous announcement" onClick={() => step('announcement', -1)}>
          <ChevronLeft size={16} />
        </button>
        {timed && <AutoToggle layer="announcement" what="announcements" />}
        <button className="icon-btn" title="Next announcement" aria-label="Next announcement" onClick={() => step('announcement', 1)}>
          <ChevronRight size={16} />
        </button>
        <span className="grow" />
        <span className="muted ellipsis">{slideText(cur.slide).split('\n')[0]}</span>
      </div>
    </div>
  );
}

/**
 * One audience screen as it looks right now. Media dragged from the bin and
 * dropped here goes to this screen alone.
 */
function ScreenPreview({ screen, live, named }: { screen: Screen; live: LiveState; named: boolean }) {
  const [over, setOver] = useState(false);
  const own = live.screenMedia[screen.id];
  const { triggerMedia, clearMediaAt } = useApp.getState();
  return (
    <div
      className={`screen-preview ${over ? 'drop' : ''}`}
      data-screen={screen.id}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(MEDIA_DRAG)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        const mediaId = e.dataTransfer.getData(MEDIA_DRAG);
        setOver(false);
        if (!mediaId) return;
        e.preventDefault();
        triggerMedia(mediaId, false, screen.id);
      }}
    >
      <FitStage className="preview-stage">
        <OutputView key={screen.id} live={live} screen={live.screens[screen.id]} preview />
      </FitStage>
      {(named || own) && (
        <div className="screen-preview-foot">
          {named && <span className="screen-preview-name ellipsis">{screen.name}</span>}
          {own && (
            <span className="own-media" title={`${screen.name} is showing its own media instead of what every screen shows`}>
              <span className="ellipsis">{named ? own.item.name : `Own media: ${own.item.name}`}</span>
              <button className="icon-btn" aria-label={`Clear ${screen.name}'s own media`} title="Back to what every screen shows" onClick={() => clearMediaAt(screenTarget(screen.id))}>
                <X size={12} />
              </button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function PreviewPanel() {
  const live = useApp((s) => s.live);
  const settings = useApp((s) => s.doc.settings);
  const screens = useApp((s) => s.doc.screens);
  const looks = useApp((s) => s.doc.looks);
  const stageLayouts = useApp((s) => s.doc.stageLayouts);
  const { clear, next, prev, setStageMessage, edit, setUI } = useApp.getState();
  const [draft, setDraft] = useState('');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const audience = screens.filter((sc) => sc.kind === 'audience');
  const shown = audience.find((sc) => sc.id === previewId) ?? audience[0];
  // Every audience screen side by side, to see different media on different screens at once.
  const everything = previewId === 'all' && audience.length > 1;
  const anyMedia = !!live.media || Object.keys(live.screenMedia).length > 0;
  const [showStage, setShowStage] = useState(true);
  // The stage preview follows the first stage screen; its layout can be switched from here mid-service.
  const stageScreen = screens.find((sc) => sc.kind === 'stage');
  const stageLayout = stageLayouts.find((l) => l.id === stageScreen?.stageLayoutId) ?? stageLayouts[0];
  const anything = !!(live.slide || live.announcement || anyMedia || live.video || live.props.length || live.message || live.audio);
  // Timed by the presentation, or by this slide's own timing.
  const slideTimed = useApp((s) => !!(live.slide && (s.doc.presentations[live.slide.presentationId]?.advance || typeof live.slide.slide.advance === 'number')));

  return (
    <aside className="preview-panel">
      <div className="panel-label">
        {audience.length > 1 ? (
          <div className="seg preview-tabs" role="tablist" aria-label="Preview screen">
            {audience.map((sc) => (
              <button key={sc.id} role="tab" aria-selected={!everything && sc.id === shown.id} className={!everything && sc.id === shown.id ? 'on' : ''} onClick={() => setPreviewId(sc.id)}>
                {sc.name}
              </button>
            ))}
            <button role="tab" aria-selected={everything} className={everything ? 'on' : ''} title="Every audience screen side by side" onClick={() => setPreviewId('all')}>
              All
            </button>
          </div>
        ) : (
          <span>{shown?.name ?? 'Audience'}</span>
        )}
        {live.slide || live.announcement ? <span className="badge live">LIVE</span> : <span className="badge">CLEAR</span>}
      </div>
      {everything ? (
        <div className="preview-grid">
          {audience.map((sc) => (
            <ScreenPreview key={sc.id} screen={sc} live={live} named />
          ))}
        </div>
      ) : shown ? (
        <ScreenPreview key={shown.id} screen={shown} live={live} named={false} />
      ) : (
        <FitStage className="preview-stage">
          <OutputView live={live} preview />
        </FitStage>
      )}

      <div className="look-row">
        <span className="panel-sub">Look</span>
        <select
          aria-label="Look"
          value={settings.lookId}
          onChange={(e) => edit((d) => void (d.settings.lookId = e.target.value))}
        >
          {looks.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
        <button className="icon-btn" title="Screens and looks" aria-label="Edit screens and looks" onClick={() => setUI({ dialog: 'screens' })}>
          <SlidersHorizontal size={15} />
        </button>
      </div>

      <div className="clear-row">
        <ClearButton all label="Clear all" hotkey="F1" active={anything} onClick={() => clear('all')} />
        <ClearButton label="Slide" hotkey="F2" active={!!live.slide} onClick={() => clear('slide')} />
        <ClearButton label="Media" hotkey="F3" active={anyMedia} onClick={() => clear('media')} />
        <ClearButton label="Props" hotkey="F4" active={live.props.length > 0} onClick={() => clear('props')} />
        <ClearButton label="Message" hotkey="F5" active={!!live.message} onClick={() => clear('messages')} />
        <ClearButton label="Audio" hotkey="F6" active={!!live.audio} onClick={() => clear('audio')} />
        <ClearButton label="Announce" hotkey="F7" active={!!live.announcement} onClick={() => clear('announcements')} />
        <ClearButton label="Video" hotkey="F8" active={!!live.video} onClick={() => clear('video')} />
      </div>

      {mediaSlots(live).map((v) => (
        <Transport key={v.target} slot={v.target} where={v.screenId ? (live.screens[v.screenId]?.name ?? 'Screen') : undefined} />
      ))}
      <Transport slot="audio" />
      <AnnouncementStrip />

      <div className="transport">
        <button className="btn" onClick={prev} title="Previous slide (←)" aria-label="Previous slide"><ChevronLeft size={18} /></button>
        <div className="transport-info">
          {live.slide ? (
            <>
              <span className="chip small" style={labelStyle(live.slide.groupColor)}>{live.slide.groupName}</span>
              <span className="ellipsis">{live.slide.presentationTitle}</span>
              <span className="muted">{live.slide.index + 1}/{live.slide.total}</span>
            </>
          ) : (
            <span className="muted">Press Space or → to start</span>
          )}
        </div>
        <button className="btn primary" onClick={next} title="Next slide (→ or Space)" aria-label="Next slide"><ChevronRight size={18} /></button>
      </div>
      {slideTimed && (
        <div className="auto-row">
          <AutoProgress auto={live.slide!.auto} />
          <AutoToggle layer="slide" what="slides" />
        </div>
      )}

      <div className="next-up">
        <span className="panel-sub">Next</span>
        <p>{live.slide?.next ? slideText(live.slide.next.slide) || '(blank)' : live.slide ? '— end of presentation —' : ''}</p>
      </div>

      <div className="panel-label">
        <span>Stage display</span>
        <button className="link-btn" onClick={() => setShowStage((v) => !v)}>{showStage ? 'Hide' : 'Show'}</button>
      </div>
      {stageScreen && stageLayout && (
        <div className="look-row">
          <span className="panel-sub">Layout</span>
          <select
            aria-label="Stage layout"
            value={stageLayout.id}
            onChange={(e) => edit((d) => void (d.screens.find((sc) => sc.id === stageScreen.id)!.stageLayoutId = e.target.value))}
          >
            {stageLayouts.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
          <button className="icon-btn" title="Edit stage layouts" aria-label="Edit stage layouts" onClick={() => setUI({ dialog: 'stage' })}>
            <LayoutDashboard size={15} />
          </button>
        </div>
      )}
      {showStage && (
        <FitStage className="preview-stage small">
          <StageView live={live} layout={stageLayout} />
        </FitStage>
      )}

      <form
        className="stage-msg"
        onSubmit={(e) => {
          e.preventDefault();
          setStageMessage(draft);
        }}
      >
        <input placeholder="Message to stage…" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button className="btn" type="submit" title="Send to stage display" aria-label="Send to stage"><Send size={14} /></button>
        {live.stageMessage && (
          <button
            className="btn subtle"
            type="button"
            onClick={() => {
              setStageMessage('');
              setDraft('');
            }}
          >
            Clear
          </button>
        )}
      </form>

      <div className="transition-row" role="group" aria-label="Transitions">
        <button
          className="btn subtle transition-btn"
          aria-label="Slide transition"
          title="How slides arrive — click to change"
          onClick={() => setUI({ dialog: 'transition', transitionFor: { kind: 'slides' } })}
        >
          <small>Slide transition</small>
          <span className="ellipsis">{describeTransition(settings.slideTransition)}</span>
        </button>
        <button
          className="btn subtle transition-btn"
          aria-label="Media transition"
          title="How backgrounds and videos arrive — click to change"
          onClick={() => setUI({ dialog: 'transition', transitionFor: { kind: 'media' } })}
        >
          <small>Media transition</small>
          <span className="ellipsis">{describeTransition(settings.mediaTransition)}</span>
        </button>
      </div>
    </aside>
  );
}
