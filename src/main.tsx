import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/montserrat';
import '@fontsource-variable/oswald';
import '@fontsource-variable/playfair-display';
import '@fontsource/bebas-neue';
import './styles.css';
import { App } from './App';
import { OutputWindow } from './OutputWindow';
import { RemoteApp } from './RemoteApp';
import { getRoute } from './route';
import { setNetworkMediaMode } from './store/mediaStore';
import { initStore } from './store/store';

const route = getRoute();
const root = createRoot(document.getElementById('root')!);

if (route.kind === 'output') {
  document.body.classList.add('is-output');
  setNetworkMediaMode(route.network);
  root.render(
    <StrictMode>
      <OutputWindow screenId={route.screenId} network={route.network} />
    </StrictMode>,
  );
} else if (route.kind === 'remote') {
  document.body.classList.add('is-remote');
  root.render(
    <StrictMode>
      <RemoteApp />
    </StrictMode>,
  );
} else {
  void initStore().then(() =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );
}
