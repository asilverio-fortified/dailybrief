import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/store';
import { ScaledStage } from '../engine/Stage';
import { SlideView } from '../engine/SlideView';
import { parseSong, serializeSong } from '../lib/songParser';
import { reflowGroups, toParsedGroups } from '../lib/presentation';
import { labelStyle } from '../lib/util';

/**
 * Edit a whole presentation as plain text. A [Label] line starts a group and a
 * blank line starts a new slide; slides keep their existing look.
 */
export function ReflowView() {
  const pid = useApp((s) => s.ui.presentationId);
  const p = useApp((s) => (pid ? s.doc.presentations[pid] : undefined));
  const themes = useApp((s) => s.doc.themes);
  const { edit, setUI } = useApp.getState();
  const canonical = useMemo(() => (p ? serializeSong(toParsedGroups(p)) : ''), [p]);
  // The text is there from the first frame, not filled in a moment later.
  const [text, setText] = useState(canonical);
  const lastApplied = useRef(canonical);

  // Load text when switching presentation (or when it changes underneath us, e.g. undo).
  useEffect(() => {
    if (canonical !== lastApplied.current) {
      setText(canonical);
      lastApplied.current = canonical;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, canonical]);

  if (!p) {
    return (
      <section className="center empty-state">
        <h2>No presentation selected</h2>
      </section>
    );
  }

  const theme = themes.find((t) => t.id === p.themeId) ?? null;

  const apply = (value: string) => {
    setText(value);
    const parsed = parseSong(value, { detectTitle: false });
    // Remember what the document will serialise to, so our own edit doesn't reset the caret.
    lastApplied.current = serializeSong(parsed.groups);
    edit((d) => {
      const pp = d.presentations[p.id];
      pp.groups = reflowGroups(pp, parsed.groups, theme);
      const ids = new Set(pp.groups.map((g) => g.id));
      for (const a of pp.arrangements) a.groupIds = a.groupIds.filter((id) => ids.has(id));
      pp.updatedAt = Date.now();
    }, `reflow-${p.id}`);
  };

  const slides = p.groups.flatMap((g) => g.slides.map((s) => ({ s, g })));

  return (
    <section className="center reflow-view">
      <div className="reflow-editor">
        <header className="pres-head">
          <div className="pres-title">
            <span>{p.title}</span>
            <span className="muted">Reflow</span>
          </div>
          <button className="btn primary" onClick={() => setUI({ view: 'show' })}>Done</button>
        </header>
        <textarea
          className="reflow-text"
          spellCheck={false}
          value={text}
          onChange={(e) => apply(e.target.value)}
          aria-label="Presentation text"
        />
        <p className="hint pad">
          <b>[Verse 1]</b> starts a group · a <b>blank line</b> starts a new slide · each line is a line on screen.
        </p>
      </div>
      <div className="reflow-preview">
        {slides.map(({ s, g }, i) => (
          <div key={s.id} className="strip-cell static">
            <ScaledStage width={250} className="checker">
              <SlideView slide={s} />
            </ScaledStage>
            <div className="cell-foot" style={labelStyle(g.color)}>
              <span className="num">{i + 1}</span>
              <span className="grow ellipsis">{g.name}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
