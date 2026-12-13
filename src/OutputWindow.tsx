import { useEffect, useState } from 'react';
import { useRemoteLive, type ScreenKind } from './store/sync';
import { FitStage } from './engine/Stage';
import { OutputView, StageView } from './engine/Output';
import { APP_NAME } from './lib/util';
import { isDesktop } from './outputs';

/** A chromeless output: the audience screen or the stage display. */
export function OutputWindow({ screen }: { screen: ScreenKind }) {
  const live = useRemoteLive(screen);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    document.title = `${APP_NAME} — ${screen === 'audience' ? 'Audience' : 'Stage'}`;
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
  }, [screen]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  };

  return (
    <div className={`output-window ${idle ? 'idle' : ''}`} onDoubleClick={toggleFullscreen}>
      <FitStage className="output-fit">
        {live ? (screen === 'audience' ? <OutputView live={live} /> : <StageView live={live} />) : null}
      </FitStage>
      {!live && <div className="output-wait">Waiting for the {APP_NAME} operator window…</div>}
      {!fullscreen && !isDesktop() && !idle && (
        <div className="output-hint">
          {screen === 'audience' ? 'Audience output' : 'Stage display'} — drag this window to the right screen, then double-click for fullscreen
        </div>
      )}
    </div>
  );
}
