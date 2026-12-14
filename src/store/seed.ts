// First-run content so the app is usable (and demo-able) immediately.
// All lyrics here are public-domain hymns.
import type { Doc, Macro, MediaItem, Playlist, Presentation, Slide, Theme } from '../types';
import { STAGE_H, STAGE_W } from '../types';
import { parseSong } from '../lib/songParser';
import { groupsFromParsed, newPresentation, presentationFromSong } from '../lib/presentation';
import { defaultTextStyle, makeSlide, makeTextElement, uid } from '../lib/util';
import { defaultStageLayouts } from '../lib/stage';
import { defaultLooks, defaultScreens, newPin, newMask } from '../lib/looks';

const SONGS: { text: string; author: string }[] = [
  {
    author: 'John Newton',
    text: `Amazing Grace

Verse 1
Amazing grace! How sweet the sound
That saved a wretch like me

I once was lost, but now am found
Was blind, but now I see

Verse 2
'Twas grace that taught my heart to fear
And grace my fears relieved

How precious did that grace appear
The hour I first believed

Verse 3
Through many dangers, toils and snares
I have already come

'Tis grace hath brought me safe thus far
And grace will lead me home

Verse 4
When we've been there ten thousand years
Bright shining as the sun

We've no less days to sing God's praise
Than when we'd first begun
`,
  },
  {
    author: 'Horatio G. Spafford',
    text: `It Is Well With My Soul

Verse 1
When peace like a river attendeth my way
When sorrows like sea billows roll

Whatever my lot, Thou hast taught me to say
It is well, it is well with my soul

Chorus
It is well with my soul
It is well, it is well with my soul

Verse 2
Though Satan should buffet, though trials should come
Let this blest assurance control

That Christ hath regarded my helpless estate
And hath shed His own blood for my soul

Verse 3
My sin, oh the bliss of this glorious thought
My sin, not in part, but the whole

Is nailed to the cross, and I bear it no more
Praise the Lord, praise the Lord, O my soul

Verse 4
And Lord, haste the day when my faith shall be sight
The clouds be rolled back as a scroll

The trump shall resound and the Lord shall descend
Even so, it is well with my soul
`,
  },
  {
    author: 'Reginald Heber',
    text: `Holy, Holy, Holy

Verse 1
Holy, holy, holy! Lord God Almighty
Early in the morning our song shall rise to Thee

Holy, holy, holy! Merciful and mighty
God in three Persons, blessed Trinity

Verse 2
Holy, holy, holy! All the saints adore Thee
Casting down their golden crowns around the glassy sea

Cherubim and seraphim falling down before Thee
Which wert, and art, and evermore shalt be

Verse 3
Holy, holy, holy! Though the darkness hide Thee
Though the eye of sinful man Thy glory may not see

Only Thou art holy; there is none beside Thee
Perfect in power, in love and purity

Verse 4
Holy, holy, holy! Lord God Almighty
All Thy works shall praise Thy name in earth and sky and sea

Holy, holy, holy! Merciful and mighty
God in three Persons, blessed Trinity
`,
  },
  {
    author: 'Robert Robinson',
    text: `Come Thou Fount

Verse 1
Come, Thou Fount of every blessing
Tune my heart to sing Thy grace

Streams of mercy, never ceasing
Call for songs of loudest praise

Teach me some melodious sonnet
Sung by flaming tongues above

Praise the mount, I'm fixed upon it
Mount of Thy redeeming love

Verse 2
Here I raise my Ebenezer
Hither by Thy help I'm come

And I hope, by Thy good pleasure
Safely to arrive at home

Jesus sought me when a stranger
Wandering from the fold of God

He, to rescue me from danger
Interposed His precious blood

Verse 3
O to grace how great a debtor
Daily I'm constrained to be

Let Thy goodness, like a fetter
Bind my wandering heart to Thee

Prone to wander, Lord, I feel it
Prone to leave the God I love

Here's my heart, O take and seal it
Seal it for Thy courts above
`,
  },
];

export function seedThemes(): Theme[] {
  const fullBox = { x: 120, y: 120, w: STAGE_W - 240, h: STAGE_H - 240 };
  return [
    { id: 'theme-worship', name: 'Worship — Bold', background: null, box: fullBox, style: defaultTextStyle() },
    {
      id: 'theme-lower',
      name: 'Lower Third',
      background: null,
      box: { x: 160, y: 760, w: STAGE_W - 320, h: 240 },
      style: defaultTextStyle({ fontSize: 64, fontWeight: 600, vAlign: 'bottom', lineHeight: 1.2 }),
    },
    {
      id: 'theme-scripture',
      name: 'Scripture — Serif',
      background: 'linear-gradient(160deg, #0f172a 0%, #1e293b 100%)',
      box: { x: 200, y: 160, w: STAGE_W - 400, h: STAGE_H - 420 },
      style: defaultTextStyle({
        fontFamily: 'Playfair Display Variable', fontSize: 68, fontWeight: 500, lineHeight: 1.4,
        shadow: { enabled: false, color: 'rgba(0,0,0,0.6)', blur: 10, x: 0, y: 2 },
      }),
    },
    {
      id: 'theme-sermon',
      name: 'Sermon — Clean',
      background: '#111418',
      box: { x: 160, y: 140, w: STAGE_W - 320, h: STAGE_H - 280 },
      style: defaultTextStyle({
        fontFamily: 'Inter Variable', fontSize: 84, fontWeight: 700, align: 'left',
        shadow: { enabled: false, color: 'rgba(0,0,0,0.6)', blur: 10, x: 0, y: 2 },
      }),
    },
    {
      id: 'theme-impact',
      name: 'Impact — Condensed',
      background: null,
      box: fullBox,
      style: defaultTextStyle({ fontFamily: 'Bebas Neue', fontSize: 130, fontWeight: 400, uppercase: true, lineHeight: 1.05, letterSpacing: 2 }),
    },
  ];
}

export function seedMedia(): MediaItem[] {
  const gen = (id: string, name: string, css: string, animation: MediaItem['animation'] = 'drift'): MediaItem => ({
    id, name, kind: 'generated', css, animation, fit: 'cover', loop: true, muted: true,
  });
  return [
    gen('bg-midnight', 'Midnight Aurora',
      'radial-gradient(ellipse at 20% 30%, #3b82f6 0%, transparent 55%), radial-gradient(ellipse at 80% 70%, #7c3aed 0%, transparent 55%), radial-gradient(ellipse at 60% 20%, #0ea5e9 0%, transparent 45%), #050816', 'aurora'),
    gen('bg-ember', 'Ember Glow',
      'radial-gradient(ellipse at 25% 75%, #f97316 0%, transparent 55%), radial-gradient(ellipse at 75% 25%, #dc2626 0%, transparent 55%), radial-gradient(ellipse at 50% 50%, #7c2d12 0%, transparent 60%), #120504', 'aurora'),
    gen('bg-ocean', 'Deep Ocean',
      'radial-gradient(ellipse at 30% 20%, #06b6d4 0%, transparent 50%), radial-gradient(ellipse at 70% 80%, #1d4ed8 0%, transparent 55%), #020617', 'drift'),
    gen('bg-dawn', 'Golden Dawn',
      'radial-gradient(ellipse at 50% 100%, #fbbf24 0%, transparent 55%), radial-gradient(ellipse at 20% 30%, #be185d 0%, transparent 55%), radial-gradient(ellipse at 85% 20%, #7c3aed 0%, transparent 50%), #1a0b2e', 'aurora'),
    gen('bg-forest', 'Evergreen',
      'radial-gradient(ellipse at 70% 30%, #10b981 0%, transparent 50%), radial-gradient(ellipse at 20% 80%, #065f46 0%, transparent 60%), #03120d', 'drift'),
    gen('bg-violet', 'Violet Haze',
      'radial-gradient(ellipse at 30% 70%, #a855f7 0%, transparent 55%), radial-gradient(ellipse at 75% 30%, #ec4899 0%, transparent 50%), #0d0420', 'pulse'),
    gen('bg-steel', 'Steel Blue', 'linear-gradient(135deg, #0f172a 0%, #1e3a5f 50%, #0f172a 100%)', 'pulse'),
    gen('bg-black', 'Solid Black', '#000000', null),
  ];
}

function titleSlide(title: string, subtitle: string, background: string | null): Slide {
  const slide = makeSlide(null);
  slide.background = background;
  slide.elements.push(
    makeTextElement(title, null, {
      x: 160, y: 300, w: STAGE_W - 320, h: 260,
      style: defaultTextStyle({ fontSize: 150, fontWeight: 800, vAlign: 'bottom', lineHeight: 1.05 }),
    }),
    makeTextElement(subtitle, null, {
      x: 160, y: 590, w: STAGE_W - 320, h: 140,
      style: defaultTextStyle({ fontFamily: 'Inter Variable', fontSize: 54, fontWeight: 400, vAlign: 'top', color: 'rgba(255,255,255,0.85)' }),
    }),
  );
  return slide;
}

export function seedDoc(): Doc {
  const themes = seedThemes();
  const worship = themes[0];
  const sermonTheme = themes[3];

  const presentations: Record<string, Presentation> = {};
  const songIds: string[] = [];
  for (const s of SONGS) {
    const p = presentationFromSong(parseSong(s.text), 'Untitled', worship);
    p.ccli = { author: s.author, copyright: 'Public Domain' };
    presentations[p.id] = p;
    songIds.push(p.id);
  }

  // Give "It Is Well" a ready-made arrangement to show the feature off.
  const itIsWell = presentations[songIds[1]];
  const g = (name: string) => itIsWell.groups.find((x) => x.name === name)!.id;
  itIsWell.arrangements.push({
    id: uid(),
    name: 'Sunday AM',
    groupIds: [g('Verse 1'), g('Chorus'), g('Verse 2'), g('Chorus'), g('Verse 4'), g('Chorus'), g('Chorus')],
  });

  // Pre-service: welcome + live countdown.
  const welcome = newPresentation('Welcome & Countdown', null, 'general');
  const countdown = titleSlide('{timer:Service Countdown}', 'Service begins soon', null);
  countdown.elements[0].style!.fontFamily = 'Bebas Neue';
  countdown.elements[0].style!.fontSize = 280;
  countdown.elements[0].style!.fontWeight = 400;
  countdown.elements[0].y = 240;
  countdown.elements[0].h = 340;
  welcome.groups = [
    { id: uid(), name: 'Welcome', color: '#eab308', slides: [titleSlide('Welcome', "We're glad you're here", null)] },
    { id: uid(), name: 'Countdown', color: '#06b6d4', slides: [countdown] },
  ];
  presentations[welcome.id] = welcome;

  // A loop for the lobby and the minutes before the service: its own layer, advancing by itself.
  const announcements = newPresentation('Announcements', null, 'general');
  announcements.destination = 'announcements';
  announcements.advance = { seconds: 8, loop: true };
  announcements.groups = [
    {
      id: uid(), name: 'Announcements', color: '#f97316',
      slides: [
        titleSlide('Welcome Lunch', 'New here? Join us after the service in the hall', 'linear-gradient(135deg, #7c2d12 0%, #1c1917 100%)'),
        titleSlide('Youth Night', 'Fridays at 7 PM · Games, food and a short message', 'linear-gradient(135deg, #1e3a8a 0%, #0f172a 100%)'),
        titleSlide('Serve Day', 'Saturday 9 AM · Sign up at the welcome desk', 'linear-gradient(135deg, #14532d 0%, #0c0a09 100%)'),
      ],
    },
  ];
  presentations[announcements.id] = announcements;

  // Sermon notes.
  const sermon = newPresentation('Sermon — Anchored', sermonTheme, 'sermon');
  sermon.groups = groupsFromParsed(
    parseSong(`[Title]
Anchored
Hope that holds in every storm

[Point 1]
1. Hope has a source
"We have this hope as an anchor for the soul"

[Point 2]
2. Hope has a shape
It looks like faithfulness on ordinary days

[Point 3]
3. Hope has a future
What God began, He will complete

[Blank]
`).groups,
    sermonTheme,
  );
  for (const grp of sermon.groups) for (const s of grp.slides) s.background = sermonTheme.background;
  sermon.groups[sermon.groups.length - 1].slides = [{ ...makeSlide(null), background: '#000000' }];
  presentations[sermon.id] = sermon;

  const item = (presentationId: string) => ({ id: uid(), type: 'presentation' as const, presentationId });
  const header = (title: string, color: string) => ({ id: uid(), type: 'header' as const, title, color });
  const playlist: Playlist = {
    id: uid(),
    name: 'Sunday Service',
    items: [
      header('Pre-Service', '#06b6d4'),
      item(welcome.id),
      item(announcements.id),
      header('Worship', '#3b82f6'),
      item(songIds[0]),
      item(songIds[1]),
      item(songIds[2]),
      header('Message', '#f59e0b'),
      item(sermon.id),
      header('Response', '#a855f7'),
      item(songIds[3]),
    ],
  };

  const logo = makeSlide(null);
  logo.elements.push(
    makeTextElement('GRACE CHURCH', null, {
      x: STAGE_W - 520, y: 50, w: 460, h: 70,
      style: defaultTextStyle({ fontFamily: 'Inter Variable', fontSize: 34, fontWeight: 800, align: 'right', letterSpacing: 6, color: 'rgba(255,255,255,0.85)' }),
    }),
  );
  const live = makeSlide(null);
  live.elements.push(
    { id: uid(), type: 'shape', x: 60, y: 50, w: 150, h: 60, opacity: 1, fill: '#dc2626', cornerRadius: 10 },
    makeTextElement('LIVE', null, {
      x: 60, y: 50, w: 150, h: 60,
      style: defaultTextStyle({ fontFamily: 'Inter Variable', fontSize: 34, fontWeight: 800, letterSpacing: 4, shadow: { enabled: false, color: '#000', blur: 0, x: 0, y: 0 } }),
    }),
  );

  const media = seedMedia();
  const [main, stream, ...otherScreens] = defaultScreens();
  const timers: Doc['timers'] = [
    { id: uid(), name: 'Service Countdown', type: 'countdown', duration: 300, target: '10:00', allowOverrun: false },
    { id: uid(), name: 'Sermon', type: 'countdown', duration: 35 * 60, target: '10:00', allowOverrun: true },
    { id: uid(), name: 'Service Start', type: 'countdownTo', duration: 0, target: '10:00', allowOverrun: false },
    { id: uid(), name: 'Stopwatch', type: 'elapsed', duration: 0, target: '10:00', allowOverrun: false },
  ];
  const logoId = uid();
  const stageLayouts = defaultStageLayouts();
  // A few macros to show what they are for: one click sets the room up for a part of the service.
  const macros: Macro[] = [
    {
      id: 'macro-walk-in', name: 'Walk-in', color: '#06b6d4',
      actions: [
        { id: uid(), type: 'media', mediaId: 'bg-ocean' },
        { id: uid(), type: 'prop', propId: logoId, op: 'show' },
        { id: uid(), type: 'timer', timerId: timers[0].id, op: 'restart' },
        { id: uid(), type: 'stageLayout', layoutId: stageLayouts[0].id, screenId: null },
      ],
    },
    {
      id: 'macro-worship', name: 'Worship', color: '#3b82f6',
      actions: [
        { id: uid(), type: 'media', mediaId: 'bg-midnight' },
        { id: uid(), type: 'clear', layer: 'announcements' },
        { id: uid(), type: 'clear', layer: 'props' },
        { id: uid(), type: 'stageLayout', layoutId: stageLayouts[1].id, screenId: null },
      ],
    },
    {
      id: 'macro-sermon', name: 'Sermon', color: '#f59e0b',
      actions: [
        { id: uid(), type: 'media', mediaId: 'bg-steel' },
        { id: uid(), type: 'timer', timerId: timers[1].id, op: 'restart' },
        { id: uid(), type: 'stageLayout', layoutId: stageLayouts[2].id, screenId: null },
      ],
    },
    { id: 'macro-blackout', name: 'Blackout', color: '#ef4444', actions: [{ id: uid(), type: 'clear', layer: 'all' }] },
  ];

  return {
    version: 7,
    presentations,
    playlists: [playlist],
    themes,
    media,
    timers,
    messages: [
      {
        id: uid(), name: 'Nursery Call', template: 'Parent of child #{Number}, please come to the nursery',
        position: 'bottom', background: 'rgba(15,23,42,0.92)', color: '#ffffff', fontSize: 54,
      },
      {
        id: uid(), name: 'Vehicle', template: 'Would the owner of a {Vehicle} please see an usher',
        position: 'bottom', background: 'rgba(15,23,42,0.92)', color: '#ffffff', fontSize: 54,
      },
      {
        id: uid(), name: 'Starting Soon', template: 'Service begins in {timer:Service Countdown}',
        position: 'top', background: 'rgba(37,99,235,0.92)', color: '#ffffff', fontSize: 54,
      },
    ],
    props: [
      { id: logoId, name: 'Church Name', slide: logo },
      { id: uid(), name: 'Live Bug', slide: live },
    ],
    masks: [
      newMask('Rounded corners', { radius: 70 }),
      newMask('Soft edges', { feather: 90 }),
      newMask('Oval', { shape: 'ellipse', feather: 20 }),
    ],
    videoInputs: [],
    stageLayouts,
    macros,
    audioPlaylists: [],
    // One button per part of the service: what every screen shows, and what the side screens show instead.
    scenes: [
      { id: 'scene-walk-in', name: 'Walk-in', color: '#06b6d4', all: 'bg-ocean', screens: { sides: 'bg-violet' } },
      { id: 'scene-worship', name: 'Worship', color: '#3b82f6', all: 'bg-midnight', screens: { sides: 'bg-ember' } },
      { id: 'scene-sermon', name: 'Sermon', color: '#f59e0b', all: 'bg-steel', screens: {} },
    ],
    screens: [main, stream, { id: 'sides', name: 'Sides', kind: 'audience', background: 'black', display: null }, ...otherScreens],
    looks: defaultLooks(themes),
    settings: {
      slideTransition: { type: 'dissolve', duration: 350 },
      mediaTransition: { type: 'dissolve', duration: 900 },
      thumbSize: 220,
      stage: { timerId: null },
      lookId: 'look-default',
      network: { enabled: false, port: 4680, remote: false, pin: newPin() },
      copyright: { enabled: true, licenseNumber: '' },
      midi: { enabled: false, bindings: [] },
      audio: { fade: 1.5 },
    },
  };
}
