import { useState } from 'react';
import { ChevronLeft, ChevronRight, Send } from 'lucide-react';
import { useApp } from '../store/store';
import { FitStage } from '../engine/Stage';
import { OutputView, StageView } from '../engine/Output';
import { slideText } from '../lib/util';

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
  const { clear, next, prev, setStageMessage, edit } = useApp.getState();
  const [draft, setDraft] = useState('');
  const [showStage, setShowStage] = useState(true);
  const anything = !!(live.slide || live.media || live.props.length || live.message);

  return (
    <aside className="preview-panel">
      <div className="panel-label">
        <span>Audience</span>
        {live.slide ? <span className="badge live">LIVE</span> : <span className="badge">CLEAR</span>}
      </div>
      <FitStage className="preview-stage">
        <OutputView live={live} muted />
      </FitStage>

      <div className="clear-row">
        <ClearButton all label="Clear All" hotkey="F1" active={anything} onClick={() => clear('all')} />
        <ClearButton label="Slide" hotkey="F2" active={!!live.slide} onClick={() => clear('slide')} />
        <ClearButton label="Media" hotkey="F3" active={!!live.media} onClick={() => clear('media')} />
        <ClearButton label="Props" hotkey="F4" active={live.props.length > 0} onClick={() => clear('props')} />
        <ClearButton label="Message" hotkey="F5" active={!!live.message} onClick={() => clear('messages')} />
      </div>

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
