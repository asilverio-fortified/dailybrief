// Converts public-domain Bible JSON downloads into Stagelight's compact format:
//   { id, name, language, books: string[][][] }   // books[book][chapter][verse]
// Usage: node scripts/build-bibles.cjs <download-dir> <out-dir>
// Sources (public-domain texts):
//   en_kjv.json  — github.com/thiagobodruk/bible            (King James Version)
//   ASV.json     — github.com/scrollmapper/bible_databases  (American Standard Version, 1901)
//   SpaRV.json   — github.com/scrollmapper/bible_databases  (Reina-Valera, 1909)
const fs = require('fs');
const path = require('path');
const [, , inDir, outDir] = process.argv;
if (!inDir || !outDir) throw new Error('usage: build-bibles.cjs <in> <out>');

const clean = (s) => String(s).replace(/\{([^}]*)\}/g, '$1').replace(/\s+/g, ' ').trim();

function check(id, books) {
  if (books.length !== 66) throw new Error(`${id}: expected 66 books, got ${books.length}`);
  if (books[0].length !== 50 || books[65].length !== 22 || books[18].length !== 150)
    throw new Error(`${id}: unexpected chapter counts`);
}

function write(id, name, language, books) {
  check(id, books);
  const out = path.join(outDir, `${id}.json`);
  fs.writeFileSync(out, JSON.stringify({ id, name, language, books }));
  console.log(id, (fs.statSync(out).size / 1e6).toFixed(2) + ' MB', '| John 3:16 →', books[42][2][15]);
}

const kjv = JSON.parse(fs.readFileSync(path.join(inDir, 'en_kjv.json'), 'utf8').replace(/^﻿/, ''));
write('kjv', 'King James Version', 'en', kjv.map((b) => b.chapters.map((c) => c.map(clean))));

for (const [file, id, name, language] of [
  ['ASV.json', 'asv', 'American Standard Version (1901)', 'en'],
  ['SpaRV.json', 'rv1909', 'Reina-Valera (1909)', 'es'],
]) {
  const src = JSON.parse(fs.readFileSync(path.join(inDir, file), 'utf8'));
  write(id, name, language, src.books.map((b) => b.chapters.map((c) => c.verses.map((v) => clean(v.text)))));
}
