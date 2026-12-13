// What this window is: the operator screen, an output, or the phone remote.
//
//   ?view=output&screen=<id>   output window opened by the operator (same machine)
//   /<screen-id>               output served over the network (e.g. /stage)
//   /remote                    phone remote served over the network
export type Route =
  | { kind: 'operator' }
  | { kind: 'output'; screenId: string; network: boolean }
  | { kind: 'remote' };

export function getRoute(loc: Pick<Location, 'search' | 'pathname' | 'protocol'> = window.location): Route {
  const params = new URLSearchParams(loc.search);
  const view = params.get('view');
  const screen = params.get('screen');
  if (view === 'output' && screen) return { kind: 'output', screenId: screen, network: false };
  // Links from before screens were configurable.
  if (view === 'audience') return { kind: 'output', screenId: 'main', network: false };
  if (view === 'stage') return { kind: 'output', screenId: 'stage', network: false };

  const m = /^\/([A-Za-z0-9_-]+)$/.exec(loc.pathname);
  if (m && loc.protocol.startsWith('http')) {
    return m[1] === 'remote' ? { kind: 'remote' } : { kind: 'output', screenId: m[1], network: true };
  }
  return { kind: 'operator' };
}
