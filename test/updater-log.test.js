// One plain line in logs/updates.log for each update check, and for a start setting that was left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUpdater, updateLog, startFeed } from '../electron/updater.js';

const LOCAL = 'http://127.0.0.1:8123/releases/latest';
const release = (version) => new Response(JSON.stringify({ tag_name: `v${version}`, assets: [{ name: 'Bunny-AI-Setup.exe', size: 1, browser_download_url: 'https://dl.example/setup.exe' }] }), { status: 200 });

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-uplog-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function checked(t, feed, answer) {
  const dir = await folder(t);
  const file = join(dir, 'logs', 'updates.log');
  await createUpdater({ currentVersion: '0.1.0', feed, fetchImpl: answer, downloadDir: join(dir, 'u'), log: updateLog(file) }).check();
  const lines = (await readFile(file, 'utf8')).trimEnd().split('\n');
  assert.equal(lines.length, 1, lines.join(' | '));
  const [, time, rest] = /^(\S+) (.*)$/.exec(lines[0]);
  assert.equal(new Date(time).toISOString(), time);
  return rest;
}

test('each check writes the feed asked and the result', async (t) => {
  assert.equal(await checked(t, 'https://api.example/releases/latest', async () => release('0.1.0')), 'update check: feed=public result=current');
  assert.equal(await checked(t, 'https://api.example/releases/latest', async () => new Response('', { status: 404 })), 'update check: feed=public result=current');
  assert.equal(await checked(t, 'https://api.example/releases/latest', async () => release('0.2.0')), 'update check: feed=public result=newer 0.2.0');
  assert.equal(await checked(t, 'https://api.example/releases/latest', async () => { throw new Error('getaddrinfo C:\\Users\\someone'); }), 'update check: feed=public result=unreachable');
  assert.equal(await checked(t, 'https://api.example/releases/latest', async () => new Response('', { status: 500 })), 'update check: feed=public result=unreachable');
  assert.equal(await checked(t, LOCAL, async () => release('0.1.0')), 'update check: feed=local result=current');
});

test('a refused start argument is written without the address', async (t) => {
  const file = join(await folder(t), 'updates.log');
  const record = updateLog(file);
  const writes = [];
  startFeed(['app', '--bunny-update-feed=http://user:word@example.com/private'], {}, (line) => writes.push(record(line)));
  await Promise.all(writes);
  const text = await readFile(file, 'utf8');
  assert.match(text, /^\S+ update feed argument refused, public feed used\n$/);
});

test('an ignored variable has its own line, and a version is written only as a version', async (t) => {
  const dir = await folder(t);
  const file = join(dir, 'updates.log');
  const record = updateLog(file);
  const writes = [];
  startFeed(['app'], { BUNNY_UPDATE_FEED: 'http://example.com/private' }, (line) => writes.push(record(line)));
  await Promise.all(writes);
  assert.match(await readFile(file, 'utf8'), /^\S+ update feed variable ignored\n$/);
  assert.equal(await checked(t, LOCAL, async () => release('0.2.0 C:\\Users\\someone')), 'update check: feed=local result=newer 0.2.0');
});

test('the file keeps the last 200 lines, and lines written together all arrive', async (t) => {
  const file = join(await folder(t), 'updates.log');
  await writeFile(file, Array.from({ length: 250 }, (_, i) => `old ${i}`).join('\n') + '\n');
  const record = updateLog(file);
  await Promise.all([record('first new'), record('second new')]);
  const lines = (await readFile(file, 'utf8')).trimEnd().split('\n');
  assert.equal(lines.length, 200);
  assert.equal(lines[0], 'old 52');
  assert.match(lines.at(-2), / first new$/);
  assert.match(lines.at(-1), / second new$/);
});

test('a file that cannot be written does not stop the check', async (t) => {
  const dir = await folder(t);
  await writeFile(join(dir, 'taken'), 'a file where the folder would be');
  const updater = createUpdater({ currentVersion: '0.1.0', feed: LOCAL, fetchImpl: async () => release('0.1.0'), log: updateLog(join(dir, 'taken', 'updates.log')) });
  assert.equal((await updater.check()).state, 'none');
});
