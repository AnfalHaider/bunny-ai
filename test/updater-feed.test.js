// Where the update check looks: the public feed, or a local one named on the start line. And how far a download may be sent on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUpdater, startFeed, RELEASES_FEED } from '../electron/updater.js';

const start = (argv, env = {}) => { const lines = []; return { feed: startFeed(argv, env, (line) => lines.push(line)), lines }; };
const arg = (url) => ['Bunny AI.exe', `--bunny-update-feed=${url}`];

test('with nothing on the start line there is no local feed', () => {
  assert.deepEqual(start(['Bunny AI.exe', '--hidden']), { feed: null, lines: [] });
});

test('a local http address on the start line is used', () => {
  for (const url of ['http://127.0.0.1:8123/releases/latest', 'http://localhost:9/releases/latest']) assert.deepEqual(start(arg(url)), { feed: url, lines: [] });
});

test('any other address is left out, with one line in the log', () => {
  for (const url of ['http://example.com/latest', 'http://127.0.0.1.example.com/latest', 'http://localhost.example.com/latest', 'https://127.0.0.1/latest', 'file:///c:/feed.json',
    'http://user@127.0.0.1/latest', 'http://user:word@localhost/latest', 'http://[::1]/latest', 'not an address', '']) {
    const out = start(arg(url));
    assert.equal(out.feed, null, url);
    assert.equal(out.lines.length, 1, url);
    assert.equal(out.lines[0], 'update feed argument refused, public feed used');
  }
});

test('the BUNNY_UPDATE_FEED variable is ignored, with one line in the log', async () => {
  const out = start(['Bunny AI.exe'], { BUNNY_UPDATE_FEED: 'http://127.0.0.1:1/latest' });
  assert.equal(out.feed, null);
  assert.equal(out.lines.length, 1);
  assert.equal(out.lines[0], 'update feed variable ignored');
  const asked = [];
  const was = process.env.BUNNY_UPDATE_FEED;
  process.env.BUNNY_UPDATE_FEED = 'http://127.0.0.1:1/latest';
  try { await createUpdater({ currentVersion: '0.1.0', fetchImpl: async (url) => { asked.push(url); return new Response('', { status: 404 }); } }).check(); }
  finally { if (was === undefined) delete process.env.BUNNY_UPDATE_FEED; else process.env.BUNNY_UPDATE_FEED = was; }
  assert.deepEqual(asked, [RELEASES_FEED]);
});

test('the feed is read from this start only: a second launch changes nothing', async () => {
  const main = await readFile(new URL('../electron/main.js', import.meta.url), 'utf8');
  assert.equal(main.match(/startFeed\(/g).length, 1);
  assert.match(main, /startFeed\(process\.argv, process\.env, /);
  assert.match(main, /app\.on\('second-instance', showWindow\);/);
  assert.match(main, /function showWindow\(\)/);
  assert.doesNotMatch(main, /BUNNY_UPDATE_FEED\b/);
});

const INSTALLER = Buffer.from('pretend installer bytes');
const DIGEST = createHash('sha512').update(INSTALLER).digest('base64');
const release = (base) => JSON.stringify({ tag_name: 'v0.2.0', body: 'x', assets: [
  { name: 'Bunny-AI-Setup-0.2.0.exe', size: INSTALLER.length, browser_download_url: `${base}/setup.exe` }, { name: 'latest.yml', size: 100, browser_download_url: `${base}/latest.yml` }] });
const moved = (to) => new Response(null, { status: 302, headers: { location: to } });

/** A release on `base` whose installer address sends on to `to`, which then has the file. */
async function check(t, { feed, base, to }) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-feed-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push(url);
    assert.equal(init.redirect, 'manual');
    if (url === feed) return new Response(release(base), { status: 200 });
    if (url === `${base}/latest.yml`) return new Response(`version: 0.2.0\nsha512: ${DIGEST}\n`, { status: 200 });
    if (url === `${base}/setup.exe`) return moved(to);
    return new Response(INSTALLER, { status: 200 });
  };
  const status = await createUpdater({ currentVersion: '0.1.0', feed, fetchImpl, downloadDir: dir }).check();
  return { status, asked };
}

test('public feed: a download sent on to another https host is followed, as GitHub does', async (t) => {
  const { status, asked } = await check(t, { feed: 'https://api.example/releases/latest', base: 'https://dl.example', to: 'https://files.example/setup' });
  assert.equal(status.state, 'ready', status.message);
  assert.ok(asked.includes('https://files.example/setup'));
});

test('public feed: a download does not step down to http, by address or by being sent on', async (t) => {
  const on = await check(t, { feed: 'https://api.example/releases/latest', base: 'https://dl.example', to: 'http://files.example/setup' });
  assert.equal(on.status.state, 'error');
  assert.match(on.status.message, /https/);
  assert.ok(!on.asked.includes('http://files.example/setup'));
  const named = await check(t, { feed: 'https://api.example/releases/latest', base: 'http://dl.example', to: 'https://files.example/setup' });
  assert.equal(named.status.state, 'error');
  assert.equal(named.asked.length, 1, 'nothing but the feed was asked');
});

test('local feed: downloads stay on the address of the feed', async (t) => {
  const feed = 'http://127.0.0.1:8000/releases/latest';
  const same = await check(t, { feed, base: 'http://127.0.0.1:8000', to: '/file' });
  assert.equal(same.status.state, 'ready', same.status.message);
  for (const [base, to] of [['http://127.0.0.1:8000', 'http://127.0.0.1:8001/file'], ['http://127.0.0.1:8000', 'https://files.example/file'], ['https://dl.example', '/file']]) {
    const out = await check(t, { feed, base, to });
    assert.equal(out.status.state, 'error', `${base} ${to}`);
    assert.ok(!out.asked.includes(to), to);
  }
});

test('with the real fetch a local download that is sent on within its address arrives', async (t) => {
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === '/releases/latest') return res.end(release(base));
    if (req.url === '/latest.yml') return res.end(`version: 0.2.0\nsha512: ${DIGEST}\n`);
    if (req.url === '/setup.exe') { res.writeHead(302, { location: '/file' }); return res.end(); }
    return res.end(INSTALLER);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const dir = await mkdtemp(join(tmpdir(), 'bunny-feed-'));
  t.after(async () => { server.closeAllConnections?.(); server.close(); await rm(dir, { recursive: true, force: true }); });
  const status = await createUpdater({ currentVersion: '0.1.0', feed: `http://127.0.0.1:${server.address().port}/releases/latest`, downloadDir: dir }).check();
  assert.equal(status.state, 'ready', status.message);
});
