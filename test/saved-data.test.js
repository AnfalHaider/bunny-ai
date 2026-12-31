/**
 * The person's saved files: a damaged one is kept and said, a failed write changes nothing.
 * Every file here is in a temp folder of its own.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chmod, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import * as realFs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createMemoryStore } from '../src/server/memory.js';
import { createProjectStore } from '../src/server/projects.js';
import { createSkillStore } from '../src/server/skills.js';
import { createScheduleStore } from '../src/server/scheduler.js';
import { startApp, connectProvider, json, post } from './helpers.js';

const HALF = '[{"id":"one","text":"keep me"';

const STORES = [
  { name: 'memory', file: 'memory.json', make: createMemoryStore, add: (s) => s.add({ text: 'a new one' }) },
  { name: 'projects', file: 'projects.json', make: createProjectStore, add: (s) => s.create({ name: 'a new one' }) },
  { name: 'skills', file: 'skills.json', make: createSkillStore, add: (s) => s.add({ name: 'new', instructions: 'do it' }) },
  { name: 'schedules', file: 'schedules.json', make: createScheduleStore, add: (s) => s.add({ name: 'new', prompt: 'look' }) },
];

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-saved-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

const setAside = async (dir, file) => (await readdir(dir)).filter((n) => n.startsWith(`${file}.unreadable-`)).sort();
const failing = (code) => async () => { throw Object.assign(new Error(code), { code }); };

for (const { name, file, make, add } of STORES) {
  test(`${name}: a half-written file is kept under another name before anything new is saved`, async (t) => {
    const dir = await folder(t);
    await writeFile(join(dir, file), HALF);
    await add(make({ file: join(dir, file) }));
    const kept = await setAside(dir, file);
    assert.equal(kept.length, 1);
    assert.equal(await readFile(join(dir, kept[0]), 'utf8'), HALF);
  });

  test(`${name}: valid JSON of the wrong shape is kept, not written over`, async (t) => {
    for (const wrong of ['{"not":"a list"}', '["not an entry"]', '']) {
      const dir = await folder(t);
      await writeFile(join(dir, file), wrong);
      await add(make({ file: join(dir, file) }));
      const kept = await setAside(dir, file);
      assert.equal(kept.length, 1, JSON.stringify(wrong));
      assert.equal(await readFile(join(dir, kept[0]), 'utf8'), wrong);
    }
  });

  test(`${name}: a write on a full disk leaves the old file and lists nothing new`, async (t) => {
    const dir = await folder(t);
    await add(make({ file: join(dir, file) }));
    const before = await readFile(join(dir, file), 'utf8');
    const full = { ...realFs, open: failing('ENOSPC'), writeFile: failing('ENOSPC') };
    const store = make({ file: join(dir, file), fs: full });
    await assert.rejects(add(store), { code: 'ENOSPC' });
    assert.equal(await readFile(join(dir, file), 'utf8'), before);
    assert.equal((await store.list()).length, 1);
    assert.deepEqual((await readdir(dir)).filter((n) => n.endsWith('.tmp')), []);
  });

  test(`${name}: a file that stays held is not read as empty and not written`, async (t) => {
    const dir = await folder(t);
    await add(make({ file: join(dir, file) }));
    const before = await readFile(join(dir, file), 'utf8');
    let held = true;
    const fs = { ...realFs, readFile: (...a) => (held ? failing('EBUSY')() : realFs.readFile(...a)) };
    const store = make({ file: join(dir, file), fs });
    await assert.rejects(add(store), { code: 'EBUSY' });
    assert.equal(await readFile(join(dir, file), 'utf8'), before);
    assert.deepEqual(await setAside(dir, file), []);
    held = false; // the next call reads again
    assert.equal((await store.list()).length, 1);
  });
}

test('a rename refused twice is tried again', async (t) => {
  const dir = await folder(t);
  const file = join(dir, 'memory.json');
  let refusals = 2;
  const fs = { ...realFs, rename: (...a) => (refusals-- > 0 ? failing('EPERM')() : rename(...a)) };
  await createMemoryStore({ file, fs }).add({ text: 'kept' });
  assert.equal(JSON.parse(await readFile(file, 'utf8'))[0].text, 'kept');
});

test('two writes at once end with the newer', async (t) => {
  const dir = await folder(t);
  const file = join(dir, 'memory.json');
  const store = createMemoryStore({ file });
  await Promise.all([store.add({ text: 'first' }), store.add({ text: 'second' })]);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).length, 2);
});

test('only the five newest set-aside files are kept', async (t) => {
  const dir = await folder(t);
  const file = join(dir, 'memory.json');
  for (let day = 1; day <= 6; day += 1) await writeFile(`${file}.unreadable-2026-01-0${day}-000000`, `old ${day}`);
  await writeFile(file, HALF);
  await createMemoryStore({ file }).list();
  const kept = await setAside(dir, 'memory.json');
  assert.equal(kept.length, 5);
  assert.ok(!kept.includes('memory.json.unreadable-2026-01-01-000000'));
  assert.ok(!kept.includes('memory.json.unreadable-2026-01-02-000000'));
});

test('a set-aside file is listed until it is closed, also across a restart', async (t) => {
  const dir = await folder(t);
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ autoJudgeEnabled: false }));
  await writeFile(join(dir, 'memory.json'), HALF);
  const first = await startApp(t, { dataDir: dir });
  const told = await json(first.base, '/api/store-notices');
  assert.equal(told.status, 200);
  assert.equal(told.body.length, 1);
  assert.equal(told.body[0].what, 'memory');
  assert.equal(told.body[0].setAside, (await setAside(dir, 'memory.json'))[0]);
  const again = await startApp(t, { dataDir: dir });
  assert.equal((await json(again.base, '/api/store-notices')).body.length, 1);
  assert.equal((await post(again.base, '/api/store-notices/seen')).status, 200);
  assert.deepEqual((await json(again.base, '/api/store-notices')).body, []);
  const third = await startApp(t, { dataDir: dir });
  assert.deepEqual((await json(third.base, '/api/store-notices')).body, []);
});

test('a reply whose chat cannot be saved says so once and still answers', async (t) => {
  const { base, dataDir } = await startApp(t);
  const model = await connectProvider(base);
  const chat = (await post(base, '/api/sessions', { providerId: 'anthropic', model })).body;
  const file = join(dataDir, 'sessions', `${chat.id}.json`);
  t.after(() => chmod(file, 0o666).catch(() => {}));
  const res = await fetch(`${base}/api/sessions/${chat.id}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: 'give me a long answer' }), // streamed slowly, so the file can be shut while it runs
  });
  let text = '';
  let shut = false;
  for await (const part of res.body) {
    text += Buffer.from(part).toString('utf8');
    if (!shut && text.includes('event: delta')) { shut = true; await chmod(file, 0o444); } // Windows refuses to replace a read-only file
  }
  assert.equal(text.split('Bunny could not save part of this chat. Check that the disk has room.').length - 1, 1, text);
  assert.match(text, /event: done/);
  assert.doesNotMatch(text, /event: error/);
});

// The chat file can be shut at any moment: before the message is saved, or while the model is still silent.
async function quietModel(t) {
  let release;
  let heard;
  const gate = new Promise((r) => { release = r; });
  const asked = new Promise((r) => { heard = r; });
  const turns = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"bunny-code"}]}'); return; }
      const mine = raw.includes('plan my week');
      if (mine) { turns.push(raw); heard(); await gate; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'The whole answer.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { release(); server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${server.address().port}/v1`, asked, release, turns };
}

async function quietChat(t) {
  const model = await quietModel(t);
  const { base, dataDir } = await startApp(t, { fake: false, discover: null });
  const made = await post(base, '/api/providers/custom', { name: 'Scripted', baseUrl: model.url });
  const chat = (await post(base, '/api/sessions', { title: 'a' })).body;
  const file = join(dataDir, 'sessions', `${chat.id}.json`);
  t.after(() => chmod(file, 0o666).catch(() => {}));
  const send = () => fetch(`${base}/api/sessions/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'plan my week', providerId: made.body.id, model: 'bunny-code', auto: true }) });
  return { model, file, send };
}

test('a chat that cannot be saved before the first words still gets its answer, and the model is asked once', async (t) => {
  const { model, file, send } = await quietChat(t);
  const answer = send(); // nothing comes back until the model speaks
  await model.asked;
  await chmod(file, 0o444);
  model.release();
  const text = await (await answer).text();
  assert.match(text, /The whole answer\./);
  assert.match(text, /event: done/);
  assert.doesNotMatch(text, /event: error|EPERM/);
  assert.equal(text.split('could not save part of this chat').length - 1, 1, text);
  assert.equal(model.turns.length, 1);
});

test('a message that cannot be saved is refused in plain words before any model is asked', async (t) => {
  const { model, file, send } = await quietChat(t);
  model.release();
  await chmod(file, 0o444);
  const res = await send();
  const body = await res.json();
  assert.equal(body.code, 'chat.notSaved', JSON.stringify(body));
  assert.equal(body.message, 'Bunny could not save part of this chat. Check that the disk has room.');
  assert.ok(res.status >= 400);
  assert.equal(model.turns.length, 0);
});
