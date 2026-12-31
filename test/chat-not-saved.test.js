/**
 * A chat that cannot be saved, at each place a reply saves. A failed save is never a failed model: one send, one model asked, no error on screen, one line that says so.
 * The chat file is really made read-only. Best pick is on and there are three models, so a reply that ends in an error would be sent again.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createSessionStore } from '../src/server/sessions.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post, json } from './helpers.js';
import { pcWorld } from './support/pc-world.mjs';

const LINE = 'Bunny could not save part of this chat. Check that the disk has room.';
const sse = (delta, finish = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`;

/** A stand-in with three models. `turn(n, res)` writes the n-th answer to a real message (probes and titles get a plain word). */
async function standIn(t, turn) {
  const asked = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"bunny-code"},{"id":"bunny-large"},{"id":"bunny-small"}]}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!raw.includes('plan my week')) { res.end(`${sse({ content: 'ok' }, 'stop')}data: [DONE]\n\n`); return; }
      asked.push(JSON.parse(raw));
      await turn(asked.length, res);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1` };
}
const say = (res, text) => res.end(`${sse({ content: text }, 'stop')}data: [DONE]\n\n`);

async function chat(t, turn) {
  const model = await standIn(t, turn);
  const { base, dataDir } = await startApp(t, { fake: false, discover: null });
  const made = await post(base, '/api/providers/custom', { name: 'Scripted', baseUrl: model.url });
  const session = (await post(base, '/api/sessions', { title: 'a' })).body;
  const file = join(dataDir, 'sessions', `${session.id}.json`);
  t.after(() => chmod(file, 0o666).catch(() => {}));
  const set = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  const send = async (content, more = {}) => {
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, providerId: made.body.id, model: 'bunny-code', auto: true, ...more }) });
    return { status: res.status, text: await res.text() };
  };
  const read = async () => (await json(base, `/api/sessions/${session.id}`)).body;
  return { model, base, id: session.id, file, set, send, read, shut: () => chmod(file, 0o444), open: () => chmod(file, 0o666) };
}

/** What must be true of a reply whose chat could not be saved. */
function soundly({ status, text }, answer) {
  assert.equal(status, 200, text);
  assert.match(text, /event: done/, text);
  assert.doesNotMatch(text, /event: error|EPERM|EACCES|sessions[\\/]|AppData/, text);
  assert.equal(text.split(LINE).length - 1, 1, text);
  assert.match(text, answer, text);
}
const words = (s) => s.messages.filter((m) => m.kind === 'text').map((m) => m.content);

test("the person's message cannot be stored: the reply goes on, the model reads the message, and the chat still shows it", async (t) => {
  const c = await chat(t, (n, res) => say(res, `answer ${n}`));
  assert.match((await c.send('plan my week')).text, /event: done/);
  await c.shut();
  soundly(await c.send('and plan my week again'), /answer 2/);
  assert.equal(c.model.asked.length, 2);
  assert.match(JSON.stringify(c.model.asked[1].messages), /and plan my week again/);
  assert.deepEqual(words(await c.read()), ['plan my week', 'answer 1', 'and plan my week again', 'answer 2']);
});

test('the save fails before the first words', async (t) => {
  let c;
  c = await chat(t, async (n, res) => { await c.shut(); say(res, 'the whole answer'); });
  soundly(await c.send('plan my week'), /the whole answer/);
  assert.equal(c.model.asked.length, 1);
  assert.deepEqual(words(await c.read()), ['plan my week', 'the whole answer']);
});

test('the save fails while a step runs: the step is done once and the reply ends', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'bunny-steps-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, 'notes.txt'), 'hello');
  let c;
  c = await chat(t, async (n, res) => {
    if (n > 1) return say(res, 'your week is planned');
    await c.shut();
    res.end(`${sse({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_file', arguments: '{"path":"notes.txt"}' } }] }, 'tool_calls')}data: [DONE]\n\n`);
    return undefined;
  });
  await c.set('folder', folder);
  const reply = await c.send('plan my week', { workMode: 'code' });
  soundly(reply, /your week is planned/);
  assert.equal(c.model.asked.length, 2); // the step, then the answer: nothing was sent again
  assert.ok((await c.read()).messages.some((m) => m.kind === 'tool_call'), 'the step is in the chat');
});

test('the save fails at the end, after the answer has arrived', async (t) => {
  let c;
  c = await chat(t, async (n, res) => {
    res.write(sse({ content: 'the first half ' }));
    await new Promise((r) => setTimeout(r, 200));
    await c.shut();
    say(res, 'and the second');
  });
  soundly(await c.send('plan my week'), /and the second/);
  assert.equal(c.model.asked.length, 1);
  assert.deepEqual(words(await c.read()), ['plan my week', 'the first half and the second']);
});

test('once the disk takes it again, the next save keeps everything, and until then no other change is called saved', async (t) => {
  let c;
  c = await chat(t, async (n, res) => { if (n === 1) await c.shut(); say(res, `answer ${n}`); });
  soundly(await c.send('plan my week'), /answer 1/);
  const renamed = await fetch(`${c.base}/api/sessions/${c.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'b' }) });
  assert.ok(!renamed.ok, 'a rename that could not be saved is not said to be saved');
  await c.open();
  const later = (await c.send('plan my week once more')).text;
  assert.match(later, /event: done/);
  assert.ok(!later.includes(LINE), 'once there is room again the line is not said');
  const onDisk = JSON.parse(await readFile(c.file, 'utf8'));
  assert.deepEqual(words(onDisk), ['plan my week', 'answer 1', 'plan my week once more', 'answer 2']);
});

// Steps: an action that ran must never run again because its record could not be saved.
const call = (res, name, args, id) => res.end(`${sse({ tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] }, 'tool_calls')}data: [DONE]\n\n`);
const windows = process.platform === 'win32';

/** A Code chat on Auto in an invented folder. The model writes one line, then runs a command that writes one line, then answers. `at` shuts the chat before that turn. */
async function stepping(t, at, { hold = false } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'bunny-once-'));
  await writeFile(join(folder, 'wrote.txt'), '');
  let letGo;
  const held = new Promise((r) => { letGo = r; });
  let waiting;
  const reached = new Promise((r) => { waiting = r; });
  t.after(async () => { letGo(); await rm(folder, { recursive: true, force: true }).catch(() => {}); });
  let c;
  c = await chat(t, async (n, res) => {
    if (n === at) await c.shut();
    if (n === 1) return call(res, 'append_file', { path: 'wrote.txt', text: 'once' }, 'w1');
    if (n === 2) return call(res, 'run_command', { command: 'Add-Content -Path ran.txt -Value once' }, 'r1');
    if (hold) { waiting(); await held; }
    return say(res, 'your week is planned');
  });
  for (const [key, value] of [['folder', folder], ['workMode', 'code'], ['permissionMode', 'auto']]) await c.set(key, value);
  const times = async (name) => (await readFile(join(folder, name), 'utf8').catch(() => '')).split('once').length - 1;
  const onceEach = async () => assert.deepEqual([await times('wrote.txt'), await times('ran.txt')], [1, 1], JSON.stringify((await c.read()).messages.filter((m) => m.kind === 'tool_call').map((m) => [m.tool, m.status, m.result])));
  return { ...c, reached, onceEach };
}

for (const [at, when] of [[1, 'before the steps'], [2, 'between two steps'], [3, 'after the steps']]) {
  test(`the save fails ${when}: each action runs exactly once and one model is asked`, { skip: !windows && 'PowerShell only' }, async (t) => {
    const c = await stepping(t, at);
    soundly(await c.send('plan my week', { workMode: 'code' }), /your week is planned/);
    await c.onceEach();
    assert.equal(c.model.asked.length, 3);
    assert.deepEqual([...new Set(c.model.asked.map((a) => a.model))], ['bunny-code']);
    const saved = (await c.read()).messages;
    assert.equal(saved.filter((m) => m.kind === 'tool_call').length, 2);
    assert.equal(saved.at(-1).content, 'your week is planned');
  });
}

test('Stop still ends a reply whose chat cannot be saved, and nothing runs again', { skip: !windows && 'PowerShell only' }, async (t) => {
  const c = await stepping(t, 1, { hold: true });
  const reply = c.send('plan my week', { workMode: 'code' });
  await c.reached;
  assert.equal((await post(c.base, `/api/sessions/${c.id}/stop`, {})).body.stopped > 0, true);
  const { status, text } = await reply;
  assert.equal(status, 200, text);
  assert.doesNotMatch(text, /event: error|EPERM|EACCES|AppData/, text);
  assert.equal(text.split(LINE).length - 1, 1, text);
  await c.onceEach();
  assert.equal(c.model.asked.length, 3);
  assert.equal((await c.read()).messages.filter((m) => m.kind === 'tool_call').length, 2);
});

test("an undo record that cannot be closed does not fail the save of the reply that made it", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-undo-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createSessionStore({ dir, onCheckpointed: async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } });
  const { id } = await store.create({ title: 'a' });
  await store.append(id, { role: 'assistant', content: 'done', checkpoint: { id: '11111111-1111-4111-8111-111111111111' } });
  assert.equal((await store.get(id)).messages.at(-1).content, 'done');
});

test('Retry on a chat that cannot be saved asks once more and ends as an answer', async (t) => {
  const c = await chat(t, (n, res) => say(res, `answer ${n}`));
  await c.send('plan my week');
  await c.shut();
  soundly(await c.send('', { retry: true }), /answer 2/);
  assert.equal(c.model.asked.length, 2);
  assert.deepEqual(words(await c.read()), ['plan my week', 'answer 1', 'answer 2']);
});

// A deleted chat stays deleted, whether the save that was running for it then works or fails.
async function deletedMidSave(t, { stillFails }) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-gone-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createSessionStore({ dir });
  const { id } = await store.create({ title: 'a' });
  const file = join(dir, `${id}.json`);
  await chmod(file, 0o444);
  t.after(() => chmod(file, 0o666).catch(() => {}));
  store.keepUnsaved(() => {});
  const saving = store.append(id, { role: 'user', content: 'late' }); // the save tries again for half a second
  await new Promise((r) => setTimeout(r, 60));
  await store.remove(id);
  if (stillFails) await mkdir(file); // nothing can be renamed onto a folder
  await saving.catch(() => {});
  if (stillFails) await rm(file, { recursive: true, force: true });
  await store.flush?.();
  assert.equal(await store.get(id), null);
  assert.deepEqual(await store.list({ includeArchived: true }), []);
  assert.deepEqual((await readdir(dir)).filter((f) => f.endsWith('.json')), []);
}
test('a chat deleted while its save is running does not come back when the save then works', (t) => deletedMidSave(t, { stillFails: false }));
test('a chat deleted while its save is running does not come back when the save then fails', (t) => deletedMidSave(t, { stillFails: true }));

test('a chat deleted while its reply runs and cannot be saved does not come back', async (t) => {
  let release;
  let reached;
  const waiting = new Promise((r) => { reached = r; });
  const gate = new Promise((r) => { release = r; });
  t.after(() => release());
  let c;
  c = await chat(t, async (n, res) => { await c.shut(); reached(); await gate; say(res, 'late answer'); });
  const reply = c.send('plan my week').catch(() => ({ text: '' }));
  await waiting;
  assert.ok((await fetch(`${c.base}/api/sessions/${c.id}`, { method: 'DELETE' })).ok);
  release();
  await reply;
  assert.equal((await fetch(`${c.base}/api/sessions/${c.id}`)).status, 404);
  assert.ok(!(await json(c.base, '/api/sessions')).body.some((s) => s.id === c.id));
});

test('when Bunny closes, a held chat gets one more save', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-quit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createSessionStore({ dir });
  const { id } = await store.create({ title: 'a' });
  const file = join(dir, `${id}.json`);
  await chmod(file, 0o444);
  t.after(() => chmod(file, 0o666).catch(() => {}));
  store.keepUnsaved(() => {});
  await store.append(id, { role: 'user', content: 'kept' });
  await store.flush(); // still no room: nothing is thrown, and the chat stays held
  assert.equal((await store.get(id)).messages.length, 1);
  await chmod(file, 0o666);
  await store.flush();
  assert.equal(JSON.parse(await readFile(file, 'utf8')).messages[0].content, 'kept');
  const main = await readFile(new URL('../electron/main.js', import.meta.url), 'utf8');
  assert.match(main, /before-quit[\s\S]{0,700}bunnyApp\.sessions\?\.flush\?\.\(\)/);
});

test('a private chat leaves nothing on disk and nothing held', async (t) => {
  const model = await standIn(t, (n, res) => say(res, 'private answer'));
  const { base, dataDir } = await startApp(t, { fake: false, discover: null });
  const made = await post(base, '/api/providers/custom', { name: 'Scripted', baseUrl: model.url });
  const res = await fetch(`${base}/api/complete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ providerId: made.body.id, model: 'bunny-code', messages: [{ role: 'user', content: 'plan my week' }] }) });
  assert.match(await res.text(), /private answer/);
  assert.deepEqual(await readdir(join(dataDir, 'sessions')).catch(() => []), []);
  assert.deepEqual((await json(base, '/api/sessions')).body, []);
});

test('words already written when Stop is pressed stay in the chat, also when it cannot be saved', async (t) => {
  let reached;
  const waiting = new Promise((r) => { reached = r; });
  let c;
  c = await chat(t, async (n, res) => { res.write(sse({ content: 'the first half ' })); await new Promise((r) => setTimeout(r, 300)); await c.shut(); reached(); }); // never finishes by itself
  const reply = c.send('plan my week');
  await waiting;
  await post(c.base, `/api/sessions/${c.id}/stop`, {});
  const { text } = await reply;
  assert.doesNotMatch(text, /event: error|EPERM|EACCES|AppData/, text);
  assert.equal(text.split(LINE).length - 1, 1, text);
  const last = (await c.read()).messages.at(-1);
  assert.deepEqual([last.role, last.content.trim()], ['assistant', 'the first half']);
});

test('the first PC search notice cannot be remembered: the search still runs, and no error reaches the model or the screen', async (t) => {
  const w = await pcWorld(t, { files: { 'Documents/tax return 2025.txt': 'Income was 104,250 dollars.' }, settings: { pcSearchEnabled: true }, calls: [['search_pc', { terms: ['tax'] }]] });
  const file = join(w.dirs.data, 'settings.json');
  await chmod(file, 0o444);
  t.after(() => chmod(file, 0o666).catch(() => {}));
  const { events } = await w.say('find my tax return');
  const shown = JSON.stringify(events);
  assert.ok(events.some((e) => e.event === 'done'), shown);
  assert.ok(!events.some((e) => e.event === 'error'), shown);
  assert.doesNotMatch(shown + w.toolAnswers().join('\n'), /EPERM|EACCES|settings\.json|not permitted/);
  assert.match(w.toolAnswers().join('\n'), /tax return 2025/);
});
