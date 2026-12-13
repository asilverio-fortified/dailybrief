# Stagelight

Live presentation software for worship services and events: lyrics, scripture,
sermon slides, media backgrounds, timers, messages and a stage display, driven
from one operator screen. ("Stagelight" is a working title — it lives in one
constant, `APP_NAME` in `src/lib/util.ts`.)

It runs as a desktop app (Electron) and, for development, in any Chromium
browser.

## Run it

```bash
npm install
npm run dev          # browser: http://localhost:5173
npm run desktop      # desktop app (builds first)
```

The first launch loads a demo library (public-domain hymns, a sermon, a
countdown) so every feature can be tried immediately. Settings → *Reset to demo
content* brings it back.

## What it does today

**Show**
- Library and playlists with section headers, drag-to-reorder, quick add
- Slide grid; click a slide to take it live, `→`/`Space`/`←` to move, and Next
  rolls from the end of one playlist item into the next
- Groups (Verse, Chorus, Bridge…) with colours and one-key hotkeys (`1`–`9`,
  `C`, `B`…) that jump to the next occurrence of that group
- Arrangements: reorder and repeat groups per song without duplicating slides
- Layered output — media → slide → props → messages — each with its own clear
  button (`F1` clears all, `F2`–`F5` clear one layer)
- Cut or dissolve transitions for slides and media

**Outputs**
- Audience window and stage-display window (current + next lyrics, clock,
  timer, slide notes, operator-to-stage message)
- Any number of output windows stay in sync and reconnect if the operator
  window reloads
- Desktop app pins each output fullscreen to a chosen display

**Content**
- New presentation from pasted lyrics: detects section labels, title and CCLI
  SongSelect footers; optional lines-per-slide splitting
- Reflow editor: edit a whole presentation as text, slides keep their styling
- Slide editor: text, shapes and images; drag/resize with snapping; fonts,
  weight, colour, alignment, shadow, outline, shrink-to-fit; undo/redo
- Themes: apply to a whole presentation, or save any slide's look as a theme
- Scripture: KJV, ASV and Reina-Valera 1909 bundled offline; type a reference
  (`jn 3:16-18`, `Ps 23`) or search words, then show now / add to playlist
- Media bin: import images and videos (stored locally), plus built-in animated
  backdrops
- Timers (countdown, count-to-time, elapsed) usable anywhere as
  `{timer:Name}`; `{clock}` too
- Messages with fill-in fields (`Parent of child #{Number}…`) and props
  (logos, bugs, overlays)
- Song credits on the first slide, with a CCLI licence number
- Library backup / restore as a single JSON file

Keyboard shortcuts are listed in the app (keyboard icon in the toolbar).

## How it is built

| Path | Role |
| --- | --- |
| `src/types.ts` | Document model. All geometry is in 1920×1080 output pixels |
| `src/store/store.ts` | App state (Zustand + Immer): document, undo history, live state |
| `src/store/sync.ts` | Operator → output messaging (`BroadcastChannel`) |
| `src/store/mediaStore.ts` | Media blobs in IndexedDB, shared by every window |
| `src/engine/` | Renderers: scaled stage, slide view, layered output, stage display |
| `src/features/` | Operator UI: sidebar, slide grid, preview, dock, editors, dialogs |
| `src/lib/` | Pure logic: song parser, scripture lookup, timers, document operations |
| `electron/` | Desktop shell: private `app://` origin, display placement |

The operator window owns the truth and broadcasts one self-contained
`LiveState` object whenever it changes; output windows are stateless
renderers of that object. That boundary is what later features plug into — a
network bridge can carry the same messages to tablets, a browser source in
streaming software, or a second machine.

## Tests

```bash
npm test             # unit tests (parser, scripture, timers, document ops)
npm run dev          # then, in another terminal:
npm run e2e          # drives the operator UI and checks both outputs
npm run e2e:desktop  # same round trip through the Electron shell
```

The end-to-end scripts need Playwright (`npm i -D playwright`); on a headless
machine run the desktop one under `xvfb-run`.

## Roadmap

Next (parity):
- Looks — per-screen layer routing (e.g. lower-third lyrics with alpha for the
  stream while the room sees full-screen)
- Network outputs and remote: stage display and remote control on any device on
  the LAN; browser-source / NDI output for streaming
- Import from ProPresenter (`.pro` / playlists), OpenLyrics, ChordPro; Planning
  Center services
- Foreground video with transport, audio bin, announcement loop layer, masks
- Stage layout editor, macros, MIDI / OSC / HTTP control
- Installers and auto-update

Then (beyond):
- Clip-launcher style media deck with blend modes, effects and shader-generated
  motion backgrounds, beat/tempo sync
- Multi-screen canvases: edge blending, LED wall mapping, per-output crops

## Bundled texts

The Bible translations in `public/bibles/` are public-domain texts (King James
Version, American Standard Version 1901, Reina-Valera 1909), converted with
`scripts/build-bibles.cjs` from the JSON published by
github.com/thiagobodruk/bible and github.com/scrollmapper/bible_databases. The
demo lyrics are public-domain hymns.
