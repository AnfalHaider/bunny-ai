/** A save of Bunny's own that fails inside a tool gives the model one fixed sentence: no error text, no path, so no account name. Invented profile; the files are really shut. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pcWorld } from './support/pc-world.mjs';
import { hideInToolErrors, toolErrorText } from '../src/server/chat.js';
import { post } from './helpers.js';

const SENTENCE = 'This could not be saved. Check that the disk has room.';
const RAW = /EPERM|EACCES|EEXIST|ENOTDIR|EISDIR|ENOSPC|not permitted|already exists|AppData|bunny-pc|\.json/;

async function ask(t, call, shut, more = {}) {
  const w = await pcWorld(t, { files: {}, settings: {}, calls: [call], ...more });
  await shut(w.dirs.data);
  const { events } = await w.say('do it', {
    ...(more.session ? { session: more.session } : {}),
    onEvent: async (event, data, id) => {
      if (event === 'capability') await post(w.base, `/api/sessions/${id}/capability/${data.id}`, { granted: true });
      if (event === 'permission') await post(w.base, `/api/sessions/${id}/permission/${data.id}`, { allowed: true });
    },
  });
  const shown = JSON.stringify(events);
  assert.ok(events.some((e) => e.event === 'done'), shown);
  assert.ok(!events.some((e) => e.event === 'error'), shown);
  return { shown, answer: w.toolAnswers()[0] ?? '' };
}
const readOnly = (name, body) => async (data) => {
  const file = join(data, name);
  if (body !== null) await writeFile(file, body);
  await chmod(file, 0o444);
};
const plain = ({ shown, answer }) => {
  assert.match(answer, new RegExp(SENTENCE.replaceAll('.', '\\.')), answer);
  assert.doesNotMatch(answer, RAW, answer);
  assert.doesNotMatch(shown, RAW, shown);
};

test('a switch turned on in a reply that cannot be saved', async (t) => {
  plain(await ask(t, ['request_capability', { capability: 'custom_tools', reason: 'to build one' }], readOnly('settings.json', null)));
});
test('an artifact that cannot be saved', async (t) => {
  plain(await ask(t, ['create_artifact', { title: 'Plan', kind: 'markdown', content: 'the week' }], async (data) => {
    await rm(join(data, 'artifacts'), { recursive: true, force: true });
    await writeFile(join(data, 'artifacts'), 'in the way');
  }));
});
test('a scheduled task that cannot be saved', async (t) => {
  plain(await ask(t, ['schedule_task', { name: 'daily', prompt: 'look', every_minutes: 60 }], readOnly('schedules.json', '[]')));
});
test('a memory note that cannot be saved', async (t) => {
  plain(await ask(t, ['remember', { text: 'likes tea' }], readOnly('memory.json', '[]')));
});
test("an error about the person's own file in the chosen folder stays as it is: the model needs it", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'bunny-own-'));
  t.after(async () => { await chmod(join(folder, 'mine.txt'), 0o666).catch(() => {}); await rm(folder, { recursive: true, force: true }); });
  await writeFile(join(folder, 'mine.txt'), 'old');
  await chmod(join(folder, 'mine.txt'), 0o444);
  const w = await pcWorld(t, { files: {}, settings: {}, calls: [['append_file', { path: 'mine.txt', text: 'new' }]] });
  const { body: session } = await post(w.base, '/api/sessions', { title: 'own' });
  for (const [key, value] of [['folder', folder], ['workMode', 'code'], ['permissionMode', 'auto']]) await fetch(`${w.base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  await w.say('do it', { sessionId: session.id, extra: { workMode: 'code' } });
  const answer = w.toolAnswers()[0] ?? '';
  assert.match(answer, /EPERM|EACCES/, answer);
  assert.doesNotMatch(answer, new RegExp(SENTENCE.replaceAll('.', '\\.')), answer);
});

test("Bunny's own data folder is never written out in a tool's error, in any of its spellings", async (t) => {
  const w = await pcWorld(t, { files: {}, settings: {} });
  const own = w.dirs.data;
  const forms = [own, own.toUpperCase(), own.replaceAll('\\', '/'), JSON.stringify(own).slice(1, -1)];
  for (const form of forms) {
    const said = toolErrorText(`could not rename '${form}\\artifacts\\a.json' now`);
    assert.match(said, /could not rename 'Bunny's data folder/, said);
    assert.ok(!said.toLowerCase().includes(form.toLowerCase()), said);
  }
  // beside it, and below the home folder, paths stay: the model needs them
  for (const other of [`${own}-copy\\notes.txt`, join(own, '..', 'project', 'a.js'), 'C:\\Users\\someone\\project\\a.js']) assert.ok(toolErrorText(`no such file ${other}`).includes(other), other);
});

test('the short 8.3 spelling of the data folder is hidden too', () => {
  hideInToolErrors('C:\\Users\\someone long\\AppData\\Local\\BunnyAI-data');
  const said = toolErrorText("open 'C:\\Users\\SOMEON~1\\AppData\\Local\\BUNNYA~1\\x.json'");
  assert.match(said, /open 'Bunny's data folder\\x\.json'/, said);
});
