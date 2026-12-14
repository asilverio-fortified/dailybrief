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
npm run serve        # no desktop app: build, then serve operator + network outputs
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
- Layered output — video input → media → slides → announcements → props →
  messages, plus audio — each with its own clear button (`F1` clears all,
  `F2`–`F8` clear one layer)
- Live video input: add a webcam or an HDMI / SDI capture device in the dock's
  *Video* tab and click it to put the camera under the slides — lyrics over the
  band, IMAG, or an overflow room. Fill or fit, mirror, and `F8` to clear
- Announcement layer: set any presentation's *Layer* to Announcements and it
  plays above the slides on a layer of its own, so a loop keeps running (in the
  lobby, or before the service) while the service is driven as usual. Next and
  Previous follow whichever presentation is open; the loop has its own
  previous / hold / next in the preview panel
- Auto-advance: any presentation can move on by itself every few seconds and
  loop at the end. *New → Announcement loop → Pictures…* builds a loop straight
  from a folder of graphics, one slide per picture
- Different media on different screens: the media bin's *Send to* chooses
  every screen or one of them, so the room can have one background, the side
  screens another and the lobby a third — each video with its own transport.
  Drag media onto a screen's preview to send it there; the *All* preview shows
  every audience screen side by side. A screen without media of its own shows
  what every screen shows
- Scenes (dock → *Scenes*): a grid with a row per screen and a column per
  scene. A scene is one button for the whole room — each screen its own
  picture, all starting together — and any single cell can be sent to its
  screen by itself. Save what the screens are showing as a scene, run scenes
  from macros, slides, the phone remote, MIDI or the control address
- Fifteen transitions — cut, dissolve, fade through, additive, burn, blur,
  zoom, push, slide over, wipe, split, iris, clock, blinds, flicker — each
  with its own time, direction, pace and (for the wipes) soft edge, chosen
  with a live preview. Slides and media each have the show's transition; a
  presentation, a single slide or a media item can have its own (right-click →
  *Transition…*)

**Automation**
- Slide actions: right-click a slide → *Actions and timing…* and it sets
  things off each time it goes live — a background or foreground video (on
  every screen or on one), a scene, an audio track or playlist, a camera, a timer, a prop or message, a look, a stage layout, a
  note to the stage, a clear, or a macro. Drag media or audio from the bin onto
  a slide to add it in one move. Slides that share a background do not restart
  it, and a slide never clears itself
- Per-slide timing: any slide can move on by itself after its own number of
  seconds, in a presentation that is otherwise driven by hand (or timed
  differently)
- Macros: named buttons that do several things at once — *Sermon* changes the
  background, restarts the sermon timer and gives the speaker their stage
  layout. Run them from the dock's *Macros* tab, the phone remote, a slide, a
  MIDI controller or a web request. Macros can run other macros
- MIDI: Settings → Control. Switch it on, press a pad, key or foot pedal, and
  choose what it does (next, previous, a clear, a macro). A held pedal fires
  once. Needs the desktop app, or Chrome / Edge
- Control address for a Stream Deck (through Bitfocus Companion's generic HTTP
  module), a phone shortcut or a script — see *Control API* below

**Screens and looks**
- Any number of screens: audience screens (the layered output) and stage
  displays. The demo starts with *Main*, *Stream* and *Stage*
- **Stage layouts**: each stage screen shows a layout you arrange yourself —
  current and next words, notes, title, clock, timers, video countdown, the
  operator's message, a live camera, a copy of any audience screen, or fixed
  text. Drag and size elements in the editor (preview panel → Stage Display →
  layout button), set colour, size and alignment; text shrinks to fit its box.
  Three layouts are included (*Standard*, *Lyrics, large*, *Speaker*), and
  the layout can be switched mid-service from the preview panel
- A **Look** decides, per audience screen, which layers it receives and
  whether slide text is restyled with a theme — e.g. full-screen lyrics over
  the background in the room while the stream gets lower-third lyrics and no
  background. Switch looks live from the preview panel
- A screen's base can be black, chroma green or truly transparent, so a
  browser source in streaming software keys lyrics straight over the camera
- Each look also routes the video input and the announcement layer per
  screen, and can give a screen a mask
- Masks: hide part of a screen — rounded corners, an oval, soft edges, a crop,
  or a picture whose solid areas are hidden (the ProPresenter convention).
  What a mask hides shows the screen's background, so on a transparent feed it
  is truly cut out
- Preview any audience screen from the operator window
- Output windows stay in sync and reconnect if the operator window reloads;
  the desktop app pins each screen fullscreen to a chosen display

**Network outputs and remote**
- Settings → Network shares every screen with other devices on the local
  network: `http://<this-computer>:4680/stage` on a tablet, `/stream` as a
  browser source, `/main` on another machine. Addresses and QR codes are listed
  in Settings; add `?clean` to hide on-screen hints
- Imported images and videos are relayed to those devices on demand; timers
  and the clock follow the operator's computer
- A live video input is sent to those devices straight from the operator's
  computer (WebRTC, picture only, local network only — no relay servers), and
  only while it is actually on a screen
- Phone remote at `/remote`: next/previous, tap any slide, switch playlist
  item, run macros, clear layers, send a stage message
- Off by default. Outputs are view-only; only the operator window can publish;
  the remote is a separate switch and needs the PIN shown in Settings (wrong
  PINs are rate-limited). Meant for a trusted local network — do not expose
  the port to the internet

**Content**
- New presentation from pasted lyrics: detects section labels, title and CCLI
  SongSelect footers; optional lines-per-slide splitting
- Import from other programs (toolbar → Import): ProPresenter 7 documents,
  bundles and playlists (`.pro`, `.proBundle`, `.proPlaylist`), ProPresenter
  4–6 (`.pro4`/`.pro5`/`.pro6`), OpenLyrics (OpenLP, Quelea…), ChordPro,
  SongSelect `.usr`, PowerPoint text with speaker notes (`.pptx`), RTF and
  plain text — whole folders at once. Words, sections, slide order,
  arrangements, notes, song credits and playlists come across; fonts,
  backgrounds and media cues do not (slides take the theme you pick)
- Reflow editor: edit a whole presentation as text, slides keep their styling
- Slide editor: text, shapes and images; drag/resize with snapping; fonts,
  weight, colour, alignment, shadow, outline, shrink-to-fit; undo/redo
- Themes: apply to a whole presentation, or save any slide's look as a theme
- Scripture: KJV, ASV and Reina-Valera 1909 bundled offline; type a reference
  (`jn 3:16-18`, `Ps 23`) or search words, then show now / add to playlist
- Media bin: import images and videos (stored locally), plus built-in animated
  backdrops
- Video two ways (right-click a video to choose): a *background* loops silently
  under the lyrics; a *foreground* video plays once with sound, takes the
  lyrics off the screen while it runs, and clears itself at the end (or holds
  its last frame)
- Transport for whatever video is live: play / pause, restart, scrub, loop,
  mute and volume. Every screen follows, including network outputs, and the
  stage display counts down the time left
- Audio bin: import walk-in music, stingers and tracks; play, pause, scrub and
  loop them independently of the slides (`F6` stops audio)
- Audio playlists: put tracks in order (or shuffle them) and the list plays
  through by itself, each track fading into the next over the crossfade you
  choose, repeating or stopping after the last. Next / previous track on the
  transport; start a playlist from a macro or a slide. Stopping music fades
  it out rather than cutting it, and starting another track by hand crosses
  over (the fade time is in Settings → Audio)
- In and out points: trim any video or audio track to the part you want
  (right-click a video → *Trim…*, or the scissors on a track or the
  transport). Set the points by ear or eye in the preview, or type them. The
  file is not changed; a loop runs between the points, every screen starts on
  the in point, and the stage countdown runs to the out point
- Sound comes from the operator's computer only — send that to the desk.
  Output windows are always silent, so nothing echoes and no screen needs a
  click before it is allowed to play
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
| `src/store/sync.ts` | Operator → output messaging: `BroadcastChannel` on this machine, WebSocket for other devices |
| `src/store/network.ts` | Operator side of the network server: publish state, relay media, run remote commands |
| `src/lib/import/` | Readers for other programs' files (RTF, protobuf, XML, zip) and the import planner |
| `src/lib/playback.ts` | Playback as `{playing, at, offset}` so every window works out the same position from the clock |
| `src/features/AudioEngine.tsx` | The only place sound is made: hidden players in the operator window |
| `src/lib/mask.ts` | Masks as CSS: shape masks become an SVG picture, picture masks use the file |
| `src/store/camera.ts` | Cameras and capture devices: one shared stream per device in each window |
| `src/store/videoLink.ts` | Sends a live video input to network outputs peer-to-peer; the server only passes the set-up messages |
| `src/lib/stage.ts` | Stage layouts: element kinds, the built-in layouts, sample content for the editor |
| `src/engine/StageDisplay.tsx` | Draws a stage layout; text is fitted to its box |
| `src/lib/steadyTimer.ts` | Timers that keep their time when the operator window is in the background |
| `src/lib/looks.ts` | Screens and looks: per-screen routing, theme overrides, document migration |
| `src/route.ts` | What a window is: operator, an output (`?view=output&screen=…` or `/<screen>`), or the remote |
| `server/network.cjs` | HTTP + WebSocket server for network outputs (hosted by the desktop app, or run by `npm run serve`) |
| `src/store/mediaStore.ts` | Media blobs in IndexedDB, shared by every window |
| `src/engine/` | Renderers: scaled stage, slide view, layered output, stage display |
| `src/features/` | Operator UI: sidebar, slide grid, preview, dock, editors, dialogs |
| `src/lib/` | Pure logic: song parser, scripture lookup, timers, document operations |
| `electron/` | Desktop shell: private `app://` origin, display placement, hosts the network server |

The operator window owns the truth and broadcasts one self-contained
`LiveState` object whenever it changes — including each screen's resolved
routing — and outputs are stateless renderers of that object. The same
messages travel over a `BroadcastChannel` to windows on this machine and over
a WebSocket to other devices.

A camera is the one thing that is not in that object. Each window on the
operator's computer opens the device itself; devices on the network receive it
from the operator window over WebRTC. Browsers only allow cameras on a secure
page, so add inputs from the desktop app or with the operator open at
`localhost`. Camera sound is not used — microphones belong at the sound desk.

### Interface design

The operator interface follows desktop conventions for a media tool that is
used in a dark room:

- **Dark only, neutral greys.** The chrome has no colour of its own, so
  thumbnails and previews show media colours as they are.
- **One colour, one meaning.** Amber means *live* and nothing else (the tally
  in the toolbar, the frame round a live slide or clip, the active layer
  buttons). Blue is selection, focus and the one main action. Green is a
  connected output, red is clear, delete and errors. "Live" is also said in
  words, so the colour is never the only signal.
- **Sizes.** Text is 13 px for body and never smaller than 10 px; controls are
  28 px tall and nothing clickable is under 20 px. The phone remote uses 17 px
  text and 44 px buttons.
- **Contrast.** Every text colour is at least 4.5 : 1 on every surface it sits
  on. `src/lib/__tests__/design.test.ts` reads the colours out of
  `src/styles.css` and fails if one drops below that. Labels on a group colour
  pick black or white ink, whichever reads.
- **System settings.** Reduce motion, increase contrast and reduce
  transparency are honoured. Translucent panels are only used for things that
  float (menus, sheets), never for content.
- **No extra motion.** Going live is instant; the only animation in the
  operator window is the transition you chose for the output.

The colours, sizes and radii are variables at the top of `src/styles.css`.

### Control API

With network sharing and the remote both switched on, anything that can send
a web request can drive the show. Settings → Control shows a ready-made
example with this computer's address and PIN.

```bash
curl -X POST http://<this-computer>:4680/api/control \
  -H "Authorization: Bearer <remote PIN>" \
  -H "Content-Type: application/json" \
  -d '{"command":"macro","macro":"Sermon"}'
```

| Body | Does |
| --- | --- |
| `{"command":"next"}` / `{"command":"prev"}` | Next / previous slide |
| `{"command":"goto","index":0}` | A slide of the open presentation (first is 0) |
| `{"command":"macro","macro":"Name"}` | Runs a macro (by name or id) |
| `{"command":"scene","scene":"Name"}` | Takes a scene live: media for every screen at once |
| `{"command":"clear","layer":"all"}` | Clears `all`, `slide`, `media`, `video`, `announcements`, `props`, `messages` or `audio` |
| `{"command":"look","look":"Name"}` | Switches look |
| `{"command":"timer","timer":"Name","op":"restart"}` | `start`, `pause`, `reset` or `restart` a timer |
| `{"command":"stageMessage","text":"…"}` | Message to the stage display (empty clears it) |

`200 {"ok":true}` means the operator screen did it; `404` means it did not
recognise the command or found nothing by that name; `401` wrong or missing
PIN; `403` the remote is switched off; `429` too many wrong PINs.
`GET /api/status` (same PIN) returns what is live — including media sent to a
single screen — and the macros and scenes there are.

It is the phone remote's switch and PIN, with the same lock-out. Requests must
be JSON, and a web page on another site cannot use the API from a browser
(requests carrying a foreign `Origin` are refused; no cross-origin headers are
sent). The PIN travels unencrypted, as everything does on a local network —
keep it to a network you trust.

With `npm run serve` (no desktop app), open the operator screen at
`http://localhost:4680/` on the serving machine; other devices use the
addresses it prints.

## Tests

```bash
npm test             # unit tests (parser, scripture, timers, playback, audio playlists, transitions, scenes, document ops, looks, actions, MIDI, importers, interface contrast)
npm run dev          # then, in another terminal:
npm run e2e          # drives the operator UI and checks every output window
npm run e2e:network  # network outputs, media relay, camera over the network, phone remote, control API, server hardening
npm run e2e:desktop  # round trip through the Electron shell, incl. hosted network outputs
```

The end-to-end scripts need Playwright (`npm i -D playwright`); on a headless
machine run the desktop one under `xvfb-run`. They use Chromium's built-in
test-pattern camera and a stand-in MIDI controller, so neither a real camera
nor a real pedal is needed.

## Roadmap

Next (parity):
- NDI / SDI output with alpha (today the stream feed is a browser source)
- Planning Center services; import of slide styling and media cues from
  ProPresenter documents
- Fade in / out on video clips, waveforms in the trim preview, audio ducking
  under foreground video
- Video inputs: NDI sources, per-input crop and colour, picture-in-picture
- OSC control, MIDI out (lighting and sound desk cues), a Companion module
- Installers and auto-update

Then (beyond):
- Several media layers per screen with blend modes and opacity, effects and
  shader-generated motion backgrounds, beat/tempo sync
- Multi-screen canvases: one video spread across screens, slices of a screen
  with their own media, edge blending, LED wall mapping, per-output crops
- Transitions driven by a picture (luma wipes) and by the beat

## File formats

The ProPresenter 7 reader follows the community-documented schema at
github.com/greyshirtguy/ProPresenter7-Proto (MIT); its test fixtures are
encoded from that schema with an independent protobuf encoder. ProPresenter is
a trademark of Renewed Vision; this project is not affiliated with it.

## Bundled texts

The Bible translations in `public/bibles/` are public-domain texts (King James
Version, American Standard Version 1901, Reina-Valera 1909), converted with
`scripts/build-bibles.cjs` from the JSON published by
github.com/thiagobodruk/bible and github.com/scrollmapper/bible_databases. The
demo lyrics are public-domain hymns.
