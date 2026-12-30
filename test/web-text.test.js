// read_url gives the article of a page, found by Readability in a hidden page that loads nothing; otherwise the cleaning it always had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import { readUrl } from '../src/server/pluginImport.js';
import { createPageText, PAGE_URL } from '../electron/page-text.js';

const HTML = '<html><head><title>t</title></head><body><nav>Home Products Pricing</nav><article><p>Real words.</p></article></body></html>';
const page = (body, type = 'text/html') => async () => new Response(body, { headers: { 'content-type': type } });
const read = (f) => readFile(new URL(`../${f}`, import.meta.url));

test('the article is what the model reads, title first', async () => {
  let given = null;
  const out = await readUrl('https://example.invalid/a', { fetchImpl: page(HTML), pageText: async (html) => { given = html; return { title: 'The Title', byline: 'By A. Writer', text: `Real words. ${'more words '.repeat(60)}` }; } });
  assert.equal(given, HTML);
  assert.match(out, /^The Title\nBy A\. Writer\n\nReal words\./);
  assert.doesNotMatch(out, /Pricing/);
});

test('with no article, a short one, a fault or no hidden page, the cleaning is as before', async () => {
  const short = async () => ({ title: 'x', byline: '', text: 'too short' });
  for (const pageText of [null, async () => null, short, async () => { throw new Error('no'); }]) {
    const out = await readUrl('https://example.invalid/a', { fetchImpl: page(HTML), pageText });
    assert.match(out, /Home Products Pricing[\s\S]*Real words/);
  }
  let asked = false;
  assert.match(await readUrl('https://example.invalid/a.txt', { fetchImpl: page('plain words only', 'text/plain'), pageText: async () => { asked = true; return null; } }), /plain words only/);
  assert.equal(asked, false, 'text that is not a web page is not parsed');
});

function stubs(answer) {
  const made = { handlers: {}, windows: [], cancels: [] };
  const fromPartition = (name) => ({ name, protocol: { handle: (s, fn) => { made.handlers[s] = fn; }, unhandle: (s) => { delete made.handlers[s]; } }, webRequest: { onBeforeRequest: (fn) => { made.filter = fn; } } });
  class BrowserWindow {
    constructor(options) {
      this.options = options; this.destroyed = false; made.windows.push(this);
      this.webContents = { setWindowOpenHandler: () => {}, on: () => {}, executeJavaScriptInIsolatedWorld: async (world, [{ code }]) => { made.world = world; made.code = code; return answer(); } };
    }
    async loadURL(url) { made.loaded = url; }
    destroy() { this.destroyed = true; }
  }
  return { made, BrowserWindow, fromPartition };
}

test('the page is parsed in a hidden sandboxed window that may request nothing', async () => {
  const s = stubs(async () => ({ title: 'T'.repeat(900), byline: null, textContent: 'ignored', text: 'words', content: '<p onclick=x>' }));
  const source = 'function Readability() {}';
  const pageText = createPageText({ BrowserWindow: s.BrowserWindow, fromPartition: s.fromPartition, readSource: async () => source });
  const out = await pageText('<p>"</script>\u2028</p>');
  assert.deepEqual(Object.keys(out).sort(), ['byline', 'text', 'title']);
  assert.equal(out.title.length, 300);
  assert.equal(out.byline, '');
  const [win] = s.made.windows;
  assert.equal(win.options.show, false);
  assert.equal(win.options.webPreferences.sandbox, true);
  assert.equal(win.options.webPreferences.nodeIntegration, false);
  assert.equal(win.destroyed, true);
  assert.equal(s.made.loaded, PAGE_URL);
  assert.ok(s.made.world > 0);
  new Script(s.made.code); // what is run is a whole script
  assert.match(s.made.code, /DOMParser\(\)\.parseFromString\(/);
  assert.match(s.made.code, /cloneNode\(true\)/);
  let cancelled = null;
  s.made.filter({ url: 'https://example.invalid/pixel' }, (r) => { cancelled = r.cancel; });
  assert.equal(cancelled, true);
  s.made.filter({ url: PAGE_URL }, (r) => { cancelled = r.cancel; });
  assert.equal(cancelled, false);
});

test('a slow or failing parse ends the window and gives nothing', async () => {
  for (const answer of [() => new Promise(() => {}), async () => { throw new Error('bad page'); }]) {
    const s = stubs(answer);
    const pageText = createPageText({ BrowserWindow: s.BrowserWindow, fromPartition: s.fromPartition, readSource: async () => 'x', waitMs: 30 });
    assert.equal(await pageText('<p></p>'), null);
    assert.equal(s.made.windows[0].destroyed, true);
  }
});

test('the vendored file is the one written down, and the app is given the hidden page', async () => {
  const source = JSON.parse((await read('src/vendor/readability/SOURCE.json')).toString('utf8'));
  assert.equal(source.version, '0.6.0');
  for (const [file, { sha256 }] of Object.entries(source.files)) assert.equal(createHash('sha256').update(await read(`src/vendor/readability/${file}`)).digest('hex'), sha256, file);
  assert.match((await read('electron/main.js')).toString('utf8'), /createApp\(\{[^\n]*pageText/);
  assert.match((await read('src/server/appTools.js')).toString('utf8'), /readUrl\(url, \{ pageText, fetchImpl: readFetch \}\)/);
});

// the app's own options: the page reader and the install stand-ins each arrive under their own name
test('createApp hands its page reader to read_url, and takes installSource beside it', async (t) => {
  const { createServer } = await import('node:http');
  const { startApp, post } = await import('./helpers.js');
  const sent = [];
  const model = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const messages = JSON.parse(raw).messages; const done = messages.filter((m) => m.role === 'tool');
      sent.push(...done.map((m) => String(m.content)));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = done.length ? { content: 'done' } : { tool_calls: [{ index: 0, id: 'c0', function: { name: 'read_url', arguments: JSON.stringify({ url: 'https://pages.example.com/a' }) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { model.closeAllConnections?.(); model.close(r); }));
  const article = 'the article only '.repeat(60);
  const { base } = await startApp(t, { fake: false, pageText: async () => ({ title: 'A page', byline: '', text: article }), installSource: { readFetch: async (u) => ({ ok: true, url: u, text: async () => '<html><body><nav>menu words</nav></body></html>' }) } });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${model.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'page' });
  const res = await post(base, `/api/sessions/${session.id}/messages`, { content: 'read it', providerId: 'openai', model: 'gpt-4o', workMode: 'chat' }).catch(() => null);
  void res;
  assert.match(sent.join(' '), /the article only/);
  assert.doesNotMatch(sent.join(' '), /menu words/);
});
