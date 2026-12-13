// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { buildPresentation, planImport, readImportFiles, type SourceFile } from '../index';
import { parseChordPro } from '../chordpro';
import { parseOpenLyrics, sectionName } from '../openlyrics';
import { parsePro6 } from '../propresenter6';
import { parsePro7, parsePro7Playlists } from '../propresenter7';
import { rtfToText } from '../rtf';
import { parseSongSelectUsr } from '../songselect';
import { seedThemes } from '../../../store/seed';
import { flatten } from '../../presentation';
import { primaryText } from '../../util';
import { PRO7_PLAYLIST, PRO7_PRESENTATION } from './fixtures';

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (s: string) => btoa(s);
const file = (name: string, content: string | Uint8Array): SourceFile => ({
  name,
  bytes: typeof content === 'string' ? strToU8(content) : content,
});

describe('rtfToText', () => {
  it('reads macOS-style RTF with backslash line breaks', () => {
    const rtf = '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2709\n{\\fonttbl\\f0\\fnil\\fcharset0 Helvetica;}\n{\\colortbl;\\red255\\green255\\blue255;}\n{\\*\\expandedcolortbl;;}\n\\pard\\qc\n\n\\f0\\fs120 \\cf1 Line one\\\nLine two}';
    expect(rtfToText(rtf)).toBe('Line one\nLine two');
  });
  it('reads Windows-style RTF with \\par and nested groups', () => {
    const rtf = '{\\rtf0\\ansi{\\fonttbl\\f0 Arial;}{\\ltrpar\\qc{\\ltrch\\f0\\fs96 First}\\par}{\\ltrpar{\\ltrch Second}\\par}}';
    expect(rtfToText(rtf)).toBe('First\nSecond');
  });
  it('decodes hex and unicode escapes and skips their fallback characters', () => {
    expect(rtfToText("{\\rtf1 I\\'92m \\u8220?here\\u8221? \\emdash  caf\\u233\\'e9 \\u-10179?\\u-8704?}")).toBe('I’m “here” — café 😀');
    expect(rtfToText('{\\rtf1\\uc0 \\u233 t\\u233}')).toBe('été');
  });
  it('keeps escaped braces and backslashes, and returns plain text untouched', () => {
    expect(rtfToText('{\\rtf1 a \\{b\\} c\\\\d}')).toBe('a {b} c\\d');
    expect(rtfToText('Just words\nand more')).toBe('Just words\nand more');
  });
});

describe('ProPresenter 7', () => {
  const pres = parsePro7(b64(PRO7_PRESENTATION), 'fallback');

  it('reads title, groups, slide text and song details', () => {
    expect(pres.title).toBe('Amazing Grace');
    expect(pres.category).toBe('song');
    expect(pres.groups.map((g) => [g.name, g.slides.length])).toEqual([['Verse 1', 2], ['Chorus', 1], ['Ending', 1]]);
    expect(pres.groups[0].slides[0].text).toBe('Amazing grace! How sweet the sound\nThat saved a wretch like me');
    expect(pres.groups[0].slides[1].text).toBe('I once was lost, but now am found\nWas blind, but now I see');
    expect(pres.groups[1].slides[0].text).toBe('“My chains are gone” — I’ve been set free\nCafé {sic}');
    expect(pres.ccli).toEqual({ songNumber: '22025', author: 'John Newton', copyright: '© 1779 Public Domain' });
    expect(pres.groups[0].color).toBe('#0066ff');
  });
  it('reads notes, disabled slides, several text boxes and skips hidden ones', () => {
    expect(pres.groups[0].slides[1].notes).toBe('Band in softly');
    expect(pres.groups[0].slides[0].enabled).toBe(true);
    const ending = pres.groups[2].slides[0];
    expect(ending.enabled).toBe(false);
    expect(ending.text).toBe('Praise God — Amen\nnaïve\nSecond box');
  });
  it('reads arrangements and which one is selected', () => {
    expect(pres.arrangements).toEqual([{ name: 'Sunday', groupKeys: ['G1', 'G2', 'G3', 'G2'], selected: true }]);
  });
  it('reads playlists, including nested folders and both path styles', () => {
    expect(parsePro7Playlists(b64(PRO7_PLAYLIST))).toEqual([
      { name: 'Sunday AM', items: [{ header: 'Worship' }, { presentation: 'Amazing Grace', arrangement: 'Sunday' }, { presentation: 'It Is Well', arrangement: undefined }] },
      { name: 'Wednesday', items: [{ presentation: 'Holy Holy Holy', arrangement: undefined }] },
    ]);
  });
  it('rejects data that is not a document', () => {
    expect(() => parsePro7(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff]), 'x')).toThrow(/not a ProPresenter 7/);
    expect(() => parsePro7(strToU8('hello world, this is text'), 'x')).toThrow();
  });
});

const rtf = (lines: string[]) => toB64(`{\\rtf1\\ansi{\\fonttbl\\f0 Helvetica;}\\f0\\fs96 ${lines.join('\\\n')}}`);

const PRO6 = `<?xml version="1.0" encoding="utf-8"?>
<RVPresentationDocument CCLIArtistCredits="" CCLIAuthor="Horatio Spafford" CCLICopyrightYear="1873" CCLIPublisher="Public Domain" CCLISongNumber="25376" CCLISongTitle="It Is Well" category="Song" height="1080" width="1920" versionNumber="600">
  <array rvXMLIvarName="groups">
    <RVSlideGrouping color="0 0 1 1" name="Verse 1" uuid="G-V1">
      <array rvXMLIvarName="slides">
        <RVDisplaySlide enabled="true" label="" notes="Start quietly" UUID="S1">
          <array rvXMLIvarName="displayElements">
            <RVTextElement displayName="Default">
              <NSString rvXMLIvarName="PlainText">${toB64('ignored when RTF is present')}</NSString>
              <NSString rvXMLIvarName="RTFData">${rtf(['When peace like a river', 'attendeth my way'])}</NSString>
            </RVTextElement>
          </array>
        </RVDisplaySlide>
        <RVDisplaySlide enabled="false" label="" notes="" UUID="S2">
          <array rvXMLIvarName="displayElements">
            <RVTextElement><NSString rvXMLIvarName="PlainText">${toB64('Plain only')}</NSString></RVTextElement>
          </array>
        </RVDisplaySlide>
      </array>
    </RVSlideGrouping>
    <RVSlideGrouping color="1 0 0 1" name="Chorus" uuid="G-C">
      <array rvXMLIvarName="slides">
        <RVDisplaySlide enabled="true" UUID="S3">
          <array rvXMLIvarName="displayElements">
            <RVTextElement><NSString rvXMLIvarName="RTFData">${rtf(['It is well', 'with my soul'])}</NSString></RVTextElement>
          </array>
        </RVDisplaySlide>
      </array>
    </RVSlideGrouping>
  </array>
  <array rvXMLIvarName="arrangements">
    <RVSongArrangement color="0 0 0 0" name="Short" uuid="A1">
      <array rvXMLIvarName="groupIDs"><NSString>G-C</NSString><NSString>G-V1</NSString><NSString>G-C</NSString></array>
    </RVSongArrangement>
  </array>
</RVPresentationDocument>`;

const PRO5 = `<RVPresentationDocument CCLISongTitle="" CCLIAuthor="" versionNumber="500" category="Presentation">
  <groups containerClass="NSMutableArray">
    <RVSlideGrouping name="Point 1" uuid="G1" color="0 1 0 1" serialization-array-index="0">
      <slides containerClass="NSMutableArray">
        <RVDisplaySlide enabled="1" notes="" UUID="S1" serialization-array-index="0">
          <displayElements containerClass="NSMutableArray">
            <RVTextElement RTFData="${rtf(['Anchored in hope'])}" serialization-array-index="0"/>
          </displayElements>
        </RVDisplaySlide>
      </slides>
    </RVSlideGrouping>
  </groups>
  <arrangements containerClass="NSMutableArray">
    <RVSongArrangement name="Twice" uuid="A1">
      <groupIDs containerClass="NSMutableArray">
        <NSMutableString serialization-native-value="G1" serialization-array-index="0"/>
        <NSMutableString serialization-native-value="G1" serialization-array-index="1"/>
      </groupIDs>
    </RVSongArrangement>
  </arrangements>
</RVPresentationDocument>`;

describe('ProPresenter 6 and earlier', () => {
  it('reads a version 6 document', () => {
    const p = parsePro6(PRO6, 'fallback');
    expect(p.title).toBe('It Is Well');
    expect(p.category).toBe('song');
    expect(p.groups.map((g) => g.name)).toEqual(['Verse 1', 'Chorus']);
    expect(p.groups[0].slides[0]).toEqual({ text: 'When peace like a river\nattendeth my way', notes: 'Start quietly', enabled: true });
    expect(p.groups[0].slides[1]).toEqual({ text: 'Plain only', notes: undefined, enabled: false });
    expect(p.groups[0].color).toBe('#0000ff');
    expect(p.arrangements).toEqual([{ name: 'Short', groupKeys: ['G-C', 'G-V1', 'G-C'] }]);
    expect(p.ccli).toEqual({ songNumber: '25376', author: 'Horatio Spafford', copyright: '© 1873 Public Domain' });
  });
  it('reads a version 5 document, where values are attributes', () => {
    const p = parsePro6(PRO5, 'Sermon notes');
    expect(p.title).toBe('Sermon notes');
    expect(p.category).toBe('general');
    expect(p.groups).toEqual([{ key: 'G1', name: 'Point 1', color: '#00ff00', slides: [{ text: 'Anchored in hope', notes: undefined, enabled: true }] }]);
    expect(p.arrangements).toEqual([{ name: 'Twice', groupKeys: ['G1', 'G1'] }]);
  });
  it('rejects other XML', () => {
    expect(() => parsePro6('<html><body/></html>', 'x')).toThrow(/not a ProPresenter/);
    expect(() => parsePro6('<RVPresentationDocument/>', 'x')).toThrow(/No slides/);
  });
});

const OPENLYRICS = `<?xml version="1.0" encoding="UTF-8"?>
<song xmlns="http://openlyrics.info/namespace/2009/song" version="0.8">
  <properties>
    <titles><title>Holy, Holy, Holy</title><title lang="es">Santo, Santo, Santo</title></titles>
    <authors><author>Reginald Heber</author><author type="music">John B. Dykes</author></authors>
    <copyright>Public Domain</copyright>
    <ccliNo>1156</ccliNo>
    <verseOrder>v1 c v2 c</verseOrder>
  </properties>
  <lyrics>
    <verse name="v1"><lines><chord name="D"/>Holy, holy, <chord name="A"/>holy!<br/>Lord God Almighty!</lines><lines>Early in the morning<br/>our song shall rise to Thee</lines></verse>
    <verse name="c"><lines>God in three Persons,<br/>   blessed Trinity! <comment>repeat</comment></lines></verse>
    <verse name="v2"><lines>Holy, holy, holy!<br/>All the saints adore Thee</lines></verse>
  </lyrics>
</song>`;

describe('OpenLyrics', () => {
  it('names sections', () => {
    expect([sectionName('v1'), sectionName('c'), sectionName('b2'), sectionName('p'), sectionName('e'), sectionName('custom')]).toEqual(['Verse 1', 'Chorus', 'Bridge 2', 'Pre-Chorus', 'Ending', 'custom']);
  });
  it('reads verses, drops chords and comments, and turns the verse order into an arrangement', () => {
    const p = parseOpenLyrics(OPENLYRICS, 'x');
    expect(p.title).toBe('Holy, Holy, Holy');
    expect(p.groups.map((g) => g.name)).toEqual(['Verse 1', 'Chorus', 'Verse 2']);
    expect(p.groups[0].slides.map((s) => s.text)).toEqual(['Holy, holy, holy!\nLord God Almighty!', 'Early in the morning\nour song shall rise to Thee']);
    expect(p.groups[1].slides[0].text).toBe('God in three Persons,\nblessed Trinity!');
    expect(p.arrangements).toEqual([{ name: 'Song order', groupKeys: ['v1', 'c', 'v2', 'c'], selected: true }]);
    expect(p.ccli).toEqual({ songNumber: '1156', author: 'Reginald Heber, John B. Dykes', copyright: 'Public Domain' });
  });
});

const CHORDPRO = `{title: Come Thou Fount}
{artist: Robert Robinson}
{key: D}
{ccli: 108389}

{comment: Verse 1}
[D]Come Thou [A]Fount of every [D]blessing
Tune my [G]heart to sing Thy [D]grace
[D]   [A]   [G]

{start_of_chorus}
Here I raise my [G]Ebenezer
Hither by Thy help I'm come
{end_of_chorus}

{start_of_tab}
e|--2--3--|
{end_of_tab}

{c: Verse 2}
O to grace how great a debtor

{soc}
Here I raise my Ebenezer
Hither by Thy help I'm come
{eoc}`;

describe('ChordPro', () => {
  it('keeps the words, drops chords and tablature, and does not duplicate a repeated chorus', () => {
    const p = parseChordPro(CHORDPRO, 'x');
    expect(p.title).toBe('Come Thou Fount');
    expect(p.ccli).toEqual({ songNumber: '108389', author: 'Robert Robinson', copyright: undefined });
    expect(p.groups).toEqual([
      { name: 'Verse 1', slides: [{ text: 'Come Thou Fount of every blessing\nTune my heart to sing Thy grace' }] },
      { name: 'Chorus', slides: [{ text: "Here I raise my Ebenezer\nHither by Thy help I'm come" }] },
      { name: 'Verse 2', slides: [{ text: 'O to grace how great a debtor' }] },
    ]);
  });
});

const USR = `[File]
Type=SongSelect Import File
Version=3.0
[S A22025]
Title=Amazing Grace
Author=John Newton | Edwin Excell
Copyright=Public Domain
Admin=
Themes=Grace/tSalvation
Keys=G
Fields=Verse 1/tChorus 1/tVerse 2
Words=Amazing grace how sweet the sound/nThat saved a wretch like me/n/tMy chains are gone/nI've been set free/n(REPEAT)/n/tTwas grace that taught/nmy heart to fear/n
`;

describe('SongSelect .usr', () => {
  it('reads fields, words and song details', () => {
    const p = parseSongSelectUsr(USR, 'x');
    expect(p.title).toBe('Amazing Grace');
    expect(p.groups).toEqual([
      { name: 'Verse 1', slides: [{ text: 'Amazing grace how sweet the sound\nThat saved a wretch like me' }] },
      { name: 'Chorus 1', slides: [{ text: "My chains are gone\nI've been set free" }] },
      { name: 'Verse 2', slides: [{ text: 'Twas grace that taught\nmy heart to fear' }] },
    ]);
    expect(p.ccli).toEqual({ songNumber: '22025', author: 'John Newton, Edwin Excell', copyright: 'Public Domain' });
  });
});

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const RELNS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const shape = (type: string, paras: string[]) =>
  `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${paras.map((t) => `<a:p>${t}</a:p>`).join('')}</p:txBody></p:sp>`;
const slideXml = (shapes: string) => `<p:sld ${NS}><p:cSld><p:spTree>${shapes}</p:spTree></p:cSld></p:sld>`;

function pptx(): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    // Slide order comes from the presentation part, not from file names.
    'ppt/presentation.xml': strToU8(`<p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>`),
    'ppt/_rels/presentation.xml.rels': strToU8(`<Relationships ${RELNS}><Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="${REL}/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="${REL}/slide" Target="slides/slide2.xml"/></Relationships>`),
    'ppt/slides/slide1.xml': strToU8(slideXml(shape('body', ['<a:r><a:t>Second in order</a:t></a:r>']) + shape('sldNum', ['<a:fld><a:t>2</a:t></a:fld>']))),
    'ppt/slides/slide2.xml': strToU8(slideXml(shape('title', ['<a:r><a:t>Anchored</a:t></a:r>']) + shape('body', ['<a:r><a:t>Hope that </a:t></a:r><a:r><a:t>holds</a:t></a:r><a:br/><a:r><a:t>Hebrews 6:19</a:t></a:r>', '', '<a:r><a:t>Point two</a:t></a:r>']))),
    'ppt/slides/_rels/slide2.xml.rels': strToU8(`<Relationships ${RELNS}><Relationship Id="rId1" Type="${REL}/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`),
    'ppt/notesSlides/notesSlide1.xml': strToU8(`<p:notes ${NS}><p:cSld><p:spTree>${shape('sldImg', [])}${shape('body', ['<a:r><a:t>Tell the anchor story</a:t></a:r>'])}${shape('sldNum', ['<a:fld><a:t>1</a:t></a:fld>'])}</p:spTree></p:cSld></p:notes>`),
  });
}

describe('readImportFiles', () => {
  it('picks the right reader for each file and reports what it cannot read', () => {
    const out = readImportFiles([
      file('Amazing Grace.pro', b64(PRO7_PRESENTATION)),
      file('It Is Well.pro6', PRO6),
      file('holy.xml', OPENLYRICS),
      file('fount.pro', CHORDPRO), // ChordPro also uses .pro
      file('amazing.usr', USR),
      file('plain.txt', 'My Song\n\nVerse 1\nLine one\nLine two\n\nChorus\nSing it'),
      file('Sermon.pptx', pptx()),
      file('broken.pro', new Uint8Array([0, 1, 2, 3, 255, 254, 0, 0, 9, 9])),
      file('page.xml', '<html/>'),
      file('empty.txt', ''),
    ]);
    expect(out.presentations.map((p) => [p.source, p.format, p.data.title])).toEqual([
      ['Amazing Grace.pro', 'ProPresenter 7', 'Amazing Grace'],
      ['It Is Well.pro6', 'ProPresenter', 'It Is Well'],
      ['holy.xml', 'OpenLyrics', 'Holy, Holy, Holy'],
      ['fount.pro', 'ChordPro', 'Come Thou Fount'],
      ['amazing.usr', 'SongSelect', 'Amazing Grace'],
      ['plain.txt', 'Text', 'My Song'],
      ['Sermon.pptx', 'PowerPoint', 'Sermon'],
    ]);
    expect(out.skipped.map((s) => s.name)).toEqual(['broken.pro', 'page.xml', 'empty.txt']);
    expect(out.skipped.every((s) => s.reason.length > 5)).toBe(true);
  });

  it('reads PowerPoint text in slide order with speaker notes', () => {
    const [p] = readImportFiles([file('Sermon.pptx', pptx())]).presentations;
    expect(p.data.groups[0].slides).toEqual([
      { text: 'Anchored\nHope that holds\nHebrews 6:19\nPoint two', notes: 'Tell the anchor story' },
      { text: 'Second in order', notes: undefined },
    ]);
  });

  it('opens bundles and playlist archives: documents, playlist and media', () => {
    const bundle = zipSync({
      'Amazing Grace.pro': b64(PRO7_PRESENTATION),
      'Users/someone/Media/sky.jpg': new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
      '__MACOSX/._Amazing Grace.pro': strToU8('resource fork'),
      'data': b64(PRO7_PLAYLIST),
      'nested/It Is Well.pro6': strToU8(PRO6),
    });
    const out = readImportFiles([file('Sunday.proPlaylist', bundle)]);
    expect(out.presentations.map((p) => p.data.title).sort()).toEqual(['Amazing Grace', 'It Is Well']);
    expect(out.playlists.map((p) => p.name)).toEqual(['Sunday AM', 'Wednesday']);
    expect(out.media.map((m) => m.name)).toEqual(['sky.jpg']);
    expect(out.skipped).toEqual([]);
  });
});

describe('buildPresentation', () => {
  const theme = seedThemes()[0];
  const src = parsePro7(b64(PRO7_PRESENTATION), 'x');

  it('builds groups, slides, notes, arrangement and credits with our theme', () => {
    const p = buildPresentation(src, { theme });
    expect(p.title).toBe('Amazing Grace');
    expect(p.themeId).toBe(theme.id);
    expect(p.groups.map((g) => g.name)).toEqual(['Verse 1', 'Chorus', 'Ending']);
    expect(p.groups[0].hotkey).toBe('1');
    expect(p.groups[1].hotkey).toBe('c');
    expect(p.groups[0].slides[1].notes).toBe('Band in softly');
    expect(p.groups[2].slides[0].enabled).toBe(false);
    expect(p.groups[0].slides[0].elements[0].style).toEqual(theme.style);
    // The selected arrangement plays Verse 1, Chorus, Ending, Chorus.
    expect(p.arrangements).toHaveLength(1);
    expect(p.activeArrangementId).toBe(p.arrangements[0].id);
    expect(flatten(p).map((f) => f.group.name)).toEqual(['Verse 1', 'Verse 1', 'Chorus', 'Ending', 'Chorus']);
    expect(p.ccli.songNumber).toBe('22025');
  });

  it('can re-split long slides to a number of lines', () => {
    const long = { title: 'Long', category: 'song' as const, groups: [{ name: 'Verse 1', slides: [{ text: 'a\nb\nc\nd\ne', notes: 'n' }] }] };
    const p = buildPresentation(long, { theme: null, linesPerSlide: 2 });
    expect(p.groups[0].slides.map(primaryText)).toEqual(['a\nb', 'c\nd', 'e']);
    expect(p.groups[0].slides[0].notes).toBe('n');
    const three = buildPresentation({ ...long, groups: [{ name: 'V', slides: [{ text: 'a\nb\nc\nd' }] }] }, { theme: null, linesPerSlide: 3 });
    expect(three.groups[0].slides.map(primaryText)).toEqual(['a\nb', 'c\nd']);
  });
});

describe('planImport', () => {
  const outcome = readImportFiles([
    file('Amazing Grace.pro', b64(PRO7_PRESENTATION)),
    file('It Is Well.pro6', PRO6),
    file('data.proPlaylist', zipSync({ data: b64(PRO7_PLAYLIST) })),
  ]);
  const existing = [
    buildPresentation({ title: 'amazing  grace', category: 'song', groups: [{ name: 'Verse 1', slides: [{ text: 'old' }] }] }, { theme: null }),
    buildPresentation({ title: 'Holy Holy Holy', category: 'song', groups: [{ name: 'Verse 1', slides: [{ text: 'holy' }] }] }, { theme: null }),
  ];

  it('skips titles already in the library and still links playlists to them', () => {
    const plan = planImport(outcome, { theme: null, existing, skipExisting: true, makePlaylists: true });
    expect(plan.presentations.map((p) => p.title)).toEqual(['It Is Well']);
    expect(plan.duplicates).toEqual(['Amazing Grace']);
    expect(plan.playlists.map((p) => p.name)).toEqual(['Sunday AM', 'Wednesday']);
    const [sunday, wednesday] = plan.playlists;
    expect(sunday.items.map((i) => i.type)).toEqual(['header', 'presentation', 'presentation']);
    expect(sunday.items[1]).toMatchObject({ presentationId: existing[0].id });
    expect(sunday.items[2]).toMatchObject({ presentationId: plan.presentations[0].id });
    expect(wednesday.items[0]).toMatchObject({ presentationId: existing[1].id });
    expect(plan.unmatched).toEqual([]);
  });

  it('imports duplicates when asked, and reports playlist entries it cannot find', () => {
    const plan = planImport(outcome, { theme: null, existing: [], skipExisting: false, makePlaylists: true });
    expect(plan.presentations.map((p) => p.title)).toEqual(['Amazing Grace', 'It Is Well']);
    expect(plan.unmatched).toEqual(['Holy Holy Holy']);
    expect(plan.playlists.map((p) => p.name)).toEqual(['Sunday AM']);
    expect(planImport(outcome, { theme: null, existing: [], skipExisting: false, makePlaylists: false }).playlists).toEqual([]);
  });
});
