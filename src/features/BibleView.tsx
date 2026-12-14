import { useEffect, useMemo, useState } from 'react';
import { BookOpen, ListPlus, Play, Save, Search } from 'lucide-react';
import type { Presentation, Theme } from '../types';
import { STAGE_W } from '../types';
import { useApp } from '../store/store';
import {
  bookName, buildScriptureSlides, formatReference, getVerses, loadBible, parseReference, searchBible,
  TRANSLATIONS, type Bible, type ScriptureSlide, type Verse,
} from '../lib/bible';
import { newPresentation } from '../lib/presentation';
import { clone, defaultTextStyle, labelStyle, makeSlide, makeTextElement, uid } from '../lib/util';
import { ScaledStage } from '../engine/Stage';
import { SlideView } from '../engine/SlideView';

function buildPresentation(title: string, slides: ScriptureSlide[], abbr: string, theme: Theme | null): Presentation {
  const p = newPresentation(`${title} (${abbr})`, theme, 'scripture');
  p.groups = [
    {
      id: uid(),
      name: 'Scripture',
      color: '#22c55e',
      slides: slides.map((s) => {
        const slide = makeSlide(s.text, theme);
        const box = theme?.box ?? { x: 200, y: 160, w: STAGE_W - 400, h: 660 };
        slide.elements.push(
          makeTextElement(`${s.reference}  ·  ${abbr}`, null, {
            name: 'reference',
            x: box.x,
            y: Math.min(box.y + box.h + 20, 960),
            w: box.w,
            h: 80,
            style: defaultTextStyle({
              fontFamily: 'Inter Variable', fontSize: 40, fontWeight: 600, align: 'right', vAlign: 'top',
              color: 'rgba(255,255,255,0.8)', letterSpacing: 1,
            }),
          }),
        );
        return slide;
      }),
    },
  ];
  return p;
}

export function BibleView() {
  const themes = useApp((s) => s.doc.themes);
  const playlists = useApp((s) => s.doc.playlists);
  const playlistId = useApp((s) => s.ui.playlistId);
  const { edit, openPresentation, goLive, setUI } = useApp.getState();

  const [translation, setTranslation] = useState('kjv');
  const [bible, setBible] = useState<Bible | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('John 3:16-17');
  const [perSlide, setPerSlide] = useState(1);
  const [numbers, setNumbers] = useState(false);
  const [themeId, setThemeId] = useState(() => themes.find((t) => t.id === 'theme-scripture')?.id ?? themes[0]?.id ?? '');

  const info = TRANSLATIONS.find((t) => t.id === translation)!;
  const theme = themes.find((t) => t.id === themeId) ?? null;

  useEffect(() => {
    let alive = true;
    setBible(null);
    setError(null);
    loadBible(translation)
      .then((b) => alive && setBible(b))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [translation]);

  const ref = useMemo(() => parseReference(query), [query]);
  const verses: Verse[] = useMemo(() => (bible && ref ? getVerses(bible, ref) : []), [bible, ref]);
  const hits: Verse[] = useMemo(
    () => (bible && !ref && query.trim().length >= 3 ? searchBible(bible, query) : []),
    [bible, ref, query],
  );
  const slides = useMemo(
    () => buildScriptureSlides(verses, { versesPerSlide: perSlide, maxChars: 320, verseNumbers: numbers, language: info.language }),
    [verses, perSlide, numbers, info.language],
  );
  const title = formatReference(verses, info.language);
  const preview = useMemo(
    () => (slides.length ? buildPresentation(title, slides, info.abbr, theme) : null),
    [slides, title, info.abbr, theme],
  );

  const save = (opts: { live?: boolean; toPlaylist?: boolean }) => {
    if (!preview) return;
    const p = clone(preview);
    const itemId = uid();
    const target = opts.toPlaylist ? playlists.find((pl) => pl.id === playlistId) ?? playlists[0] : null;
    edit((d) => {
      d.presentations[p.id] = p;
      if (target) d.playlists.find((pl) => pl.id === target.id)!.items.push({ id: itemId, type: 'presentation', presentationId: p.id });
    });
    if (target) setUI({ playlistId: target.id });
    openPresentation(p.id, target ? itemId : null);
    if (opts.live) goLive(p.id, 0);
  };

  return (
    <section className="center bible-view">
      <header className="pres-head">
        <div className="pres-title">
          <BookOpen size={16} />
          <span>Scripture</span>
        </div>
      </header>
      <div className="bible-controls">
        <div className="search-box big">
          <Search size={15} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="John 3:16-18 · Ps 23 · or search for words"
            aria-label="Scripture reference or search"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && preview) save({ live: e.metaKey || e.ctrlKey });
            }}
          />
        </div>
        <select value={translation} onChange={(e) => setTranslation(e.target.value)} aria-label="Translation">
          {TRANSLATIONS.map((t) => (
            <option key={t.id} value={t.id}>{t.abbr} — {t.name}</option>
          ))}
        </select>
        <label className="mini-select">
          <span>Verses / slide</span>
          <select value={perSlide} onChange={(e) => setPerSlide(Number(e.target.value))}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="mini-select">
          <span>Theme</span>
          <select value={themeId} onChange={(e) => setThemeId(e.target.value)}>
            {themes.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} />
          <span>Verse numbers</span>
        </label>
      </div>

      <div className="bible-body">
        {error && <div className="empty-hint error">{error}</div>}
        {!bible && !error && <div className="empty-hint">Loading {info.name}…</div>}

        {bible && preview && (
          <>
            <div className="bible-actions">
              <h3>{title} <span className="muted">· {slides.length} slide{slides.length === 1 ? '' : 's'}</span></h3>
              <span className="grow" />
              <button className="btn primary" onClick={() => save({ live: true })}><Play size={14} /> Show now</button>
              <button className="btn" onClick={() => save({ toPlaylist: true })} disabled={!playlists.length}><ListPlus size={14} /> Add to playlist</button>
              <button className="btn" onClick={() => save({})}><Save size={14} /> Save to library</button>
            </div>
            <div className="slide-grid" style={{ ['--thumb' as string]: '300px' }}>
              {preview.groups[0].slides.map((s, i) => (
                <div key={s.id} className="slide-cell static">
                  <ScaledStage width={300} className="checker">
                    <SlideView slide={s} />
                  </ScaledStage>
                  <div className="cell-foot" style={labelStyle('#22c55e')}>
                    <span className="num">{i + 1}</span>
                    <span className="grow ellipsis">{slides[i].reference}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {bible && !preview && hits.length > 0 && (
          <div className="bible-hits">
            {hits.map((v) => {
              const label = `${bookName(v.book, info.language)} ${v.chapter}:${v.verse}`;
              return (
                <button key={`${v.book}-${v.chapter}-${v.verse}`} className="bible-hit" onClick={() => setQuery(`${bookName(v.book)} ${v.chapter}:${v.verse}`)}>
                  <b>{label}</b>
                  <span>{v.text}</span>
                </button>
              );
            })}
          </div>
        )}

        {bible && !preview && !hits.length && (
          <div className="empty-hint">
            {query.trim()
              ? ref ? 'That passage was not found in this translation.' : 'No matches. Try a reference like “Romans 8:28” or a few words.'
              : 'Type a reference or a few words to search.'}
          </div>
        )}
      </div>
    </section>
  );
}
