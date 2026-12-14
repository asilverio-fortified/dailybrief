import { useEffect, useState } from 'react';
import { useRemoteLive } from './store/sync';
import { FitStage } from './engine/Stage';
import { OutputView } from './engine/Output';
import { StageView } from './engine/StageDisplay';
import { APP_NAME } from './lib/util';
import { isDesktop } from './outputs';

/** A chromeless output for one screen: an audience composite or the stage display. */
export function OutputWindow({ screenId, network }: { screenId: string; network: boolean }) {
  const { live, connected } = useRemoteLive(screenId, network);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [idle, setIdle] = useState(false);
  const screen = live?.screens[screenId] ?? null;
  // Sources embedded in streaming software should never show operator hints.
  const embedded = new URLSearchParams(window.location.search).has('clean');
  const transparent = screen?.background === 'transparent';

  useEffect(() => {
    document.title = `${APP_NAME} — ${screen?.name ?? 'Output'}`;
  }, [screen?.name]);

  useEffect(() => {
    // On the root too: a dark colour scheme would paint an opaque canvas behind the page.
    document.documentElement.classList.toggle('is-transparent', transparent);
    document.body.classList.toggle('is-transparent', transparent);
  }, [transparent]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    let t = setTimeout(() => setIdle(true), 2500);
    const onMove = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), 2500);
    };
    window.addEventListener('mousemove', onMove);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('mousemove', onMove);
      clearTimeout(t);
    };
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  };

  return (
    <div className={`output-window ${idle ? 'idle' : ''}`} onDoubleClick={toggleFullscreen}>
      <FitStage className="output-fit">
        {live && screen ? (
          screen.kind === 'stage' ? <StageView live={live} layout={screen.stageLayout} /> : <OutputView live={live} screen={screen} />
        ) : null}
      </FitStage>
      {!embedded && !transparent && !live && (
        <div className="output-wait">
          {network && !connected ? `Connecting to ${APP_NAME}…` : `Waiting for the ${APP_NAME} operator…`}
        </div>
      )}
      {!embedded && live && !screen && (
        <div className="output-wait">There is no screen called “{screenId}”. Check the address against Screens &amp; Looks.</div>
      )}
      {!embedded && !transparent && !fullscreen && !isDesktop() && !idle && live && screen && (
        <div className="output-hint">
          {screen.name} — {network ? 'double-click for fullscreen' : 'drag this window to the right screen, then double-click for fullscreen'}
        </div>
      )}
    </div>
  );
}
