// Plain text out of RTF. ProPresenter stores slide text as RTF (Cocoa-flavoured
// on macOS, Windows-flavoured on Windows); we keep the words and line breaks
// and let our own themes do the styling.

const CP1252: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021,
  0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018,
  0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc,
  0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

/** Groups whose contents are not document text. */
const SKIP_DESTINATIONS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr',
  'footerl', 'footerr', 'footnote', 'listtable', 'listoverridetable', 'generator', 'themedata',
  'colorschememapping', 'datastore', 'latentstyles', 'rsidtbl', 'xmlnstbl', 'mmathPr', 'pgdsctbl',
  'expandedcolortbl', 'fldinst',
]);

const SYMBOL_WORDS: Record<string, string> = {
  par: '\n', line: '\n', sect: '\n', page: '\n', tab: '\t', emdash: '\u2014', endash: '\u2013',
  lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201c', rdblquote: '\u201d', bullet: '\u2022',
  emspace: ' ', enspace: ' ', qmspace: ' ',
};

export function looksLikeRtf(s: string): boolean {
  return /^\s*\{\\rtf/.test(s);
}

export function rtfToText(rtf: string): string {
  if (!looksLikeRtf(rtf)) return rtf;
  let out = '';
  // One entry per open group: whether its text is hidden, and how many
  // fallback characters follow a \u escape (\uc).
  const stack: { skip: boolean; uc: number }[] = [];
  let skip = false;
  let uc = 1;
  let pendingSkip = 0; // fallback characters still to drop after a \u escape
  let i = 0;
  const n = rtf.length;

  const emit = (s: string) => {
    if (pendingSkip > 0) {
      pendingSkip--;
      return;
    }
    if (!skip) out += s;
  };

  while (i < n) {
    const ch = rtf[i];
    if (ch === '{') {
      stack.push({ skip, uc });
      pendingSkip = 0;
      i++;
    } else if (ch === '}') {
      const top = stack.pop();
      if (top) ({ skip, uc } = top);
      pendingSkip = 0;
      i++;
    } else if (ch === '\\') {
      const next = rtf[i + 1];
      if (next === undefined) break;
      if (next === "'") {
        const code = parseInt(rtf.substr(i + 2, 2), 16);
        i += 4;
        if (!Number.isNaN(code)) emit(String.fromCharCode(CP1252[code] ?? code));
      } else if (/[a-zA-Z]/.test(next)) {
        let j = i + 1;
        while (j < n && /[a-zA-Z]/.test(rtf[j])) j++;
        const word = rtf.slice(i + 1, j);
        let k = j;
        if (rtf[k] === '-') k++;
        while (k < n && /[0-9]/.test(rtf[k])) k++;
        const param = k > j ? Number(rtf.slice(j, k)) : null;
        if (rtf[k] === ' ') k++; // one space ends a control word and is not text
        i = k;
        if (word === 'u' && param !== null) {
          emit(String.fromCharCode(param < 0 ? param + 65536 : param));
          pendingSkip = uc;
        } else if (word === 'uc' && param !== null) {
          uc = param;
        } else if (word === 'bin' && param !== null) {
          i += param;
        } else if (SYMBOL_WORDS[word] !== undefined) {
          emit(SYMBOL_WORDS[word]);
        } else if (SKIP_DESTINATIONS.has(word)) {
          skip = true;
        }
      } else {
        // Control symbol.
        i += 2;
        if (next === '*') skip = true; // {\*\destination \u2026} is ignorable
        else if (next === '\n' || next === '\r') {
          emit('\n');
          if (next === '\r' && rtf[i] === '\n') i++;
        } else if (next === '~') emit('\u00a0');
        else if (next === '_') emit('\u2011');
        else if (next === '\\' || next === '{' || next === '}') emit(next);
        // \- (optional hyphen), \| and \: carry no text
      }
    } else if (ch === '\n' || ch === '\r') {
      i++; // raw line breaks are formatting of the file, not of the text
    } else {
      emit(ch);
      i++;
    }
  }

  return out
    .replace(/\u2028|\u2029|\u000b|\u000c/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+$/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}
