import { ImportError } from './types';

export function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text.replace(/^\ufeff/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new ImportError('The file is not valid XML');
  return doc;
}

/** Descendants by local name, whatever namespace prefix the file uses. */
export function byName(root: Document | Element, name: string): Element[] {
  return Array.from(root.getElementsByTagNameNS('*', name));
}

export function childrenByName(root: Element, name: string): Element[] {
  return Array.from(root.children).filter((c) => c.localName === name);
}

export function decodeBase64(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}
