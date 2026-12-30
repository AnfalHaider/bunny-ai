// Opening a document: what a zip may unpack to is bounded, and the text readers stay quick on large or unclosed input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { htmlToText, openZip, readDocument, rtfToText } from '../src/server/documents.js';

const BIG = /unpacks to more than Bunny will open, so it was not read/;
const DAMAGED = /damaged or is not the format its name says/;
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

/** A zip from [name, content, { declared, packed, local }]. */
function zipOf(entries) {
  const locals = []; const central = []; let at = 0;
  for (const [name, content, o = {}] of entries) {
    const data = Buffer.from(content);
    const packed = o.packed ?? deflateRawSync(data);
    const n = Buffer.from(name);
    const sizes = Buffer.concat([u32(packed.length), u32(o.declared ?? data.length)]);
    const local = Buffer.concat([u32(0x04034b50), u16(20), u16(0), u16(8), u32(0), u32(0), sizes, u16(n.length), u16(0), n, packed]);
    central.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0), u16(8), u32(0), u32(0), sizes, u16(n.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(o.local ?? at), n]));
    locals.push(local); at += local.length;
  }
  const dir = Buffer.concat(central);
  return Buffer.concat([...locals, dir, u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(dir.length), u32(at), u16(0)]);
}
const word = (body) => `<w:document><w:body>${body}</w:body></w:document>`;
const docx = (buf) => readDocument(buf, { name: 'a.docx' });

test('a part declared larger than one part may be is refused before anything is unpacked', async () => {
  await assert.rejects(docx(zipOf([['word/document.xml', 'x', { declared: 1_000_000_000 }]])), BIG);
});

test('a part that unpacks to more than the table says is refused', async () => {
  await assert.rejects(docx(zipOf([['word/document.xml', Buffer.alloc(64 << 20), { declared: 10 }]])), BIG);
});

test('a picture that unpacks far past its declared size is not unpacked', async () => {
  const buf = zipOf([['word/document.xml', word('<w:p><w:t>hi</w:t></w:p>')], ['word/media/a.png', Buffer.alloc(64 << 20), { declared: 5000 }]]);
  await assert.rejects(docx(buf), BIG);
});

test('too many entries, a name twice, the Zip64 marker, a cut file and a bad offset are refused', () => {
  assert.throws(() => openZip(zipOf(Array.from({ length: 6000 }, (_, i) => [`f${i}`, '']))), BIG);
  assert.throws(() => openZip(zipOf([['a', '1'], ['a', '2']])), DAMAGED);
  assert.throws(() => openZip(zipOf([['a', 'x', { declared: 0xffffffff }]])), /Zip64/);
  const whole = zipOf([['a', randomBytes(2000)]]);
  assert.throws(() => openZip(whole.subarray(0, 500)), DAMAGED);
  assert.throws(() => openZip(zipOf([['a', 'x', { local: 9_999_999 }]])), DAMAGED);
  assert.throws(() => openZip(zipOf([['x'.repeat(301), '1']])), DAMAGED);
});

test('a part packed far tighter than documents are is refused', () => {
  assert.throws(() => openZip(zipOf([['word/document.xml', Buffer.alloc(2 << 20)]])), BIG);
});

test('the total unpacked from one file has a budget', () => {
  const block = randomBytes(16 * 1024);
  const content = Buffer.concat(Array(640).fill(block)); // 10 MB
  const packed = deflateRawSync(content);
  const zip = openZip(zipOf(Array.from({ length: 30 }, (_, i) => [`p${i}`, content, { packed }])));
  let read = 0;
  assert.throws(() => { for (const n of zip.names) { zip.read(n); read += 1; } }, BIG);
  assert.equal(read, 20);
});

test('ordinary documents read as before', async () => {
  const text = async (name, entries) => (await readDocument(zipOf(entries), { name })).text;
  assert.equal(await text('a.docx', [['word/document.xml', word('<w:p><w:t>One</w:t></w:p><w:tbl><w:tr><w:tc><w:p><w:t>a</w:t></w:p></w:tc><w:tc><w:p><w:t>b</w:t></w:p></w:tc></w:tr></w:tbl>')]]), 'One\n| a | b |');
  assert.equal(await text('a.xlsx', [['xl/sharedStrings.xml', '<sst><si><t>Name</t></si></sst>'], ['xl/workbook.xml', '<workbook><sheets><sheet name="S" sheetId="1"/></sheets></workbook>'], ['xl/worksheets/sheet1.xml', '<worksheet><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>7</v></c><c r="D1"/></row></worksheet>']]), '--- Sheet: S ---\nName\t\t7');
  assert.equal(await text('a.pptx', [['ppt/slides/slide1.xml', '<p:sld><a:p><a:t>Title</a:t></a:p></p:sld>']]), '--- Slide 1 ---\nTitle');
  assert.equal(await text('a.odt', [['content.xml', '<office:text><text:p>One</text:p><text:p>Two<text:tab/>x</text:p></office:text>']]), 'One\nTwo\tx');
  assert.equal(await text('a.epub', [['META-INF/container.xml', '<rootfile full-path="c.opf"/>'], ['c.opf', '<item id="a" href="a.html"/><itemref idref="a"/>'], ['a.html', '<style>x{}</style><p>Chapter</p>']]), 'Chapter');
});

test('a tag whose name only starts like script or template is ordinary text', () => {
  assert.equal(htmlToText('<p>before</p><template-card>x</template-card><p>after</p>'), 'before\nxafter');
  assert.equal(htmlToText('a<scripture>b</scripture><script >no()</script >c'), 'abc');
});

test('a table that says 1 KB for more than that is refused, and a PDF or old Office file has the same size cap', async () => {
  await assert.rejects(docx(zipOf([['word/document.xml', word(`<w:p><w:t>${'long '.repeat(2000)}</w:t></w:p>`), { declared: 1024 }]])), BIG);
  for (const name of ['a.pdf', 'a.doc', 'a.rtf']) await assert.rejects(readDocument(Buffer.alloc((100 << 20) + 1), { name }), BIG, name);
});

test('large or unclosed input does not stall the text readers', async () => {
  const quick = (fn) => { const t = Date.now(); fn(); return Date.now() - t; };
  assert.ok(quick(() => htmlToText('<script '.repeat(650_000))) < 1000, 'unclosed script');
  assert.ok(quick(() => htmlToText('<li '.repeat(650_000))) < 2000, 'unclosed tags');
  assert.ok(quick(() => htmlToText(`${' '.repeat(5_000_000)}x`)) < 2000, 'a long run of spaces');
  assert.ok(quick(() => rtfToText('{\\*a}'.repeat(1_000_000))) < 2000, 'many groups');
  assert.equal(rtfToText('{\\rtf1{\\fonttbl{\\f0 Arial;}}Hello\\par World}'), 'Hello\nWorld');
  const t = Date.now();
  await docx(zipOf([['word/document.xml', word('<w:tbl><w:tr><w:tc><w:p>'.repeat(3000) + randomBytes(300_000).toString('base64'))]]));
  assert.ok(Date.now() - t < 2000, 'unclosed table');
});

const manyRows = (bytes) => `<worksheet>${`<row r="1"><c r="A1"><v>7</v></c></row>${' '.repeat(1000)}`.repeat(Math.ceil(bytes / 1040))}</worksheet>`;

test('a part of 30 MB is read, cut, and the text says so; one over 50 MB is refused', async () => {
  const stored = (name, content) => zipOf([[name, content, { packed: deflateRawSync(Buffer.from(content), { level: 1 }) }]]);
  const out = await readDocument(stored('xl/worksheets/sheet1.xml', manyRows(30 << 20) + randomBytes(64).toString('hex')), { name: 'a.xlsx' });
  assert.match(out.text, /^--- Sheet: 1 ---\n7/);
  assert.equal(out.truncated, true);
  assert.match(out.text, /cut to fit\)$/);
  assert.throws(() => openZip(zipOf([['a.xml', 'x', { declared: (50 << 20) + 1 }]])).text('a.xml'), BIG);
});
