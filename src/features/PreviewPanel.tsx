import { useState } from 'react';
import { ChevronLeft, ChevronRight, Send, SlidersHorizontal } from 'lucide-react';
import { useApp } from '../store/store';
import { FitStage } from '../engine/Stage';
import { OutputView, StageView } from '../engine/Output';
import { slideText } from '../lib/util';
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

export function PreviewPanel() {
  const live = useApp((s) => s.live);
  const settings = useApp((s) => s.doc.settings);
  const screens = useApp((s) => s.doc.screens);
  const looks = useApp((s) => s.doc.looks);
  const { clear, next, prev, setStageMessage, edit, setUI } = useApp.getState();
  const [draft, setDraft] = useState('');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const audience = screens.filter((sc) => sc.kind === 'audience');
  const shown = audience.find((sc) => sc.id === previewId) ?? audience[0];
  const [showStage, setShowStage] = useState(true);
  const anything = !!(live.slide || live.media || live.props.length || live.message || live.audio);

  return (
    <aside className="preview-panel">
      <div className="panel-label">
        {audience.length > 1 ? (
          <div className="seg preview-tabs" role="tablist" aria-label="Preview screen">
            {audience.map((sc) => (
              <button key={sc.id} role="tab" aria-selected={sc.id === shown.id} className={sc.id === shown.id ? 'on' : ''} onClick={() => setPreviewId(sc.id)}>
                {sc.name}
              </button>
            ))}
          </div>
        ) : (
          <span>{shown?.name ?? 'Audience'}</span>
        )}
        {live.slide ? <span className="badge live">LIVE</span> : <span className="badge">CLEAR</span>}
      </div>
      <FitStage className="preview-stage">
        <OutputView key={shown?.id} live={live} screen={shown ? live.screens[shown.id] : undefined} preview />
      </FitStage>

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
        <button className="icon-btn" title="Screens & Looks" aria-label="Edit screens and looks" onClick={() => setUI({ dialog: 'screens' })}>
          <SlidersHorizontal size={15} />
        </button>
      </div>

      <div className="clear-row">
        <ClearButton all label="Clear All" hotkey="F1" active={anything} onClick={() => clear('all')} />
        <ClearButton label="Slide" hotkey="F2" active={!!live.slide} onClick={() => clear('slide')} />
        <ClearButton label="Media" hotkey="F3" active={!!live.media} onClick={() => clear('media')} />
        <ClearButton label="Props" hotkey="F4" active={live.props.length > 0} onClick={() => clear('props')} />
        <ClearButton label="Message" hotkey="F5" active={!!live.message} onClick={() => clear('messages')} />
        <ClearButton label="Audio" hotkey="F6" active={!!live.audio} onClick={() => clear('audio')} />
      </div>

      <Transport slot="media" />
      <Transport slot="audio" />

      <div className="transport">
        <button className="btn" onClick={prev} title="Previous slide (←)" aria-label="Previous slide"><ChevronLeft size={18} /></button>
        <div className="transport-info">
          {live.slide ? (
            <>
              <span className="chip small" style={{ background: live.slide.groupColor }}>{live.slide.groupName}</span>
              <span className="ellipsis">{live.slide.presentationTitle}</span>
              <span className="muted">{live.slide.index + 1}/{live.slide.total}</span>
            </>
          ) : (
            <span className="muted">Press Space or → to start</span>
          )}
        </div>
        <button className="btn primary" onClick={next} title="Next slide (→ or Space)" aria-label="Next slide"><ChevronRight size={18} /></button>
      </div>

      <div className="next-up">
        <span className="panel-sub">Next</span>
        <p>{live.slide?.next ? slideText(live.slide.next.slide) || '(blank)' : live.slide ? '— end of presentation —' : ''}</p>
      </div>

      <div className="panel-label">
        <span>Stage Display</span>
        <button className="link-btn" onClick={() => setShowStage((v) => !v)}>{showStage ? 'Hide' : 'Show'}</button>
      </div>
      {showStage && (
        <FitStage className="preview-stage small">
          <StageView live={live} />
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

      <div className="transition-row">
        <span className="panel-sub">Slide transition</span>
        <select
          value={settings.slideTransition.type}
          onChange={(e) => edit((d) => void (d.settings.slideTransition.type = e.target.value as 'cut' | 'dissolve'))}
        >
          <option value="cut">Cut</option>
          <option value="dissolve">Dissolve</option>
        </select>
        {settings.slideTransition.type === 'dissolve' && (
          <select
            value={settings.slideTransition.duration}
            onChange={(e) => edit((d) => void (d.settings.slideTransition.duration = Number(e.target.value)))}
          >
            {[150, 250, 350, 500, 750, 1000, 1500].map((ms) => (
              <option key={ms} value={ms}>{ms / 1000}s</option>
            ))}
          </select>
        )}
      </div>
    </aside>
  );
}
