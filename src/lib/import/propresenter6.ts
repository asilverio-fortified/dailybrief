// ProPresenter 4, 5 and 6 documents (.pro4 / .pro5 / .pro6): XML with the
// slide text stored as base64 RTF.
import { rtfToText } from './rtf';
import { byName, decodeBase64, parseXml } from './xml';
import { ImportError, type ImportedGroup, type ImportedPresentation, type ImportedSlide } from './types';

/** "0.2 0.4 1 1" (RGBA 0–1) → CSS colour. */
function cssColor(value: string | null): string | undefined {
  const parts = (value ?? '').trim().split(/\s+/).map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) return undefined;
  const [r, g, b, a = 1] = parts;
  if (a === 0) return undefined;
  return `#${[r, g, b].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** A named value: version 6 uses child elements, 4 and 5 use attributes. */
function ivar(el: Element, name: string): string | null {
  const attr = el.getAttribute(name);
  if (attr !== null) return attr;
  const child = Array.from(el.children).find((c) => c.getAttribute('rvXMLIvarName') === name);
  return child ? (child.textContent ?? '') : null;
}

function elementText(el: Element): string {
  for (const key of ['RTFData', 'PlainText']) {
    const raw = ivar(el, key);
    if (!raw?.trim()) continue;
    try {
      const text = rtfToText(decodeBase64(raw)).trim();
      if (text) return text;
    } catch {
      /* not base64 — try the next representation */
    }
  }
  return '';
}

function readSlide(el: Element): ImportedSlide {
  const texts = byName(el, 'RVTextElement').map(elementText).filter(Boolean);
  return {
    text: texts.join('\n'),
    notes: el.getAttribute('notes')?.trim() || undefined,
    enabled: el.getAttribute('enabled') !== 'false' && el.getAttribute('enabled') !== '0',
  };
}

export function parsePro6(xml: string, fallbackTitle: string): ImportedPresentation {
  const doc = parseXml(xml);
  const root = doc.documentElement;
  if (root.localName !== 'RVPresentationDocument') throw new ImportError('This is not a ProPresenter document');

  const groups: ImportedGroup[] = [];
  const groupings = byName(root, 'RVSlideGrouping');
  if (groupings.length) {
    for (const g of groupings) {
      const slides = byName(g, 'RVDisplaySlide').map(readSlide);
      if (!slides.length) continue;
      groups.push({
        key: g.getAttribute('uuid') ?? undefined,
        name: g.getAttribute('name')?.trim() || 'Slides',
        color: cssColor(g.getAttribute('color')),
        slides,
      });
    }
  } else {
    // Version 4 has no groups; a slide's label starts a new section.
    for (const el of byName(root, 'RVDisplaySlide')) {
      const label = el.getAttribute('label')?.trim();
      if (label || !groups.length) groups.push({ name: label || 'Slides', slides: [] });
      groups[groups.length - 1].slides.push(readSlide(el));
    }
  }

  // Group ids: <NSString>id</NSString> in version 6, <NSMutableString serialization-native-value="id"/> in 5.
  const arrangements = byName(root, 'RVSongArrangement').map((a) => ({
    name: a.getAttribute('name')?.trim() || 'Arrangement',
    groupKeys: [...byName(a, 'NSString'), ...byName(a, 'NSMutableString')]
      .map((n) => (n.getAttribute('serialization-native-value') ?? n.textContent ?? '').trim())
      .filter(Boolean),
  }));

  const attr = (name: string) => root.getAttribute(name)?.trim() || '';
  const year = attr('CCLICopyrightYear') || attr('CCLICopyrightInfo');
  const publisher = attr('CCLIPublisher');
  const songNumber = attr('CCLISongNumber') || attr('CCLILicenseNumber');
  const category = attr('category').toLowerCase();
  if (!groups.length) throw new ImportError('No slides were found in this document');
  return {
    title: attr('CCLISongTitle') || fallbackTitle,
    category: category === 'sermon' ? 'sermon' : category === 'bible' || category === 'scripture' ? 'scripture' : category === 'presentation' ? 'general' : 'song',
    groups,
    arrangements: arrangements.filter((a) => a.groupKeys.length),
    ccli: {
      songNumber: songNumber || undefined,
      author: attr('CCLIAuthor') || attr('CCLIArtistCredits') || attr('author') || undefined,
      copyright: [year ? `© ${year}` : '', publisher].filter(Boolean).join(' ') || undefined,
    },
  };
}
