// F4: a chat as PDF. The page builder (src/ui/export-pdf.js) and the window's "Save as" (electron/pdf-save.js), with stand-ins for Electron.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPdfSave, pdfName, PAGE_URL, PAGE_POLICY, MAX_HTML_BYTES } from '../electron/pdf-save.js';
import { exportPdf, pdfDocument } from '../src/ui/export-pdf.js';

const plain = (text) => `<p>${String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`;
const chat = { title: 'Trip <plan> "May"', messages: [{ role: 'user', content: 'Plan C:\\notes please' }, { role: 'assistant', content: '' }, { role: 'assistant', content: 'Day one.' }] };

test('F4: the page holds the title, the date and what was said, escaped; empty tool steps are left out', () => {
  const html = pdfDocument(chat, plain, new Date('2026-12-27T10:00:00Z'));
  assert.ok(html.includes('Trip &lt;plan&gt; &quot;May&quot;'));
  assert.ok(html.includes('Exported 27 December 2026'));
  assert.equal((html.match(/<h2>/g) ?? []).length, 2);
  assert.ok(html.indexOf('<h2>You</h2>') < html.indexOf('<h2>Assistant</h2>'));
  assert.ok(html.includes('C:\\notes')); // what the Markdown export carries, this carries
  assert.ok(html.includes("default-src 'none'"));
  assert.equal(pdfDocument({ title: 'x', messages: [{ role: 'assistant', content: '  ' }] }, plain), null);
});

test('F4: nothing to export, a chat too long, and a chat that cannot be read each say so and ask the app for nothing', async () => {
  let asked = 0;
  const desktop = { savePdf: async () => { asked += 1; return { ok: true }; } };
  const reply = (body, ok = true) => async () => ({ ok, json: async () => body });
  assert.match((await exportPdf(null, { doc: {}, desktop })).message, /Start a chat/);
  assert.match((await exportPdf('a', { doc: {}, get: reply({ title: 't', messages: [] }), desktop, draw: plain })).message, /nothing to export/);
  assert.match((await exportPdf('a', { doc: {}, get: reply({}, false), desktop, draw: plain })).message, /Could not export/);
  assert.match((await exportPdf('a', { doc: {}, get: reply({ title: 't', messages: [{ role: 'user', content: 'x'.repeat(MAX_HTML_BYTES) }] }), desktop, draw: plain })).message, /too long for a PDF/);
  assert.equal(asked, 0);
  assert.equal((await exportPdf('a', { doc: {}, get: reply(chat), desktop, draw: plain })).ok, true);
  assert.equal(asked, 1);
});

test('F4: the suggested name carries no path characters and is never a reserved name', () => {
  assert.equal(pdfName('..\\..\\Windows/evil: "x"?'), 'Windows evil x.pdf');
  assert.equal(pdfName('CON'), 'Chat.pdf');
  assert.equal(pdfName('   ...  '), 'Chat.pdf');
});

function rig({ answer = { canceled: false, filePath: 'C:\\out\\a.pdf' }, allowed = true, writeFails = false } = {}) {
  const log = { writes: [], windows: [], cancelled: [], destroyed: 0, asked: 0 };
  let filter = null;
  const ses = { protocol: { handle: (scheme, fn) => { log.scheme = scheme; log.serve = fn; }, unhandle: () => {} }, webRequest: { onBeforeRequest: (fn) => { filter = fn; } } };
  class BrowserWindow {
    constructor(options) {
      log.windows.push(options);
      const handlers = {};
      this.webContents = { setWindowOpenHandler: (fn) => { log.open = fn(); }, on: (name, fn) => { handlers[name] = fn; }, printToPDF: async () => Buffer.from('%PDF-') };
      log.handlers = handlers;
    }
    async loadURL(url) {
      log.url = url;
      for (const u of [url, 'https://example.com/a.png', 'file:///C:/x', 'data:image/png;base64,AA==']) filter({ url: u }, ({ cancel }) => { if (cancel) log.cancelled.push(u); });
    }
    destroy() { log.destroyed += 1; }
  }
  const pdf = createPdfSave({ BrowserWindow, fromPartition: () => ses, dialog: { showSaveDialog: async () => { log.asked += 1; return answer; } }, writeFile: async (path, data) => { if (writeFails) throw new Error('no'); log.writes.push([path, String(data)]); }, allowedSender: () => allowed, windowOf: () => null });
  return { pdf, log };
}

test('F4: the print window runs no JavaScript, loads only the page, opens nothing and navigates nowhere', async () => {
  const { pdf, log } = rig();
  assert.deepEqual(await pdf.save({ sender: {} }, 'A', '<p>hi</p>'), { ok: true, saved: true, name: 'a.pdf' }); // the name, never the path
  const prefs = log.windows[0].webPreferences;
  assert.deepEqual([log.windows[0].show, prefs.javascript, prefs.sandbox, prefs.contextIsolation, prefs.nodeIntegration, prefs.webSecurity], [false, false, true, true, false, true]);
  assert.equal(log.url, PAGE_URL);
  assert.deepEqual(log.cancelled, ['https://example.com/a.png', 'file:///C:/x']);
  assert.deepEqual(log.open, { action: 'deny' });
  for (const name of ['will-navigate', 'will-redirect', 'will-frame-navigate']) { let stopped = false; log.handlers[name]({ preventDefault: () => { stopped = true; } }); assert.ok(stopped, name); }
  assert.equal(log.serve().headers.get('content-security-policy'), PAGE_POLICY);
  assert.deepEqual(log.writes, [['C:\\out\\a.pdf', '%PDF-']]);
  assert.equal(log.destroyed, 1);
});

test('F4: cancel writes nothing; another sender, an over-size page and a failed write are refused or said', async () => {
  const cancel = rig({ answer: { canceled: true } });
  assert.deepEqual(await cancel.pdf.save({ sender: {} }, 'A', '<p>hi</p>'), { ok: true, cancelled: true });
  assert.deepEqual([cancel.log.writes, cancel.log.windows.length], [[], 0]);
  const other = rig({ allowed: false });
  assert.equal((await other.pdf.save({ sender: {} }, 'A', '<p>hi</p>')).ok, false);
  assert.equal(other.log.asked, 0);
  const big = rig();
  assert.match((await big.pdf.save({ sender: {} }, 'A', 'x'.repeat(MAX_HTML_BYTES + 1))).message, /too long/);
  assert.equal(big.log.asked, 0);
  const full = rig({ writeFails: true });
  assert.match((await full.pdf.save({ sender: {} }, 'A', '<p>hi</p>')).message, /could not be saved/);
});
