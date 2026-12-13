// PowerPoint (.pptx): the text of each slide, in slide order, with speaker
// notes. Layout, pictures and animation are not carried over.
import { byName, parseXml } from './xml';
import { ImportError, type ImportedPresentation, type ImportedSlide } from './types';

type Files = Record<string, Uint8Array>;

const read = (files: Files, path: string): string | null => (files[path] ? new TextDecoder().decode(files[path]) : null);

/** Resolves "../notesSlides/notesSlide1.xml" against "ppt/slides/slide1.xml". */
function resolve(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function relationships(files: Files, part: string): { id: string; type: string; target: string }[] {
  const dir = part.split('/').slice(0, -1).join('/');
  const name = part.split('/').pop()!;
  const xml = read(files, `${dir}/_rels/${name}.rels`);
  if (!xml) return [];
  return byName(parseXml(xml), 'Relationship').map((r) => ({
    id: r.getAttribute('Id') ?? '',
    type: (r.getAttribute('Type') ?? '').split('/').pop() ?? '',
    target: resolve(part, r.getAttribute('Target') ?? ''),
  }));
}

/** Paragraphs of a shape's text body; <a:br/> breaks a line within a paragraph. */
function paragraphs(shape: Element): string[] {
  return byName(shape, 'p')
    .map((p) => {
      let line = '';
      const walk = (node: Element) => {
        for (const child of Array.from(node.children)) {
          if (child.localName === 't') line += child.textContent ?? '';
          else if (child.localName === 'br') line += '\n';
          else if (child.localName === 'r' || child.localName === 'fld') walk(child);
        }
      };
      walk(p);
      return line.replace(/[ \t]+$/gm, '');
    })
    .filter((l) => l.trim());
}

function shapeTexts(xml: string, skipTypes: string[]): string[] {
  const out: string[] = [];
  for (const sp of byName(parseXml(xml), 'sp')) {
    const type = byName(sp, 'ph')[0]?.getAttribute('type') ?? '';
    if (skipTypes.includes(type)) continue;
    const text = paragraphs(sp).join('\n');
    if (text) out.push(text);
  }
  return out;
}

export function parsePptx(files: Files, fallbackTitle: string): ImportedPresentation {
  const main = read(files, 'ppt/presentation.xml');
  if (!main) throw new ImportError('This is not a PowerPoint presentation');
  const rels = relationships(files, 'ppt/presentation.xml');
  const order = byName(parseXml(main), 'sldId')
    .map((s) => s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? s.getAttribute('r:id'))
    .map((id) => rels.find((r) => r.id === id)?.target)
    .filter((t): t is string => !!t && !!files[t]);

  const slides: ImportedSlide[] = order.map((path) => {
    const text = shapeTexts(read(files, path)!, ['sldNum', 'dt', 'ftr']).join('\n');
    const notesPath = relationships(files, path).find((r) => r.type === 'notesSlide')?.target;
    const notesXml = notesPath ? read(files, notesPath) : null;
    const notes = notesXml ? shapeTexts(notesXml, ['sldNum', 'sldImg', 'dt', 'ftr', 'hdr']).join('\n') : '';
    return { text, notes: notes || undefined };
  });
  if (!slides.length) throw new ImportError('No slides were found in this presentation');
  return { title: fallbackTitle, category: 'general', groups: [{ name: 'Slides', slides }] };
}
