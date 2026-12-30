// make_qr: one new .png or .svg in the chat's folder, its registration as a write tool, and the card that shows the text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { createWorkspace, workspaceToolDefinitions, TOOL_RISK } from '../src/server/workspace.js';
import { splitDeferred } from '../src/server/deferTools.js';
import { remoteToolBlocked } from '../src/server/remoteAccess.js';
import { buildQr } from '../src/server/qrMake.js';

const root = new URL('../', import.meta.url);
const folder = async () => { const dir = await mkdtemp(join(tmpdir(), 'bunny-qr-')); return { dir, ws: createWorkspace(dir) }; };

test('a .svg and a .png are written, and the result repeats the text exactly', async () => {
  const { dir, ws } = await folder();
  const text = ' https://example.com/a?b=1&c="ü"\nsecond line ';
  const out = await ws.run('make_qr', { text, path: 'codes/a.png' });
  assert.ok(out.endsWith(text), out);
  assert.match(out, /Made codes[\\/]a\.png/);
  assert.deepEqual([...(await readFile(join(dir, 'codes', 'a.png'))).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  await ws.run('make_qr', { text: 'hi', path: 'a.svg' });
  assert.match(await readFile(join(dir, 'a.svg'), 'utf8'), /^<svg [^>]*viewBox="0 0 29 29"/);
});

test('the picture holds the pattern of exactly that text', async () => {
  const png = await buildQr({ text: 'exactly this', type: 'png' });
  const require = createRequire(import.meta.url);
  const { PNG } = require('../src/vendor/pngjs/lib/png.js');
  const picture = PNG.sync.read(png);
  const svg = String(await buildQr({ text: 'exactly this', type: 'svg' }));
  const size = Number(/viewBox="0 0 (\d+)/.exec(svg)[1]);
  assert.equal(picture.width, size * 8);
  const dark = (x, y) => picture.data[((y + 4) * 8 * picture.width + (x + 4) * 8) * 4] < 128;
  const other = String(await buildQr({ text: 'exactly thiz', type: 'svg' }));
  assert.notEqual(svg, other);
  assert.equal(dark(0, 0), true); // a finder pattern's corner
  assert.equal(dark(7, 7), false); // and its quiet line
});

test('a file that exists is never replaced, the path stays inside, and only .png and .svg are made', async () => {
  const { dir, ws } = await folder();
  await writeFile(join(dir, 'a.png'), 'mine');
  await assert.rejects(ws.run('make_qr', { text: 'x', path: 'a.png' }), /already exists/);
  assert.equal(await readFile(join(dir, 'a.png'), 'utf8'), 'mine');
  for (const path of ['../out.png', 'C:\\out.png', 'a.exe', 'a', '.git/hooks/a.png']) await assert.rejects(ws.run('make_qr', { text: 'x', path }), undefined, path);
});

test('1,500 characters at most, something to encode, and words when it does not fit', async () => {
  const { ws } = await folder();
  await assert.rejects(ws.run('make_qr', { text: 'a'.repeat(1501), path: 'a.png' }), /1,500 characters/);
  await assert.rejects(ws.run('make_qr', { text: '', path: 'a.png' }), /text/);
  await ws.run('make_qr', { text: 'a'.repeat(1500), path: 'full.png' });
  await assert.rejects(ws.run('make_qr', { text: '€'.repeat(1500), path: 'b.png' }), /too much for one QR code/);
});

test('it is registered as a write tool, is not for devices, and is loaded through find_tools', () => {
  assert.equal(TOOL_RISK.make_qr, 'edit');
  assert.equal(remoteToolBlocked('make_qr'), remoteToolBlocked('make_word'));
  const names = (risks) => workspaceToolDefinitions(risks).map((d) => d.function.name);
  assert.ok(names(['edit']).includes('make_qr'));
  assert.ok(!names(['read']).includes('make_qr')); // Plan mode offers reading tools
  const split = splitDeferred(workspaceToolDefinitions(), () => null);
  assert.ok(split.deferred.has('make_qr'));
  assert.ok(!split.core.some((d) => d.function.name === 'make_qr'));
  assert.ok(split.core.some((d) => d.function.name === 'find_tools'));
  assert.equal(splitDeferred(workspaceToolDefinitions(['read']), () => null), null);
});

test('the library files are the ones whose sha256 is noted, with their licences', async () => {
  const notices = await readFile(new URL('THIRD-PARTY-NOTICES.md', root), 'utf8');
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  for (const [dir, name] of [['qrcode', 'qrcode 1.5.4'], ['pngjs', 'pngjs 5.0.0'], ['dijkstrajs', 'dijkstrajs 1.0.3']]) {
    const sums = await readFile(new URL(`src/vendor/${dir}/SHA256SUMS`, root));
    assert.ok(notices.includes(sha(sums)) && notices.includes(name), name);
    for (const line of String(sums).trim().split('\n')) { const [sum, file] = line.split('  '); assert.equal(sha(await readFile(new URL(`src/vendor/${dir}/${file}`, root))), sum, file); }
  }
});

test('the card shows the whole text and where the file goes, and a No writes nothing', async (t) => {
  const { base } = await startApp(t, { fake: false });
  const text = `https://example.com/${'long/'.repeat(200)}end`;
  const calls = [['find_tools', { names: ['make_qr'] }], ['make_qr', { text, path: 'code.png' }]];
  const offered = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw);
      offered.push((body.tools ?? []).map((d) => d.function.name));
      const next = calls[body.messages.filter((m) => m.role === 'tool').length];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = next ? { tool_calls: [{ index: 0, id: `c${offered.length}`, function: { name: next[0], arguments: JSON.stringify(next[1]) } }] } : { content: 'done' };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-qr-app-'));
  const { body: s } = await post(base, '/api/sessions', { title: 'qr', providerId: 'openai', model: 'gpt-4o' });
  const set = (name, value) => fetch(`${base}/api/sessions/${s.id}/setting/${name}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  await set('folder', dir); await set('workMode', 'code'); await set('permissionMode', 'ask');
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'make a QR code of the link into code.png', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const cards = [];
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^event: permission/m.test(block)) { const card = JSON.parse(/^data: (.*)$/m.exec(block)[1]); cards.push(card); await post(base, `/api/sessions/${s.id}/permission/${card.id}`, { allowed: false }); }
    }
  }
  assert.ok(!offered[0].includes('make_qr'));
  assert.ok(offered[0].includes('find_tools'));
  assert.equal(cards.length, 1);
  assert.ok(cards[0].detail.includes(text), 'the whole text');
  assert.match(cards[0].detail, /code\.png/);
  await assert.rejects(readFile(join(dir, 'code.png')));
});
