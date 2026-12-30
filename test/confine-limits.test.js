import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pcWorld } from './support/pc-world.mjs';
import { parseLabel, createConfiner } from '../src/server/confine.js';
import { execFileSync } from 'node:child_process';

// A command that cannot be limited to the project folder runs only when a person answered Allow. No refuses it and is remembered for that chat; nobody there refuses it and is not remembered; Deny on the
// label card keeps its meaning (this chat's commands run normally). Real path: the app, the stand-in model running run_command in Auto, invented folders (Windows only).
const windows = process.platform === 'win32';
const json = { 'content-type': 'application/json' };
const post = async (base, path, body) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: json, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const icacls = (folder) => execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), [folder], { encoding: 'utf8', windowsHide: true });
const q = (p) => p.replace(/'/g, "''");
const LABEL = 'Confine commands to this folder?';
const LOOSE = "Couldn't confine this command";
const NO = 'This command was not run: it could not be confined to the project folder, and you said no.';
const REFUSED = "This command was not run: it cannot be limited to the project folder, and you said no in this chat. Label the folder from another chat, turn off 'Keep commands inside the project folder' in Settings, or start a new chat.";
const NOONE = 'Nobody was there to answer whether to confine this folder, so this command was not run. Open the folder in a chat once, answer the card, then run it again.';
const ENDED = 'No answer was given before the reply ended, so this command was not run. Open the folder in a chat once, answer the card, then run it again.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await sleep(50); } };

/** A world where the stand-in model runs one command per message; `names` are files written OUTSIDE the project folder, so a file's presence says the command ran normally. */
async function world(t, names, { noFollowUp = -1, confiner = null, settings = { confineCommands: 'auto', autoJudgeEnabled: false }, permissionMode = 'auto' } = {}) { // noFollowUp: the index of a command whose run ends without a second request to the model (the window went away)
  const project = mkdtempSync(join(tmpdir(), 'bunny-conflim-project-'));
  const outside = mkdtempSync(join(tmpdir(), 'bunny-conflim-outside-'));
  t.after(() => { rmSync(project, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); rmSync(outside, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); });
  const one = (n) => { const proc = n.startsWith('p:'); const name = proc ? n.slice(2) : n; return [proc ? 'start_process' : 'run_command', { command: name === 'warm' ? "'warm up'" : `Set-Content -LiteralPath '${q(join(outside, `${name}.txt`))}' -Value x -ErrorAction Stop; 'wrote ${name}'` }]; };
  const calls = names.flatMap((n, i) => [Array.isArray(n) ? n.map(one) : one(n), ...(i === noFollowUp ? [] : [null])]); // an array of names is several tool calls in one turn
  const w = await pcWorld(t, { files: {}, settings, calls, permissionMode, startOptions: confiner ? { confiner } : {} });
  assert.equal((await post(w.base, '/api/folder/check', { folder: project })).status, 200);
  const newChat = async () => (await post(w.base, '/api/sessions', { title: 'confine', workMode: 'code', folder: project, permissionMode: 'auto' })).body.id;
  const cards = [];
  /** answer: true (Allow), false (Deny / No) or 'nobody' (the window goes away at the card) */
  const say = async (id, content, answer, extra = {}) => {
    if (answer !== 'nobody') return w.say(content, { sessionId: id, extra: { workMode: 'code', ...extra }, onEvent: async (event, data) => { if (event === 'permission') { cards.push(data.title); details.push(data.detail); answers.push(data.answers); await post(w.base, `/api/sessions/${id}/permission/${data.id}`, { allowed: answer }); } } });
    const ctl = new AbortController();
    const res = await fetch(`${w.base}/api/sessions/${id}/messages`, { method: 'POST', headers: json, signal: ctl.signal, body: JSON.stringify({ content, providerId: 'openai', model: 'm1', workMode: 'code', ...extra }) });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); const m = /event: permission\ndata: (.*)\n/.exec(buf); if (m) { cards.push(JSON.parse(m[1]).title); ctl.abort(); break; } } } catch { /* aborted */ }
    // the run goes on without the window: wait until its command was refused
    await until(async () => { const s = await (await fetch(`${w.base}/api/sessions/${id}`)).json(); return s.messages.some((x) => x.kind === 'tool_call' && x.status === 'denied'); });
    return { events: [], id };
  };
  const labelled = async () => ((await (await fetch(`${w.base}/api/settings`)).json()).confineFolders ?? []).length;
  const ran = (n) => existsSync(join(outside, `${n.replace(/^p:/, '')}.txt`));
  const sawWords = (words) => w.toolAnswers().some((a) => a.includes(words));
  const tamper = () => { const exe = join(w.dirs.data, 'confine', 'bunny-confine.exe'); const bytes = readFileSync(exe); bytes[bytes.length - 3] ^= 0xff; writeFileSync(exe, bytes); };
  const details = []; const answers = []; // answers: the `answers` field of each card (undefined when it has none)
  const loggedDenied = async (id) => (await (await fetch(`${w.base}/api/sessions/${id}`)).json()).messages.filter((x) => x.kind === 'tool_call' && x.status === 'denied').map((x) => x.content);
  return { w, project, outside, newChat, say, cards, details, answers, labelled, ran, sawWords, tamper, loggedDenied };
}


const stuck = (how) => ({ preflight: async () => (how === 'preflight' ? { available: false, line: 'Bunny cannot change this folder\'s label.' } : { available: true }), label: async () => ({ ok: false, why: 'The label change failed.' }), use: async () => ({ ok: false, why: 'no helper' }), wrap: () => { throw new Error('never confined'); }, unlabel: async () => ({ ok: true }) });
const scheduled = { scheduledTask: 'nightly' };
const FOLDER_ANSWERS = "Allow: this chat's commands run normally from now on, without the limits.\nDeny: this command doesn't run, and later commands in this chat only run if they can be limited.";
const HELPER_ANSWERS = "Allow: this command runs normally.\nDeny: this command doesn't run.\nNeither answer is remembered.";

test('label card, Allow: the folder is labelled once at Low, the command is confined (a write outside is refused), the second command asks nothing', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two']); const id = await c.newChat();
  await c.say(id, 'go', true);
  assert.deepEqual(c.cards, [LABEL]); assert.equal(c.ran('one'), false, 'the write outside the folder was refused'); assert.equal(parseLabel(icacls(c.project)).level, 'Low');
  await c.say(id, 'again', true);
  assert.deepEqual(c.cards, [LABEL], 'no second card'); assert.equal(c.ran('two'), false);
});

test('label card, Deny: the card says this chat\'s commands run normally and they do, the second one too without a card; nothing is labelled; another chat is asked on its own', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two', 'three']); const id = await c.newChat();
  await c.say(id, 'go', false);
  assert.equal(c.answers[0], "Allow: label the folder and confine commands.\nDeny: this chat's commands run normally, without the folder limits.", 'the card says what each answer does, in its own field'); assert.ok(!c.details[0].includes('Allow:') && !c.details[0].includes('Deny:'), 'and no longer in the text');
  assert.equal(c.ran('one'), true); assert.equal(await c.labelled(), 0); assert.equal(parseLabel(icacls(c.project)).level, null);
  await c.say(id, 'again', false);
  assert.deepEqual(c.cards, [LABEL]); assert.equal(c.ran('two'), true);
  const other = await c.newChat(); await c.say(other, 'elsewhere', false);
  assert.deepEqual(c.cards, [LABEL, LABEL], 'the other chat was asked itself'); assert.equal(c.ran('three'), true);
});

test('label card, window closes while it waits: the command is not run, the folder is not labelled, nothing is remembered; the same chat is asked again and Allow then confines', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two'], { noFollowUp: 0 }); const id = await c.newChat();
  await c.say(id, 'go', 'nobody');
  assert.equal(c.ran('one'), false); assert.equal(await c.labelled(), 0); assert.equal(parseLabel(icacls(c.project)).level, null);
  assert.deepEqual(await c.loggedDenied(id), [ENDED], 'logged as denied, in words that do not say nobody was there: after Stop a person was');
  await c.say(id, 'again', true);
  assert.deepEqual(c.cards, [LABEL, LABEL], 'asked again: it was in no set'); assert.equal(await c.labelled(), 1); assert.equal(c.ran('two'), false, 'and this time it was confined');
});

test('a scheduled run in Auto: no card, the command is not run, the label is not set, the model is told nobody was there; a second command in the run too; a later run is refused again; a person in that chat is then asked', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two', 'three', 'four']); const id = await c.newChat();
  await c.say(id, 'nightly', true, scheduled); await c.say(id, 'nightly 2', true, scheduled);
  assert.deepEqual(c.cards, []); assert.equal(c.ran('one'), false); assert.equal(c.ran('two'), false); assert.equal(await c.labelled(), 0); assert.equal(parseLabel(icacls(c.project)).level, null);
  assert.equal(c.w.toolAnswers().filter((a) => a.includes(NOONE)).length, 2);
  const later = await c.newChat(); await c.say(later, 'nightly later', true, scheduled);
  assert.deepEqual(c.cards, []); assert.equal(c.ran('three'), false); assert.equal(await c.labelled(), 0);
  await c.say(id, 'now', true);
  assert.deepEqual(c.cards, [LABEL], 'nothing was remembered: the person is asked'); assert.equal(await c.labelled(), 1); assert.equal(c.ran('four'), false);
});

test('a scheduled run with the setting off runs as before, with no card; start_process in a scheduled run is refused like run_command', { skip: !windows }, async (t) => {
  const off = await world(t, ['one'], { settings: { confineCommands: 'off', autoJudgeEnabled: false } }); const a = await off.newChat();
  await off.say(a, 'nightly', true, scheduled);
  assert.deepEqual(off.cards, []); assert.equal(off.ran('one'), true);
  const c = await world(t, ['p:two']); const b = await c.newChat();
  await c.say(b, 'nightly', true, scheduled);
  assert.deepEqual(c.cards, []); assert.equal(c.ran('two'), false); assert.equal(await c.labelled(), 0); assert.ok(c.sawWords(NOONE));
});

/** The helper is damaged after a first command labelled the folder: the "helper not ready" card. Nothing is remembered. */
async function broken(t, names, o = {}) {
  const c = await world(t, ['warm', ...names], o); const id = await c.newChat();
  await c.say(id, 'warm', true); c.tamper(); c.cards.length = 0;
  return { c, id };
}

test('helper not ready, Allow: the command runs normally', { skip: !windows }, async (t) => {
  const { c, id } = await broken(t, ['one']);
  await c.say(id, 'go', true);
  assert.deepEqual(c.cards, [LOOSE]); assert.equal(c.ran('one'), true);
});

test('helper not ready, No twice: never run, asked each time, nothing remembered, logged in plain words', { skip: !windows }, async (t) => {
  const { c, id } = await broken(t, ['one', 'two']);
  await c.say(id, 'go', false); await c.say(id, 'again', false);
  assert.deepEqual(c.cards, [LOOSE, LOOSE]); assert.equal(c.ran('one'), false); assert.equal(c.ran('two'), false);
  assert.deepEqual(await c.loggedDenied(id), [NO, NO]); assert.equal(c.w.toolAnswers().filter((a) => a.includes(NO)).length, 2);
});

test('helper not ready: window closes at the card (not run, asked again), and a scheduled run is refused with no card', { skip: !windows }, async (t) => {
  const { c, id } = await broken(t, ['one', 'two', 'three'], { noFollowUp: 1 });
  await c.say(id, 'go', 'nobody');
  assert.deepEqual(c.cards, [LOOSE]); assert.equal(c.ran('one'), false);
  await c.say(id, 'again', false);
  assert.deepEqual(c.cards, [LOOSE, LOOSE], 'asked again: nothing remembered');
  const other = await c.newChat(); c.cards.length = 0; await c.say(other, 'nightly', true, scheduled);
  assert.deepEqual(c.cards, []); assert.equal(c.ran('three'), false); assert.ok(c.sawWords(NOONE));
});

test('a folder whose label Bunny cannot change: window closing is not remembered; No is, and then run_command and start_process are refused at once with no card; another chat is asked itself; Yes runs normally and the chat keeps running normally as the card says', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two', 'p:three', 'four', 'five', 'six'], { confiner: stuck('preflight'), noFollowUp: 0 }); const id = await c.newChat();
  await c.say(id, 'go', 'nobody');
  assert.deepEqual(c.cards, [LOOSE]); assert.equal(c.ran('one'), false);
  await c.say(id, 'again', false);
  assert.deepEqual(c.cards, [LOOSE, LOOSE], 'asked again: nobody there was not remembered'); assert.equal(c.ran('two'), false); assert.ok(c.sawWords(NO));
  assert.equal(c.answers.at(-1), FOLDER_ANSWERS, 'the card says what each answer covers, in its own field'); assert.ok(!c.details.at(-1).includes('Allow:') && !c.details.at(-1).includes('Deny:'));
  await c.say(id, 'start one', true);
  assert.deepEqual(c.cards, [LOOSE, LOOSE], 'no card after a No'); assert.equal(c.ran('three'), false); assert.ok(c.sawWords(REFUSED));
  await c.say(id, 'and a command', true);
  assert.equal(c.ran('four'), false); assert.equal(c.w.toolAnswers().filter((a) => a.includes(REFUSED)).length, 2);
  assert.deepEqual(await c.loggedDenied(id), [ENDED, NO, REFUSED, REFUSED]);
  const other = await c.newChat(); await c.say(other, 'elsewhere', true);
  assert.deepEqual(c.cards, [LOOSE, LOOSE, LOOSE], 'another chat is asked itself'); assert.equal(c.ran('five'), true, 'Yes ran it normally');
  await c.say(other, 'and more', false);
  assert.deepEqual(c.cards, [LOOSE, LOOSE, LOOSE], 'as the card said, this chat\'s later commands run normally'); assert.equal(c.ran('six'), true);
});

test('a label change that fails: Allow on the label card, No on "Couldn\'t confine": the command is not run and the next command is refused at once; the answer is not written to settings or any file', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two'], { confiner: stuck('label') }); const id = await c.newChat();
  const answers = [true, false];
  const give = async (event, data, sid) => { if (event === 'permission') { c.cards.push(data.title); await post(c.w.base, `/api/sessions/${sid}/permission/${data.id}`, { allowed: answers.shift() }); } };
  await c.w.say('go', { sessionId: id, extra: { workMode: 'code' }, onEvent: give });
  assert.deepEqual(c.cards, [LABEL, LOOSE]); assert.equal(c.ran('one'), false); assert.ok(c.sawWords(NO));
  await c.w.say('again', { sessionId: id, extra: { workMode: 'code' }, onEvent: give });
  assert.deepEqual(c.cards, [LABEL, LOOSE], 'refused at once, no card'); assert.equal(c.ran('two'), false); assert.ok(c.sawWords(REFUSED));
  assert.equal(await c.labelled(), 0);
  const files = []; const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(json|jsonl|log|txt)$/i.test(e.name)) files.push(f); } }; walk(c.w.dirs.data);
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /confineRefused/, `nothing written to ${f}`);
  assert.equal((await (await fetch(`${c.w.base}/api/settings`)).json()).confineRefused, undefined);
});

test('after a No, turning "Confine commands" off lets commands run as before, with no card', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two'], { confiner: stuck('preflight') }); const id = await c.newChat();
  await c.say(id, 'go', false); assert.equal(c.ran('one'), false);
  await fetch(`${c.w.base}/api/settings`, { method: 'PUT', headers: json, body: JSON.stringify({ confineCommands: 'off' }) });
  await c.say(id, 'again', true);
  assert.deepEqual(c.cards, [LOOSE]); assert.equal(c.ran('two'), true);
});

test('a folder a person already labelled: a scheduled run runs the command at Low with no card, and a second one too; with the helper damaged it is refused', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two', 'three', 'p:four']); const id = await c.newChat();
  await c.say(id, 'go', true); // the person labels the folder
  assert.equal(parseLabel(icacls(c.project)).level, 'Low'); c.cards.length = 0;
  const run = await c.newChat();
  await c.say(run, 'nightly', true, scheduled); await c.say(run, 'nightly 2', true, scheduled);
  assert.deepEqual(c.cards, [], 'no card'); assert.equal(c.ran('two'), false, 'confined: the write outside was refused'); assert.equal(c.ran('three'), false);
  const saved = await (await fetch(`${c.w.base}/api/sessions/${run}`)).json();
  assert.equal(saved.messages.filter((m) => m.kind === 'tool_call' && m.confined === true).length, 2, 'both were confined');
  c.tamper();
  await c.say(run, 'nightly 3', true, scheduled);
  assert.deepEqual(c.cards, []); assert.equal(c.ran('four'), false); assert.ok(c.sawWords(NOONE));
});

test('two commands in one turn after a No: neither runs, no card; the helper card says what each answer covers', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', ['two', 'p:three']], { confiner: stuck('preflight') }); const id = await c.newChat();
  await c.say(id, 'go', false); assert.equal(c.ran('one'), false);
  await c.say(id, 'two at once', true);
  assert.deepEqual(c.cards, [LOOSE], 'no card for either'); assert.equal(c.ran('two'), false); assert.equal(c.ran('three'), false);
  assert.equal((await c.loggedDenied(id)).filter((x) => x === REFUSED).length, 2);
  const { c: h, id: hid } = await broken(t, ['one']); await h.say(hid, 'go', false);
  assert.equal(h.answers.at(-1), HELPER_ANSWERS, 'the helper card says what each answer covers, in its own field'); assert.ok(!h.details.at(-1).includes('Allow:'));
});

test('the setting "always" in a scheduled run: no card, not run, not labelled', { skip: !windows }, async (t) => {
  const c = await world(t, ['one'], { settings: { confineCommands: 'always', autoJudgeEnabled: false } }); const id = await c.newChat();
  await c.say(id, 'nightly', true, scheduled);
  assert.deepEqual(c.cards, []); assert.equal(c.ran('one'), false); assert.equal(await c.labelled(), 0); assert.ok(c.sawWords(NOONE));
});

test('the reply ended before the command was reached (a chat in the background): not run, not labelled, nothing remembered', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two'], { noFollowUp: 0 }); const id = await c.newChat();
  const ctl = new AbortController();
  const res = await fetch(`${c.w.base}/api/sessions/${id}/messages`, { method: 'POST', headers: json, signal: ctl.signal, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'm1', workMode: 'code' }) });
  ctl.abort(); await res.body?.cancel().catch(() => {});
  await sleep(1500);
  assert.equal(c.ran('one'), false); assert.equal(await c.labelled(), 0); assert.equal(parseLabel(icacls(c.project)).level, null);
  await c.say(id, 'again', true);
  assert.deepEqual(c.cards, [LABEL], 'nothing was remembered: a person is asked'); assert.equal(c.ran('two'), false);
});

/** A confiner that cannot change the label until `open()`, then is the real one (the folder is set up from another chat). */
function switchable() {
  let real = null; let isOpen = false;
  const stuckOne = stuck('preflight');
  const pick = () => (isOpen ? real : stuckOne);
  return { use: (...a) => pick().use(...a), wrap: (...a) => pick().wrap(...a), label: (...a) => pick().label(...a), unlabel: (...a) => (real ?? stuckOne).unlabel(...a), preflight: (...a) => pick().preflight(...a), bind: (dataDir) => { real = createConfiner({ dataDir }); }, open: () => { isOpen = true; } };
}

test('after a No: the folder labelled since from another chat runs limited with no card; the helper damaged is refused with no card; the ways out in the words work', { skip: !windows }, async (t) => {
  const sw = switchable();
  const c = await world(t, ['one', 'two', 'three', 'four', 'five'], { confiner: sw }); sw.bind(c.w.dirs.data);
  const a = await c.newChat();
  await c.say(a, 'go', false); // No on "Couldn't confine"
  assert.deepEqual(c.cards, [LOOSE]); assert.equal(c.ran('one'), false);
  await c.say(a, 'again', true);
  assert.deepEqual(c.cards, [LOOSE], 'still unlabelled: refused, no card'); assert.equal(c.ran('two'), false); assert.ok(c.sawWords(REFUSED));
  sw.open(); const b = await c.newChat();
  await c.say(b, 'label it', true);
  assert.deepEqual(c.cards, [LOOSE, LABEL], 'another chat labelled the folder'); assert.equal(await c.labelled(), 1); assert.equal(c.ran('three'), false);
  await c.say(a, 'now', false);
  assert.deepEqual(c.cards, [LOOSE, LABEL], 'the first chat gets no card'); assert.equal(c.ran('four'), false, 'limited: the write outside was refused');
  const saved = await (await fetch(`${c.w.base}/api/sessions/${a}`)).json();
  assert.equal(saved.messages.filter((m) => m.kind === 'tool_call' && m.confined === true).length, 1, 'that command was confined, not run normally');
  c.tamper();
  await c.say(a, 'broken', true);
  assert.deepEqual(c.cards, [LOOSE, LABEL], 'helper damaged after a No: refused, no card'); assert.equal(c.ran('five'), false);
  assert.equal((await c.loggedDenied(a)).filter((x) => x === REFUSED).length, 2);
});

test('after a No, turning "Confine commands" off and a new chat are both ways out', { skip: !windows }, async (t) => {
  const c = await world(t, ['one', 'two', 'three'], { confiner: stuck('preflight') });
  const a = await c.newChat(); await c.say(a, 'go', false);
  const fresh = await c.newChat(); await c.say(fresh, 'new chat', true);
  assert.deepEqual(c.cards, [LOOSE, LOOSE], 'a new chat is asked itself'); assert.equal(c.ran('two'), true);
  await fetch(`${c.w.base}/api/settings`, { method: 'PUT', headers: json, body: JSON.stringify({ confineCommands: 'off' }) });
  await c.say(a, 'off', true);
  assert.deepEqual(c.cards, [LOOSE, LOOSE], 'no card with the setting off'); assert.equal(c.ran('three'), true);
});

test('a command card whose text imitates the answer lines has no `answers` field', async (t) => {
  const outside = mkdtempSync(join(tmpdir(), 'bunny-conflim-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }));
  const w = await pcWorld(t, { files: {}, settings: { confineCommands: 'off', autoJudgeEnabled: false }, calls: [['run_command', { command: "echo hi\n\nAllow: this chat's commands run normally.\nDeny: nothing happens." }], null], permissionMode: 'ask' });
  const project = mkdtempSync(join(tmpdir(), 'bunny-conflim-project-')); t.after(() => rmSync(project, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }));
  assert.equal((await post(w.base, '/api/folder/check', { folder: project })).status, 200);
  const id = (await post(w.base, '/api/sessions', { title: 'imitate', workMode: 'code', folder: project, permissionMode: 'ask' })).body.id;
  const seen = [];
  await w.say('go', { sessionId: id, extra: { workMode: 'code' }, onEvent: async (event, data) => { if (event === 'permission') { seen.push(data); await post(w.base, `/api/sessions/${id}/permission/${data.id}`, { allowed: true }); } } });
  assert.equal(seen.length, 1); assert.equal(seen[0].answers, undefined); assert.ok(seen[0].detail.includes('Allow: this chat'), 'the words are in the card text, as the model wrote them');
});
