// Browsers slow timers right down in a window that is hidden or covered — to
// once a minute after a while — which would stall a loop that advances by
// itself. Timers in a worker keep their time, so the wait is done there.

let worker: Worker | null | undefined;
const pending = new Map<number, { fn: () => void; fallback: ReturnType<typeof setTimeout> | null }>();
let seq = 0;

const SOURCE = `const t = new Map();
onmessage = (e) => {
  const { id, ms, cancel } = e.data;
  if (cancel) { clearTimeout(t.get(id)); t.delete(id); return; }
  t.set(id, setTimeout(() => { t.delete(id); postMessage(id); }, ms));
};`;

function fire(id: number): void {
  const entry = pending.get(id);
  if (!entry) return;
  pending.delete(id);
  if (entry.fallback) clearTimeout(entry.fallback);
  entry.fn();
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' })));
    worker.onmessage = (e: MessageEvent<number>) => fire(e.data);
    // If the worker cannot run here, the ordinary timers below still fire.
    worker.onerror = () => void (worker = null);
  } catch {
    worker = null;
  }
  return worker;
}

/** Like setTimeout, but keeps time when the window is in the background. Returns a cancel function. */
export function steadyTimeout(fn: () => void, ms: number): () => void {
  const id = ++seq;
  const w = typeof Worker === 'undefined' ? null : getWorker();
  // Belt and braces: an ordinary timer a little later, in case the worker never answers.
  const fallback = setTimeout(() => fire(id), ms + (w ? 1500 : 0));
  pending.set(id, { fn, fallback });
  w?.postMessage({ id, ms });
  return () => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (entry.fallback) clearTimeout(entry.fallback);
    worker?.postMessage({ id, cancel: true });
  };
}
