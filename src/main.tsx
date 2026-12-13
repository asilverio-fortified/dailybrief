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
import { initStore } from './store/store';

const view = new URLSearchParams(window.location.search).get('view');
const root = createRoot(document.getElementById('root')!);

if (view === 'audience' || view === 'stage') {
  document.body.classList.add('is-output');
  root.render(
    <StrictMode>
      <OutputWindow screen={view} />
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
