/**
 * Documents: pull the words (and the pictures) out of files people attach or
 * the model opens, so any model can read them.
 *
 *   PDF                         unpdf (text per page, pictures on pages)
 *   DOCX PPTX XLSX              the XML inside the zip, plus the pictures in it
 *   ODT ODP ODS EPUB            the same idea for OpenDocument and e-books
 *   RTF HTML                    plain text
 *   DOC PPT XLS (old Office)    converted to the new format by Office itself on
 *                               this computer (macros forced off); without Office,
 *                               the readable text is picked out of the file
 *
 * Pictures come back as PNG / JPEG data URLs. The caller decides whether the
 * model sees them and whether to read the text in them (ocr.js).
 */
import { inflateRawSync, deflateSync } from 'node:zlib';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { powershellPath } from './safeExec.js';

export const MAX_TEXT = 150_000;
const MAX_PICTURES = 8;
const MAX_PICTURE_BYTES = 3 * 1024 * 1024;
const READER_MAX = 10 << 20; // the most text one of the readers below is handed

const EXT_KIND = {
  '.pdf': 'pdf', '.docx': 'docx', '.docm': 'docx', '.dotx': 'docx', '.pptx': 'pptx', '.pptm': 'pptx', '.ppsx': 'pptx',
  '.xlsx': 'xlsx', '.xlsm': 'xlsx', '.odt': 'odt', '.odp': 'odp', '.ods': 'ods', '.epub': 'epub', '.rtf': 'rtf',
  '.doc': 'doc', '.dot': 'doc', '.ppt': 'ppt', '.pps': 'ppt', '.xls': 'xls', '.htm': 'html', '.html': 'html',
};
const MIME_KIND = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.presentation': 'odp',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/epub+zip': 'epub',
  'application/rtf': 'rtf', 'text/rtf': 'rtf',
  'application/msword': 'doc', 'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.ms-excel': 'xls',
};
export const DOCUMENT_LABEL = {
  pdf: 'PDF', docx: 'Word', pptx: 'PowerPoint', xlsx: 'Excel', odt: 'OpenDocument text', odp: 'OpenDocument slides',
  ods: 'OpenDocument sheet', epub: 'E-book', rtf: 'Rich text', doc: 'Word 97-2003', ppt: 'PowerPoint 97-2003',
  xls: 'Excel 97-2003', html: 'Web page',
};

/** Which reader a file needs, or null for plain text / images / unknown. HTML only by extension. */
export function documentKind(name, mime = '') {
  const byExt = EXT_KIND[extname(String(name ?? '')).toLowerCase()];
  if (byExt) return byExt;
  return MIME_KIND[String(mime).toLowerCase().split(';')[0].trim()] ?? null;
}

// ---------------------------------------------------------------- zip

// Security's limits. A file from a folder may be up to 100 MB (an attached one stays at 30 MB, attachments.js). One XML or text part may
// unpack to 50 MB; the readers are then handed its first 10 MB and the text says it was cut.
export const ZIP_LIMITS = Object.freeze({
  file: 100 << 20, entries: 5000, name: 300,
  tableTotal: 500 << 20, entry: 100 << 20, ratio: 200, ratioAbove: 1 << 20, // as the zip's own table declares them
  total: 200 << 20, text: 50 << 20, // what is really unpacked from one file, and from one XML or text part
});
const TOO_BIG = 'This file unpacks to more than Bunny will open, so it was not read.';
const DAMAGED = 'This file is damaged or is not the format its name says.';
const ZIP64 = 'This file uses the Zip64 format, which Bunny does not open.';
const refuse = (message) => { throw new Error(message); };

/**
 * The files inside a zip, read on demand. Enough of the format for Office and OpenDocument files. The whole table is checked before
 * anything is unpacked, and no part may unpack to other than the size the table gives it.
 */
export function openZip(buf) {
  if (buf.length > ZIP_LIMITS.file) refuse(TOO_BIG);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) refuse(DAMAGED);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff || (eocd >= 20 && buf.readUInt32LE(eocd - 20) === 0x07064b50)) refuse(ZIP64);
  if (count > ZIP_LIMITS.entries) refuse(TOO_BIG);
  const entries = new Map();
  let declared = 0;
  for (let n = 0; n < count; n += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) refuse(DAMAGED);
    const method = buf.readUInt16LE(p + 10);
    const packed = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (packed === 0xffffffff || size === 0xffffffff || local === 0xffffffff) refuse(ZIP64);
    if (nameLen > ZIP_LIMITS.name || p + 46 + nameLen > buf.length) refuse(DAMAGED);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (entries.has(name)) refuse(DAMAGED);
    declared += size;
    if (size > ZIP_LIMITS.entry || declared > ZIP_LIMITS.tableTotal || (size > ZIP_LIMITS.ratioAbove && size > ZIP_LIMITS.ratio * Math.max(packed, 1))) refuse(TOO_BIG);
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) refuse(DAMAGED);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + packed > buf.length) refuse(DAMAGED);
    entries.set(name, { method, size, packed, start });
    p += 46 + nameLen + extraLen + commentLen;
  }
  let left = ZIP_LIMITS.total;
  const read = (name, cap = ZIP_LIMITS.entry) => {
    const e = entries.get(name);
    if (!e || (e.method !== 0 && e.method !== 8)) return null;
    if (e.size > Math.min(cap, left)) refuse(TOO_BIG);
    const raw = buf.subarray(e.start, e.start + e.packed);
    let out;
    if (e.method === 0) out = Buffer.from(raw);
    else {
      try { out = inflateRawSync(raw, { maxOutputLength: Math.max(e.size, 1) }); } catch (err) { refuse(err?.code === 'ERR_BUFFER_TOO_LARGE' ? TOO_BIG : DAMAGED); }
    }
    if (out.length !== e.size) refuse(TOO_BIG);
    left -= out.length;
    return out;
  };
  const zip = {
    names: [...entries.keys()],
    size: (name) => entries.get(name)?.size ?? 0,
    read,
    cut: false, // set when a text part was longer than the readers are given
    text: (name) => {
      const out = read(name, ZIP_LIMITS.text)?.toString('utf8') ?? null;
      if (out === null || out.length <= READER_MAX) return out;
      zip.cut = true;
      return out.slice(0, READER_MAX);
    },
  };
  return zip;
}

// ---------------------------------------------------------------- xml helpers

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
// A pattern that runs from an opening mark to a closing one is only tried up to the last closing mark: an unclosed one would be
// searched to the end of the text once for every opening, and a large file would stall the reader.
const upTo = (s, close) => { const i = s.lastIndexOf(close); return i < 0 ? '' : s.slice(0, i + close.length); };
const within = (s, close, re, to) => { const head = upTo(s, close); return head.replace(re, to) + s.slice(head.length); };
const noTags = (s) => within(String(s), '>', /<[^>]+>/g, '');
const stripTags = (s) => decodeEntities(noTags(s));
const tidy = (s) => String(s).replace(/(?<![ \t ])[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const byNumber = (re) => (a, b) => Number(re.exec(a)?.[1] ?? 0) - Number(re.exec(b)?.[1] ?? 0);

function wordXml(xml) {
  // A table: one line per row, cells joined with |, before paragraphs are split.
  const withTables = within(String(xml ?? ''), '</w:tbl>', /<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => {
    const rows = [...upTo(tbl, '</w:tr>').matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((tr) => [...upTo(tr[0], '</w:tc>').matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)]
      .map((tc) => stripTags(tc[1].replace(/<\/w:p>/g, ' ')).replace(/\s+/g, ' ').trim()).join(' | '));
    const text = rows.map((r) => `| ${r} |`).join('\n').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return `<w:p><w:t>${text}</w:t></w:p>`;
  });
  const paras = withTables.split(/<\/w:p>/);
  return paras.map((p) => {
    const heading = /<w:pStyle w:val="(?:Heading|heading)\s?(\d)"/.exec(p) ?? /<w:pStyle w:val="Title"/.exec(p);
    const list = /<w:numPr>/.test(p);
    const marked = within(p.replace(/<w:tab\/>/g, '\t'), '>', /<w:br[^>]*\/>/g, '\n');
    const text = stripTags(within(marked, '</w:instrText>', /<w:instrText[\s\S]*?<\/w:instrText>/g, ''));
    if (!text.trim()) return '';
    if (heading) return `${'#'.repeat(Math.min(Number(heading[1] ?? 1), 6))} ${text.trim()}`;
    return list ? `- ${text.trim()}` : text;
  }).join('\n');
}

function slideXml(xml) {
  return String(xml ?? '').split(/<\/a:p>/).map((p) => stripTags(p.replace(/<a:br\/>/g, '\n'))).filter((l) => l.trim()).join('\n');
}

function colNumber(ref) {
  let n = 0;
  for (const ch of String(ref).replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function sheetXml(xml, shared) {
  const rows = [];
  for (const row of upTo(String(xml ?? ''), '</row>').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= 3000) { rows.push('… (more rows)'); break; }
    const cells = [];
    for (const c of upTo(row[1], '</c>').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const inner = c[2] ?? '';
      const col = colNumber(/\br="([A-Z]+)\d+"/.exec(attrs)?.[1] ?? '');
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      let value = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '';
      if (type === 's') value = shared[Number(value)] ?? '';
      else if (type === 'inlineStr') value = stripTags(inner);
      else value = decodeEntities(value);
      if (col) while (cells.length < col - 1) cells.push('');
      cells.push(String(value).replace(/\s+/g, ' ').trim());
    }
    if (cells.some(Boolean)) rows.push(cells.join('\t'));
  }
  return rows.join('\n');
}

function openDocumentXml(xml) {
  let s = String(xml ?? '');
  // A cell's paragraphs stay on the cell's line.
  s = within(s, '</table:table-cell>', /<table:table-cell\b[^>]*>([\s\S]*?)<\/table:table-cell>/g, (_m, inner) => `${inner.replace(/<\/text:(p|h)>/g, ' ').trim()}</table:table-cell>`);
  s = within(s, '</office:annotation>', /<office:annotation[\s\S]*?<\/office:annotation>/g, '')
    .replace(/<text:tab\/>/g, '\t').replace(/<text:line-break\/>/g, '\n')
    .replace(/<text:s(?: text:c="(\d{1,4})")?\/>/g, (_m, n) => ' '.repeat(Number(n ?? 1)))
    .replace(/<\/text:(p|h)>/g, '\n').replace(/<\/table:table-cell>/g, '\t').replace(/<\/table:table-row>/g, '\n');
  return stripTags(within(s, '>', /<draw:page\b[^>]*draw:name="([^"]*)"[^>]*>/g, '\n--- $1 ---\n'));
}

/** Script, style and the like, with what is in them; one that is never closed takes the rest of the page with it. */
function dropElements(html) {
  const open = /<(script|style|noscript|template)(?=[\s/>])/gi;
  let out = '';
  let at = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const close = new RegExp(`</${m[1]}(?=[\\s>])[^<>]*>`, 'gi');
    close.lastIndex = m.index;
    if (!close.exec(html)) return out + html.slice(at, m.index);
    out += html.slice(at, m.index);
    at = close.lastIndex;
    open.lastIndex = at;
  }
  return out + html.slice(at);
}

export function htmlToText(html) {
  const s = dropElements(String(html ?? '').slice(0, READER_MAX));
  const head = upTo(s, '>');
  const marked = head
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<h([1-6])[^>]*>/gi, (_m, n) => `\n${'#'.repeat(Number(n))} `)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h[1-6]|li|tr|table|section|article|blockquote|pre)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, '');
  return tidy(decodeEntities(marked + s.slice(head.length)));
}

export function rtfToText(rtf) {
  // Line breaks in the source mean nothing in RTF.
  let s = String(rtf ?? '').slice(0, READER_MAX).replace(/\r?\n/g, '');
  // Drop groups that are not body text, however deeply nested: {\* ...} groups,
  // fonts, colours, styles, pictures, metadata.
  const group = /\{\\(?:\*|fonttbl|colortbl|stylesheet|info|pict|listtable|listoverridetable|themedata|datastore|latentstyles)/g;
  let body = '';
  let at = 0;
  for (let m = group.exec(s); m; m = group.exec(s)) {
    let depth = 0; let j = m.index;
    for (; j < s.length; j += 1) { if (s[j] === '{') depth += 1; else if (s[j] === '}') { depth -= 1; if (!depth) break; } }
    body += s.slice(at, m.index);
    at = j + 1;
    group.lastIndex = at;
  }
  s = body + s.slice(at);
  return tidy(s
    .replace(/\\(par|line|row)\b ?/g, '\n').replace(/\\(tab|cell)\b ?/g, '\t')
    .replace(/\\'([0-9a-f]{2})/gi, (_m, h) => Buffer.from([parseInt(h, 16)]).toString('latin1'))
    .replace(/\\u(-?\d+)\??/g, (_m, n) => String.fromCharCode(Number(n) < 0 ? Number(n) + 65536 : Number(n)))
    .replace(/\\[a-z]+-?\d* ?/gi, '').replace(/\\([{}\\])/g, '$1').replace(/[{}]/g, ''));
}

/** Last resort for an old binary file: the runs of readable text inside it. */
export function readableRuns(buf) {
  const out = [];
  const ascii = buf.toString('latin1').match(/[\x20-\x7e\t\r\n -ÿ]{6,}/g) ?? [];
  const utf16 = buf.toString('utf16le').match(/[\x20-\x7e -ɏЀ-ӿ؀-ۿ\t\r\n]{6,}/g) ?? [];
  for (const run of [...utf16, ...ascii]) {
    const t = run.replace(/\s+/g, ' ').trim();
    if (t.length >= 6 && /[a-z]{3}/i.test(t) && !/^[\W\d_]+$/.test(t)) out.push(t);
  }
  return [...new Set(out)].join('\n');
}

// ---------------------------------------------------------------- pictures

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(buf) { let c = -1; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }

/** Raw pixels (1, 3 or 4 channels) to PNG, shrunk to fit `max` pixels a side. */
export function encodePng({ data, width, height, channels }, max = 1600) {
  const scale = Math.min(1, max / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const ch = channels === 1 || channels === 3 || channels === 4 ? channels : 4;
  const row = w * ch;
  const raw = Buffer.alloc((row + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x += 1) {
      const sx = Math.min(width - 1, Math.floor(x / scale));
      for (let k = 0; k < ch; k += 1) raw[y * (row + 1) + 1 + x * ch + k] = data[(sy * width + sx) * ch + k];
    }
  }
  const chunk = (type, body) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
    const tb = Buffer.concat([Buffer.from(type, 'ascii'), body]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
    return Buffer.concat([len, tb, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = { 1: 0, 3: 2, 4: 6 }[ch];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const PICTURE_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
function zipPictures(zip, prefixes) {
  const out = [];
  for (const name of zip.names) {
    if (out.length >= MAX_PICTURES) break;
    const mime = PICTURE_MIME[extname(name).toLowerCase()];
    if (!mime || !prefixes.some((p) => name.startsWith(p))) continue;
    if (zip.size(name) < 3000 || zip.size(name) > MAX_PICTURE_BYTES) continue; // icons and bullets are not worth it
    const body = zip.read(name);
    if (!body) continue;
    out.push({ name: name.split('/').pop(), mime, data: `data:${mime};base64,${body.toString('base64')}` });
  }
  return out;
}

// ---------------------------------------------------------------- readers

async function readPdf(buf) {
  const { getDocumentProxy, extractText, extractImages } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [String(text)];
  const pictures = [];
  const scanned = [];
  for (let i = 0; i < Math.min(totalPages, 40) && pictures.length < MAX_PICTURES; i += 1) {
    const pageText = String(pages[i] ?? '').trim();
    let images = [];
    try { images = await extractImages(pdf, i + 1); } catch { images = []; }
    for (const img of images) {
      if (pictures.length >= MAX_PICTURES) break;
      if (img.width < 120 || img.height < 120) continue;
      const png = encodePng(img);
      pictures.push({ name: `page ${i + 1}`, mime: 'image/png', data: `data:image/png;base64,${png.toString('base64')}`, page: i + 1 });
    }
    if (pageText.length < 30 && images.length) scanned.push(i + 1);
  }
  const body = pages.map((t, i) => `--- Page ${i + 1} ---\n${tidy(t)}`).join('\n\n');
  const note = scanned.length ? `Page(s) ${scanned.slice(0, 10).join(', ')} look scanned: their words are in pictures.` : '';
  return { text: body, pages: totalPages, pictures, note };
}

function readDocx(zip) {
  const parts = [wordXml(zip.text('word/document.xml'))];
  for (const n of zip.names.filter((x) => /^word\/(footnotes|endnotes)\.xml$/.test(x))) {
    const t = wordXml(zip.text(n)).trim();
    if (t) parts.push(`--- ${n.includes('foot') ? 'Footnotes' : 'Endnotes'} ---\n${t}`);
  }
  return { text: parts.join('\n\n'), pictures: zipPictures(zip, ['word/media/']) };
}

function readPptx(zip) {
  const slides = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort(byNumber(/slide(\d+)\.xml/));
  const text = slides.map((n, i) => {
    const notes = zip.text(n.replace('slides/slide', 'notesSlides/notesSlide'));
    const notesText = notes ? slideXml(notes).replace(/^\d+$/m, '').trim() : '';
    return `--- Slide ${i + 1} ---\n${slideXml(zip.text(n))}${notesText ? `\nNotes: ${notesText}` : ''}`;
  }).join('\n\n');
  return { text, pages: slides.length, pictures: zipPictures(zip, ['ppt/media/']) };
}

function readXlsx(zip) {
  const sharedXml = zip.text('xl/sharedStrings.xml') ?? '';
  const shared = [...upTo(sharedXml, '</si>').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => stripTags(within(m[1], '</rPh>', /<rPh[\s\S]*?<\/rPh>/g, '')));
  const names = [...upTo(zip.text('xl/workbook.xml') ?? '', '>').matchAll(/<sheet\b[^>]*name="([^"]*)"/g)].map((m) => decodeEntities(m[1]));
  const sheets = zip.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort(byNumber(/sheet(\d+)\.xml/));
  const text = sheets.map((n, i) => `--- Sheet: ${names[i] ?? i + 1} ---\n${sheetXml(zip.text(n), shared)}`).join('\n\n');
  return { text, pages: sheets.length, pictures: zipPictures(zip, ['xl/media/']) };
}

function readOpenDocument(zip) {
  return { text: openDocumentXml(zip.text('content.xml')), pictures: zipPictures(zip, ['Pictures/', 'media/']) };
}

function readEpub(zip) {
  const opfName = /full-path="([^"]+)"/.exec(zip.text('META-INF/container.xml') ?? '')?.[1];
  const opf = opfName ? zip.text(opfName) ?? '' : '';
  const base = opfName?.includes('/') ? opfName.slice(0, opfName.lastIndexOf('/') + 1) : '';
  const tags = upTo(opf, '>');
  const items = new Map([...tags.matchAll(/<item\b[^>]*>/g)].map(([tag]) => [/\sid="([^"]+)"/.exec(tag)?.[1], /\shref="([^"]+)"/.exec(tag)?.[1]]).filter(([id, href]) => id && href).map(([id, href]) => [id, base + decodeURIComponent(href)]));
  let order = [...tags.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)].map((m) => items.get(m[1])).filter(Boolean);
  if (!order.length) order = zip.names.filter((n) => /\.x?html?$/.test(n)).sort();
  return { text: order.map((n) => htmlToText(zip.text(n) ?? '')).filter(Boolean).join('\n\n'), pictures: zipPictures(zip, [base]) };
}

function powershell(script, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(powershellPath() ?? 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: timeoutMs, windowsHide: true, maxBuffer: 1 << 20 },
      (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message).trim().slice(0, 300))) : resolve(String(stdout))));
  });
}

/** Old Office file to the new format, by Office on this computer. Macros are forced off. */
async function convertWithOffice(buf, kind) {
  if (process.platform !== 'win32') return null;
  const app = { doc: 'Word', ppt: 'PowerPoint', xls: 'Excel' }[kind];
  const dir = join(tmpdir(), `bunny-doc-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  const input = join(dir, `in.${kind}`);
  const output = join(dir, `out.${kind}x`);
  const q = (p) => `'${p.replace(/'/g, "''")}'`;
  await writeFile(input, buf);
  const scripts = {
    Word: `$a = New-Object -ComObject Word.Application; $a.Visible = $false; $a.DisplayAlerts = 0; $a.AutomationSecurity = 3; try { $d = $a.Documents.Open(${q(input)}, $false, $true, $false); $d.SaveAs2(${q(output)}, 16); $d.Close($false) } finally { $a.Quit() }`,
    PowerPoint: `$a = New-Object -ComObject PowerPoint.Application; $a.AutomationSecurity = 3; try { $d = $a.Presentations.Open(${q(input)}, -1, 0, 0); $d.SaveAs(${q(output)}, 24); $d.Close() } finally { $a.Quit() }`,
    Excel: `$a = New-Object -ComObject Excel.Application; $a.Visible = $false; $a.DisplayAlerts = $false; $a.AutomationSecurity = 3; try { $d = $a.Workbooks.Open(${q(input)}, 0, $true); $d.SaveAs(${q(output)}, 51); $d.Close($false) } finally { $a.Quit() }`,
  };
  try {
    await powershell(scripts[app], 120_000);
    return await readFile(output);
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Read a document.
 * @returns {Promise<{ kind: string, label: string, text: string, pages?: number, pictures: Array<{name, mime, data, page?}>, note?: string, truncated?: boolean }>}
 */
export async function readDocument(buf, { name = '', mime = '' } = {}) {
  if (buf.length > ZIP_LIMITS.file) refuse(TOO_BIG); // every kind: a PDF or an old Office file as much as a zip
  let kind = documentKind(name, mime);
  if (!kind) throw new Error(`${name || 'This file'} is not a document Bunny can read.`);
  let result;
  let note = '';
  let cut = false;
  if (kind === 'doc' || kind === 'ppt' || kind === 'xls') {
    // Some ".doc" files are really RTF, HTML or the new format with an old name.
    const head = buf.subarray(0, 8).toString('latin1');
    if (head.startsWith('{\\rtf')) kind = 'rtf';
    else if (head.startsWith('PK')) kind = { doc: 'docx', ppt: 'pptx', xls: 'xlsx' }[kind];
    else if (/^\s*</.test(head)) kind = 'html';
    else {
      const converted = await convertWithOffice(buf, kind);
      if (converted) {
        result = await readDocument(converted, { name: `file.${kind}x` });
        result.kind = kind;
      } else {
        result = { text: readableRuns(buf), pictures: [] };
        note = 'Microsoft Office is not available to open this old-format file, so only its readable text was picked out; formatting and tables are lost. Saving it as the newer format (.docx, .pptx, .xlsx) gives a better read.';
      }
    }
  }
  if (!result) {
    if (kind === 'pdf') result = await readPdf(buf);
    else if (kind === 'rtf') result = { text: rtfToText(buf.toString('latin1')), pictures: [] };
    else if (kind === 'html') result = { text: htmlToText(buf.toString('utf8')), pictures: [] };
    else {
      const zip = openZip(buf);
      result = { docx: readDocx, pptx: readPptx, xlsx: readXlsx, odt: readOpenDocument, odp: readOpenDocument, ods: readOpenDocument, epub: readEpub }[kind](zip);
      cut = zip.cut;
    }
  }
  let text = tidy(result.text ?? '');
  const truncated = text.length > MAX_TEXT || cut || ((kind === 'html' || kind === 'rtf') && buf.length > READER_MAX);
  if (truncated) text = `${text.slice(0, MAX_TEXT)}\n… (the rest of the document was cut to fit)`;
  return {
    kind: result.kind ?? kind,
    label: DOCUMENT_LABEL[result.kind ?? kind] ?? 'Document',
    text,
    pages: result.pages,
    pictures: result.pictures ?? [],
    note: [result.note, note].filter(Boolean).join(' ') || undefined,
    truncated,
  };
}

// ---------------------------------------------------------------- pictures (v0.1.20 piece A: read_file on a picture file)

export const FILE_PICTURE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
export const PICTURE_MAX_SIDE = 1568;      // the long side a picture is shown at
export const PICTURE_MAX_BYTES = 20_000_000; // a picture file bigger than this is not opened
export const PICTURE_SEND_BYTES = 3_000_000; // an unscaled picture bigger than this is not sent when it cannot be scaled

/** The picture type a file name says ('png', 'jpg', 'jpeg', 'gif', 'webp'), or null. */
export function pictureType(name) {
  const ext = extname(String(name ?? '')).slice(1).toLowerCase();
  return Object.hasOwn(FILE_PICTURE_MIME, ext) ? ext : null;
}

/** { type, width, height } read from the file's own header (PNG, JPEG, GIF, WebP), or null when it is not a picture of those kinds. */
export function pictureInfo(bytes) {
  const b = Buffer.from(bytes);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR') return { type: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 10 && /^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return { type: 'gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return { type: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { type: 'webp', width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
    if (kind === 'VP8X') return { type: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    return null;
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) return { type: 'jpg', height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

const SCALE_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile($args[0])
$k = [Math]::Min(1.0, [double]$args[2] / [Math]::Max($src.Width, $src.Height))
$w = [int][Math]::Max(1, [Math]::Round($src.Width * $k)); $h = [int][Math]::Max(1, [Math]::Round($src.Height * $k))
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
if ($args[3]) { $g.Clear([System.Drawing.Color]::White) }
$g.DrawImage($src, 0, 0, $w, $h)
if ($args[3]) {
  $jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $p = New-Object System.Drawing.Imaging.EncoderParameters 1
  $p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$args[3])
  $bmp.Save($args[1], $jpeg, $p)
} else { $bmp.Save($args[1], [System.Drawing.Imaging.ImageFormat]::Png) }
$g.Dispose(); $bmp.Dispose(); $src.Dispose()
`;

/** Raw pixels (BGRA, colours already weighted by their alpha, as Electron gives them) laid on white: a JPEG has no transparency, and clear would come out black. */
export function onWhite(pixels) {
  for (let i = 0; i < pixels.length; i += 4) {
    const clear = 255 - pixels[i + 3];
    if (!clear) continue;
    pixels[i] += clear; pixels[i + 1] += clear; pixels[i + 2] += clear; pixels[i + 3] = 255;
  }
  return pixels;
}

/**
 * A copy of the picture whose long side is at most `maxSide`: { data: Buffer (PNG, or JPEG when a `quality` from 0 to 1 is given), width, height }, or null when this computer cannot do it (the caller then decides).
 * Inside Bunny's window it uses Electron's own image code; on Windows otherwise the .NET drawing code. No picture leaves the computer here.
 */
export async function scalePicture(bytes, { maxSide = PICTURE_MAX_SIDE, quality = 0 } = {}) {
  const buf = Buffer.from(bytes);
  if (process.versions?.electron) {
    try {
      const { nativeImage } = await import('electron');
      const img = nativeImage.createFromBuffer(buf);
      if (!img.isEmpty()) {
        const { width, height } = img.getSize();
        const k = Math.min(1, maxSide / Math.max(width, height));
        const out = img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'good' });
        const size = out.getSize();
        const data = quality ? nativeImage.createFromBitmap(onWhite(out.toBitmap()), size).toJPEG(Math.round(quality * 100)) : out.toPNG();
        return { data, width: size.width, height: size.height };
      }
    } catch { /* fall through to the other way */ }
  }
  if (process.platform !== 'win32') return null;
  const dir = join(tmpdir(), `bunny-scale-${randomUUID()}`);
  try {
    await mkdir(dir, { recursive: true });
    const input = join(dir, 'in'); const output = join(dir, 'out.png'); const script = join(dir, 'scale.ps1');
    await writeFile(input, buf); await writeFile(script, `﻿${SCALE_SCRIPT}`, 'utf8');
    await new Promise((resolve, reject) => {
      execFile(powershellPath() ?? 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, input, output, String(maxSide), ...(quality ? [String(Math.round(quality * 100))] : [])],
        { timeout: 60_000, windowsHide: true, maxBuffer: 1 << 20 }, (err) => (err ? reject(err) : resolve()));
    });
    const data = await readFile(output);
    const info = pictureInfo(data);
    return info ? { data, width: info.width, height: info.height } : null;
  } catch { return null; } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

/**
 * A picture file for a model that can look at pictures:
 * { ok: true, text: 'Picture: name, WxH', dataUrl, width, height, scaled } or { ok: false, reason }. `scale` is replaceable for tests.
 */
export async function readPicture(bytes, name, { scale = scalePicture } = {}) {
  const buf = Buffer.from(bytes);
  const info = pictureInfo(buf);
  if (!info || !info.width || !info.height) return { ok: false, reason: `${name} is not a picture Bunny can read (a PNG, JPEG, GIF or WebP that is not damaged).` };
  const label = `Picture: ${name}, ${info.width}x${info.height}`;
  if (Math.max(info.width, info.height) <= PICTURE_MAX_SIDE) {
    return { ok: true, text: label, dataUrl: `data:${FILE_PICTURE_MIME[info.type === 'jpg' ? 'jpeg' : info.type]};base64,${buf.toString('base64')}`, width: info.width, height: info.height, scaled: false };
  }
  const small = await scale(buf, { maxSide: PICTURE_MAX_SIDE }).catch(() => null);
  if (small?.data) {
    return { ok: true, text: `${label} (shown scaled down to ${small.width}x${small.height})`, dataUrl: `data:image/png;base64,${Buffer.from(small.data).toString('base64')}`, width: small.width, height: small.height, scaled: true };
  }
  if (buf.length <= PICTURE_SEND_BYTES) {
    return { ok: true, text: label, dataUrl: `data:${FILE_PICTURE_MIME[info.type === 'jpg' ? 'jpeg' : info.type]};base64,${buf.toString('base64')}`, width: info.width, height: info.height, scaled: false };
  }
  return { ok: false, reason: `${name} is ${info.width}x${info.height} and could not be scaled down on this computer, so it is too large to show the model.` };
}
