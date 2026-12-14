import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Wifi, WifiOff } from 'lucide-react';
import { useRemoteControl } from './store/sync';
import { APP_NAME, labelStyle, slideText } from './lib/util';

const PIN_KEY = 'stagelight:remote-pin';

/** Phone-sized remote: advance slides, jump within the open presentation, clear layers. */
export function RemoteApp() {
  const { live, deck, connected, enabled, auth, login, command } = useRemoteControl();
  const [pin, setPin] = useState(() => sessionStorage.getItem(PIN_KEY) ?? '');
  const [message, setMessage] = useState('');
  const tried = useRef(false);
  const liveRow = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.title = `${APP_NAME} Remote`;
  }, []);

  // Re-use the PIN from earlier in this browser session.
  useEffect(() => {
    if (connected && enabled && auth === 'unknown' && pin && !tried.current) {
      tried.current = true;
      login(pin);
    }
  }, [connected, enabled, auth, pin, login]);

  useEffect(() => {
    if (auth === 'ok') sessionStorage.setItem(PIN_KEY, pin);
    if (auth === 'wrong') sessionStorage.removeItem(PIN_KEY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth]);

  const cur = live?.slide ?? null;
  const onDeck = !!cur && !!deck && cur.presentationId === deck.presentationId;
  const liveIndex = onDeck ? cur!.index : -1;

  useEffect(() => {
    liveRow.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [liveIndex, deck?.presentationId]);

  const status = (
    <span className={`remote-status ${connected ? 'up' : ''}`}>
      {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
      {connected ? 'Connected' : 'Reconnecting…'}
    </span>
  );

  if (auth !== 'ok') {
    return (
      <div className="remote remote-login">
        <h1>{APP_NAME} Remote</h1>
        {status}
        {!enabled ? (
          <p className="remote-note">The remote is switched off. Turn it on in {APP_NAME} → Settings → Network.</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (pin) login(pin);
            }}
          >
            <label>
              <Lock size={14} /> Remote PIN
              <input
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="••••••"
                aria-label="Remote PIN"
              />
            </label>
            <button type="submit" disabled={!connected || !pin}>Connect</button>
            {auth === 'wrong' && <p className="remote-error">That PIN is not right.</p>}
            {auth === 'locked' && <p className="remote-error">Too many attempts. Wait a minute and try again.</p>}
            <p className="remote-note">The PIN is shown in {APP_NAME} → Settings → Network.</p>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="remote">
      <header className="remote-head">
        <b>{deck?.title || APP_NAME}</b>
        {status}
      </header>

      <section className="remote-now">
        <div className="remote-label">
          {cur ? (
            <>
              <span className="chip small" style={labelStyle(cur.groupColor)}>{cur.groupName}</span>
              <span>{cur.index + 1} / {cur.total}</span>
            </>
          ) : (
            <span>Nothing live</span>
          )}
        </div>
        <p className="remote-current">{cur ? slideText(cur.slide) || '(blank)' : ''}</p>
        <p className="remote-next">{cur?.next ? slideText(cur.next.slide) : ''}</p>
      </section>

      {deck && deck.items.some((i) => !i.header) && (
        <select
          className="remote-items"
          aria-label="Playlist item"
          value={deck.items.find((i) => i.active)?.id ?? ''}
          onChange={(e) => command({ name: 'open', itemId: e.target.value })}
        >
          {!deck.items.some((i) => i.active) && <option value="">Choose from the playlist…</option>}
          {deck.items.map((i) =>
            i.header ? (
              <option key={i.id} disabled>— {i.title} —</option>
            ) : (
              <option key={i.id} value={i.id}>{i.title}</option>
            ),
          )}
        </select>
      )}

      <div className="remote-deck">
        {deck?.slides.map((s, i) => (
          <button
            key={i}
            ref={i === liveIndex ? liveRow : undefined}
            className={`remote-slide ${i === liveIndex ? 'live' : ''} ${s.enabled ? '' : 'off'}`}
            style={{ borderLeftColor: s.color }}
            onClick={() => command({ name: 'goto', index: i })}
          >
            <small>{i + 1} · {s.group}</small>
            <span>{s.text || '(blank)'}</span>
          </button>
        ))}
        {deck && !deck.slides.length && <p className="remote-note">No presentation is open on the operator screen.</p>}
      </div>

      <form
        className="remote-msg"
        onSubmit={(e) => {
          e.preventDefault();
          command({ name: 'stageMessage', text: message });
          setMessage('');
        }}
      >
        <input placeholder="Message to stage…" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={200} />
        <button type="submit">Send</button>
      </form>

      {!!deck?.macros?.length && (
        <div className="remote-macros" aria-label="Macros">
          {deck.macros.map((m) => (
            <button key={m.id} style={{ borderColor: m.color }} onClick={() => command({ name: 'macro', macro: m.id })}>
              <i style={{ background: m.color }} />
              {m.name}
            </button>
          ))}
        </div>
      )}

      {!!deck?.scenes?.length && (
        <div className="remote-macros remote-scenes" aria-label="Scenes">
          {deck.scenes.map((sc) => (
            <button key={sc.id} style={{ borderColor: sc.color }} onClick={() => command({ name: 'scene', scene: sc.id })}>
              <i style={{ background: sc.color }} />
              {sc.name}
            </button>
          ))}
        </div>
      )}

      <div className="remote-clears">
        <button className="all" onClick={() => command({ name: 'clear', layer: 'all' })}>Clear all</button>
        <button onClick={() => command({ name: 'clear', layer: 'slide' })}>Slide</button>
        <button onClick={() => command({ name: 'clear', layer: 'media' })}>Media</button>
        <button onClick={() => command({ name: 'clear', layer: 'messages' })}>Message</button>
        <button onClick={() => command({ name: 'clear', layer: 'announcements' })}>Announce</button>
      </div>

      <footer className="remote-nav">
        <button onClick={() => command({ name: 'prev' })} aria-label="Previous slide"><ChevronLeft size={34} /></button>
        <button className="next" onClick={() => command({ name: 'next' })} aria-label="Next slide">
          Next <ChevronRight size={34} />
        </button>
      </footer>
    </div>
  );
}
