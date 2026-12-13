// ProPresenter 7 documents (.pro) and playlists. These are protobuf messages;
// the field numbers below follow the community-documented schema
// (github.com/greyshirtguy/ProPresenter7-Proto). We read the words, structure
// and song details — groups, slide text, notes, arrangements, CCLI — and leave
// styling to our own themes.
import { Message } from './protobuf';
import { rtfToText } from './rtf';
import { ImportError, type ImportedGroup, type ImportedPlaylist, type ImportedPresentation, type ImportedSlide } from './types';

const uuidOf = (m: Message | null): string => m?.string(1) ?? '';

function cssColor(m: Message | null): string | undefined {
  if (!m) return undefined;
  const c = [m.float(1), m.float(2), m.float(3)].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const latin1 = (b: Uint8Array | null): string => {
  if (!b) return '';
  // RTF is 7-bit by specification; Latin-1 keeps any stray byte intact.
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};

/** The slide a cue shows: the text of its visible text elements, in order, plus its notes. */
function slideFromCue(cue: Message, flagsPresent: boolean): ImportedSlide | null {
  for (const action of cue.messages(10)) {
    const presentationSlide = action.message(23)?.message(2); // Action.slide → SlideType.presentation
    if (!presentationSlide) continue;
    const base = presentationSlide.message(1);
    const texts: string[] = [];
    for (const wrapper of base?.messages(1) ?? []) {
      const element = wrapper.message(1); // Slide.Element.element → Graphics.Element
      if (!element || element.bool(16)) continue; // hidden
      const text = rtfToText(latin1(element.message(13)?.bytes(5) ?? null)).trim();
      if (text) texts.push(text);
    }
    const notes = rtfToText(latin1(presentationSlide.message(2)?.bytes(1) ?? null)).trim();
    return {
      text: texts.join('\n'),
      notes: notes || undefined,
      enabled: flagsPresent ? cue.bool(12) : true,
    };
  }
  return null;
}

const CATEGORY: Record<string, ImportedPresentation['category']> = { song: 'song', sermon: 'sermon', scripture: 'scripture', bible: 'scripture' };

export function parsePro7(bytes: Uint8Array, fallbackTitle: string): ImportedPresentation {
  let doc: Message;
  try {
    doc = new Message(bytes);
  } catch {
    throw new ImportError('This is not a ProPresenter 7 document');
  }
  const cues = new Map<string, Message>();
  for (const cue of doc.messages(13)) cues.set(uuidOf(cue.message(1)), cue);
  const cueGroups = doc.messages(12);
  if (!cues.size && !cueGroups.length) throw new ImportError('This is not a ProPresenter 7 document');

  // The format leaves out "false", so a disabled slide simply lacks the flag. If no
  // slide carries it at all, the file predates the flag and everything is enabled.
  const flags = [...cues.values()].some((c) => c.has(12));

  const groups: ImportedGroup[] = [];
  const used = new Set<string>();
  for (const cg of cueGroups) {
    const g = cg.message(1);
    const slides: ImportedSlide[] = [];
    for (const id of cg.messages(2)) {
      const key = uuidOf(id);
      const cue = cues.get(key);
      const slide = cue && slideFromCue(cue, flags);
      if (slide) {
        slides.push(slide);
        used.add(key);
      }
    }
    groups.push({ key: uuidOf(g?.message(1) ?? null), name: g?.string(2) || 'Group', color: cssColor(g?.message(3) ?? null), slides });
  }
  // Cues that belong to no group (older documents) still carry slides.
  const loose: ImportedSlide[] = [];
  for (const [key, cue] of cues) {
    if (used.has(key)) continue;
    const slide = slideFromCue(cue, flags);
    if (slide) loose.push(slide);
  }
  if (loose.length) groups.push({ name: 'Slides', slides: loose });

  const selected = uuidOf(doc.message(10));
  const arrangements = doc.messages(11).map((a) => ({
    name: a.string(2) || 'Arrangement',
    groupKeys: a.messages(3).map(uuidOf),
    selected: !!selected && uuidOf(a.message(1)) === selected,
  }));

  const ccli = doc.message(14);
  const year = ccli?.number(5);
  const publisher = ccli?.string(4);
  const category = CATEGORY[doc.string(6).toLowerCase()];
  const songNumber = ccli?.number(6);
  return {
    title: doc.string(3) || ccli?.string(3) || fallbackTitle,
    category: category ?? (songNumber || arrangements.length || groups.some((g) => /verse|chorus/i.test(g.name)) ? 'song' : 'general'),
    groups: groups.filter((g) => g.slides.length),
    arrangements,
    ccli: ccli
      ? {
          songNumber: songNumber ? String(songNumber) : undefined,
          author: ccli.string(1) || ccli.string(2) || undefined,
          copyright: [year ? `© ${year}` : '', publisher].filter(Boolean).join(' ') || undefined,
        }
      : undefined,
  };
}

/** File name without folders or extension, from a ProPresenter URL message. */
function documentName(url: Message | null): string {
  const raw = url?.string(1) || url?.string(2) || url?.message(4)?.string(2) || url?.message(5)?.string(3) || '';
  let path = raw;
  try {
    path = decodeURIComponent(raw);
  } catch {
    /* keep as is */
  }
  return path.split(/[\\/]/).pop()!.replace(/\.pro$/i, '');
}

/** The playlists inside a ProPresenter 7 playlist file (the `data` entry of a .proPlaylist). */
export function parsePro7Playlists(bytes: Uint8Array): ImportedPlaylist[] {
  let root: Message | null;
  try {
    root = new Message(bytes).message(3);
  } catch {
    root = null;
  }
  if (!root) throw new ImportError('This is not a ProPresenter 7 playlist');
  const out: ImportedPlaylist[] = [];
  const walk = (node: Message) => {
    const items = node.message(13)?.messages(1) ?? [];
    if (items.length) {
      const list: ImportedPlaylist = { name: node.string(2) || 'Playlist', items: [] };
      for (const item of items) {
        const pres = item.message(4);
        if (item.has(3)) list.items.push({ header: item.string(2) || 'Section' });
        else if (pres) {
          const name = documentName(pres.message(1)) || item.string(2);
          if (name) list.items.push({ presentation: name, arrangement: pres.string(5) || undefined });
        }
      }
      if (list.items.length) out.push(list);
    }
    for (const child of [...(node.message(12)?.messages(1) ?? []), ...node.messages(9)]) walk(child);
  };
  walk(root);
  return out;
}
