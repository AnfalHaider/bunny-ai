// Parses file contents away from the server's main thread. It is handed bytes or text and hands plain data back: it gets no paths and opens no files.
import { parentPort, workerData } from 'node:worker_threads';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const MAX_ROWS = 100_000;
const MAX_CELLS = 1_000_000;

const decode = (b) => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b);
function parse(text, delimiter) {
  const Papa = require('../vendor/papaparse/papaparse.js');
  return Papa.parse(text, { delimiter, skipEmptyLines: true, preview: MAX_ROWS + 2 }).data;
}

// The QR library asks for its two helpers by name: they are the vendored files.
const named = { pngjs: '../vendor/pngjs/lib/png.js', dijkstrajs: '../vendor/dijkstrajs/dijkstra.js' };
const resolve = Module._resolveFilename;
Module._resolveFilename = function resolveVendored(request, ...rest) {
  return Object.hasOwn(named, request) ? fileURLToPath(new URL(named[request], import.meta.url)) : resolve.call(this, request, ...rest);
};

const jobs = {
  /** A QR code of the text, as PNG (8 pixels a square, so at most 1,480 wide) or SVG. */
  qr({ text, type }) {
    const QR = require('../vendor/qrcode/lib/core/qrcode.js');
    let made;
    try { made = QR.create(text, { errorCorrectionLevel: 'M' }); } catch { made = QR.create(text, { errorCorrectionLevel: 'L' }); }
    if (type === 'svg') return { bytes: Buffer.from(require('../vendor/qrcode/lib/renderer/svg-tag.js').render(made, { margin: 4 })) };
    const picture = require('../vendor/qrcode/lib/renderer/png.js').render(made, { scale: 8, margin: 4 });
    return { bytes: require('pngjs').PNG.sync.write(picture) };
  },
  /** The header and the asked data rows (cut to the limits), with the table's size. */
  csv({ bytes, delimiter, from, count, maxColumns, maxCell }) {
    const data = parse(decode(bytes), delimiter);
    let cells = 0; let columns = 0; let counted = 0;
    for (const row of data) { cells += row.length; if (cells > MAX_CELLS) break; columns = Math.max(columns, row.length); counted += 1; }
    const more = counted < data.length || counted > MAX_ROWS + 1;
    const rows = Math.max(0, Math.min(counted - 1, MAX_ROWS));
    let cut = false;
    const trim = (row) => row.slice(0, maxColumns).map((c) => { if (c.length <= maxCell) return c; cut = true; return `${c.slice(0, maxCell)}…`; });
    return { rows, more, columns, header: data.length ? trim(data[0]) : [], shown: data.slice(from, Math.min(from + count, rows + 1)).map(trim), cut };
  },
  /** How many cells a spreadsheet program would take for a formula. A plain number with a sign is not one. */
  formulas({ text, delimiter }) {
    const plain = /^[+-]?(\d{1,3}(,\d{3})+|\d*)(\.\d+)?([eE][+-]?\d+)?%?$/;
    let n = 0;
    for (const row of parse(text, delimiter)) for (const c of row) if (/^[=+\-@]/.test(c) && !(plain.test(c.trim()) && /\d/.test(c))) n += 1;
    return { n };
  },
};

try { parentPort.postMessage({ ok: true, ...jobs[workerData.job](workerData) }); }
catch (err) { parentPort.postMessage({ ok: false, message: String(err?.message ?? err).slice(0, 120) }); }
