// v0.1.23 C: the end check for a written document, in ONE nudge, once per reply; silent for a question, code, one source, Plan mode, no tools, helpers, a card, a late reply.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { endCheckApplies, endCheckText, settleReply } from '../src/server/harness/endCheck.js';
import { inventedValues } from '../src/server/harness/inventedValues.js';
import { finishCheck as checkNow, taskUpdate } from '../src/server/harness/checklist.js';
import { startApp, post } from './helpers.js';

// The dates written here are invented against one fixed day: the check accepts the real day's date, so it is given that day.
function finishCheck(ctx, text) { mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 25, 12).getTime() }); try { return checkNow(ctx, text); } finally { mock.timers.reset(); } }
const ctxOf = ({ written = ['out/summary.md'], read = ['notes/a.md', 'notes/b.md'], mode = 'code', perm = 'default', noTools = false, doc = '# Summary\nowner: Sara, due 23 Dec, 45 tasks\n', readText = ['1: owner: Ravi'] } = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'bunny-endc-')); mkdirSync(join(root, 'out'), { recursive: true }); for (const w of written) { try { writeFileSync(join(root, w), doc); } catch { /* a path with no folder */ } }
  return { root, typed: ['Summarise the notes'], workMode: mode, permissionMode: perm, state: { tasks: [], checklist: [], noTools, b: { written: [...written], readFiles: [...read], readText: [...readText], addedText: [doc], tools: 0, ran: 0 } } };
};

test('it applies to a written document drawn from two non-code sources; updating an existing document from two sources counts', () => {
  assert.equal(endCheckApplies(ctxOf(), 'Done.'), true);
  assert.equal(endCheckApplies(ctxOf({ written: ['board.md'], read: ['board.md', 'minutes-1.md', 'minutes-2.md'] }), 'Done.'), true, 'a board updated from two minutes files');
});
test('silent: one source, a plain edit of one file, code written, code sources, a secret source', () => {
  assert.equal(endCheckApplies(ctxOf({ read: ['notes/a.md'] }), 'Done.'), false);
  assert.equal(endCheckApplies(ctxOf({ written: ['todo.md'], read: ['todo.md'] }), 'Done.'), false, 'a plain edit of one file');
  assert.equal(endCheckApplies(ctxOf({ written: ['src/app.js'], read: ['notes/a.md', 'notes/b.md'] }), 'Done.'), false, 'code written');
  assert.equal(endCheckApplies(ctxOf({ read: ['src/a.js', 'src/b.js', 'notes/a.md'] }), 'Done.'), false, 'code sources do not count');
  assert.equal(endCheckApplies(ctxOf({ read: ['notes/a.md', '.env'] }), 'Done.'), false, 'a secret file is not a source');
  assert.equal(endCheckApplies(ctxOf({ written: [] }), 'Done.'), false, 'nothing written: a question or an answer');
});
test('silent: Plan mode, no tools, a helper, a card, a reply that ends in a question, after 6 minutes; not in chat mode', () => {
  assert.equal(endCheckApplies(ctxOf({ perm: 'plan' }), 'Done.'), false);
  assert.equal(endCheckApplies(ctxOf({ noTools: true }), 'Done.'), false);
  assert.equal(endCheckApplies(ctxOf({ mode: 'chat' }), 'Done.'), false);
  assert.equal(endCheckApplies(ctxOf(), 'Done.', { helper: true }), false);
  assert.equal(endCheckApplies(ctxOf(), 'Done.', { askedThisReply: true }), false);
  assert.equal(endCheckApplies(ctxOf(), 'Which of the two owners should I use?'), false);
  assert.equal(endCheckApplies(ctxOf(), 'Done.', { elapsedMs: 6 * 60_000 }), false);
  assert.equal(endCheckApplies(ctxOf(), 'Done.', { elapsedMs: 5 * 60_000 }), true);
});
test('finishCheck: one nudge, once per reply; the second end of the reply has none', () => {
  const ctx = ctxOf();
  const r = finishCheck(ctx, 'Summary written.'); assert.equal(r.endCheck, true); assert.ok(r.nudge);
  assert.equal(finishCheck(ctx, 'Checked.').nudge, undefined, 'not twice');
});
test('merged with another end check: ONE message holding both, never two in a row', () => {
  const ctx = ctxOf();
  ctx.state.checklist = [{ kind: 'output', path: 'out/missing.md', text: 'Write out/missing.md' }];
  const r = finishCheck(ctx, 'Done.'); assert.match(r.nudge, /not done|has no file|does not exist|Before you finish/); assert.match(r.nudge, /Before you finish, check once/);
  assert.equal(finishCheck(ctx, 'Done.').nudge === undefined || !/Before you finish, check once/.test(finishCheck(ctx, 'Done.').nudge), true);
});
test('the text: short, only the concrete things (values, unread files), the fix rule and the one-word reply; no general checklist any more', () => {
  const t = endCheckText(['notes/c.md'], ['23 Dec']);
  assert.ok(t.length < 900, `${t.length} characters`);
  for (const re of [/Not opened yet: notes\/c\.md/, /stand in neither the request nor anything you read: 23 Dec/, /can show from what you read where they come from/, /never add a second line/, /never undo a change from an earlier message/, /one word: Checked/]) assert.match(t, re);
  assert.doesNotMatch(t, /disagree|account for|dropped|a task you read in a file/i, 'the sense of the old checklist is said before the writing (afterTool), not here');
  assert.doesNotMatch(endCheckText([]), /Not opened yet|stand in neither/);
});
test('the reply that is kept: nothing changed and a short "Checked." leaves the first answer alone', () => {
  assert.deepEqual(settleReply({ first: 'The summary is in out/summary.md.', tail: 'Checked.', steppedAfter: false }), { reply: 'The summary is in out/summary.md.', append: '', showTail: false });
  assert.deepEqual(settleReply({ first: 'A.', tail: '', steppedAfter: false }), { reply: 'A.', append: '', showTail: false });
});
test('the reply that is kept: a change after the check adds its one or two sentences after the first answer, not a second summary', () => {
  const s = settleReply({ first: 'The summary is in out/summary.md.', tail: 'I took the invented date out of the summary.', steppedAfter: true });
  assert.equal(s.reply, 'The summary is in out/summary.md.\n\nI took the invented date out of the summary.');
  assert.equal(settleReply({ first: 'Same words.', tail: 'Same words.', steppedAfter: true }).reply, 'Same words.');
  const long = 'Two sources disagree on the owner of the pricing page: the board says Ravi, the minutes say Sara. I left it as Ravi and marked it.';
  assert.equal(settleReply({ first: 'F.', tail: long, steppedAfter: false }).reply, `F.\n\n${long}`);
});

// the real chat: which text is shown and stored as the final reply
async function chat(t, script, { stopAtHang = false, text = 'Read the notes and write the summary in out/summary.md.' } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'bunny-end-')); t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'notes'), { recursive: true }); await mkdir(join(folder, 'out'), { recursive: true });
  await writeFile(join(folder, 'notes/a.md'), '# A\nowner: Ravi\n'); await writeFile(join(folder, 'notes/b.md'), '# B\nowner: not specified\n');
  const seen = []; let hangReached = () => {}; const hang = new Promise((r) => { hangReached = r; });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw)); const step = script[seen.length - 1] ?? 'Checked.';
      if (step === 'HANG') { hangReached(); return; } // the provider never answers this request: the test presses Stop
      if (step === 'FAIL') { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'the provider failed' } })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => server.close(r)));
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'End' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  await patch('permissionMode', 'auto'); await patch('folder', folder);
  const ctl = new AbortController(); // the window's Stop aborts the request itself (src/ui/chat.js state.streaming.abort()): the client is gone, the settle step is skipped
  const run = fetch(`${base}/api/sessions/${session.id}/messages`, { signal: ctl.signal, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) }).then((r) => r.text()).catch(() => '');
  if (stopAtHang) { await hang; ctl.abort(); await new Promise((r) => setTimeout(r, 1500)); }
  const sse = await run;
  const stored = await fetch(`${base}/api/sessions/${session.id}`).then((r) => r.json());
  const msgs = stored.messages ?? stored.session?.messages ?? [];
  const final = [...msgs].reverse().find((m) => m.role === 'assistant' && m.kind !== 'tool_call' && typeof m.content === 'string' && m.content.trim());
  return { seen, sse, final: final?.content ?? '', msgs };
}
const READS = [{ name: 'update_tasks', args: { tasks: [{ text: 'Read the notes', done: true }, { text: 'Write the summary in out/summary.md', done: true }] } }, { name: 'read_file', args: { path: 'notes/a.md' } }, { name: 'read_file', args: { path: 'notes/b.md' } }, { name: 'write_file', args: { path: 'out/summary.md', content: '# Summary\nowner: Sara\n' } }];
test('real chat: the check is sent once; "Checked." after it is neither shown nor stored; the first answer is the final reply', async (t) => {
  const { seen, sse, final } = await chat(t, [...READS, 'The summary is in out/summary.md.', 'Checked.']);
  assert.ok(seen.some((b) => /Before you finish, check once/.test(JSON.stringify(b.messages.at(-1)))), 'the check reached the model');
  assert.equal(seen.filter((b) => /Before you finish, check once/.test(JSON.stringify(b.messages.at(-1)))).length, 1);
  assert.match(sse, /The summary is in out\/summary\.md\./); assert.doesNotMatch(sse, /Checked\./);
  assert.equal(final.trim(), 'The summary is in out/summary.md.');
});
test('real chat: a change after the check adds one sentence after the first answer in the stored reply', async (t) => {
  const { sse, final } = await chat(t, [...READS, 'The summary is in out/summary.md.', { name: 'write_file', args: { path: 'out/summary.md', content: '# Summary\nowner: unknown (a says Ravi, b says not specified)\n', overwrite: true } }, 'I marked the owner as unknown because the two notes disagree.']);
  assert.match(sse, /The summary is in out\/summary\.md\./); assert.match(sse, /marked the owner as unknown/);
  assert.equal(final.trim(), 'The summary is in out/summary.md.\n\nI marked the owner as unknown because the two notes disagree.');
});
test('real chat: one source read and a plain answer: no check is sent', async (t) => {
  const { seen } = await chat(t, [{ name: 'read_file', args: { path: 'notes/a.md' } }, { name: 'write_file', args: { path: 'out/summary.md', content: 'x' } }, 'Written.']);
  assert.ok(!seen.some((b) => /Before you finish, check once/.test(JSON.stringify(b.messages.at(-1)))));
});
test('source: the app sends the check through the one finishCheck, holds the words after it, and settles the stored reply with settleReply', () => {
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /settleReply\(\{ first: endCk\.first/); assert.match(app, /endCk\.held \+= delta/); assert.match(app, /harness\.finishCheck\(harnessCtx, text, \{ askedThisReply/);
});

test('lab trace: the harness words are sent as "trace" events only with BUNNY_LAB_TRACE=1 and an invented data folder; never otherwise', async (t) => {
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /process\.env\.BUNNY_LAB_TRACE === '1' && Boolean\(process\.env\.BUNNY_DATA_DIR\)/);
  const { sse } = await chat(t, [...READS, 'The summary is in out/summary.md.', 'Checked.']);
  assert.doesNotMatch(sse, /event: trace/, 'the real app never sends it');
});
test('lab trace on: the end-check text and an after-tool note arrive as trace events', async (t) => {
  const before = process.env.BUNNY_LAB_TRACE; const dir = process.env.BUNNY_DATA_DIR; process.env.BUNNY_LAB_TRACE = '1'; process.env.BUNNY_DATA_DIR ??= tmpdir();
  t.after(() => { if (before === undefined) delete process.env.BUNNY_LAB_TRACE; else process.env.BUNNY_LAB_TRACE = before; if (dir === undefined) delete process.env.BUNNY_DATA_DIR; });
  const { sse } = await chat(t, [...READS, 'The summary is in out/summary.md.', 'Checked.']);
  assert.match(sse, /event: trace\ndata: \{"kind":"end-check","tool":"","text":"Before you finish, check once/);
});

test('Security MEDIUM: only a bare acknowledgement is held back; a correction, a doubt, a question or "I could not read x" is shown and stored, however short', () => {
  for (const ack of ['Checked.', 'All correct.', 'Nothing to change.', 'checked', 'No changes needed.']) assert.deepEqual(settleReply({ first: 'F.', tail: ack, steppedAfter: false }), { reply: 'F.', append: '', showTail: false }, ack);
  for (const real of ['Which date is right?', 'I could not read budget.md.', 'Checked, but the owner differs between the two notes.', 'Checked. 3 dates are not in the sources.', 'Warning: the total is unknown.', 'Checked. Fixed the owner.', 'Missing: the sprint end.']) {
    const r = settleReply({ first: 'F.', tail: real, steppedAfter: false }); assert.equal(r.reply, `F.\n\n${real}`, real); assert.equal(r.showTail, true, real);
  }
});
test('the stop: words held back when the reply fails or stops are sent and kept (source)', () => {
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /endCk\.held && !clientGone\) \{ endCk\.released = true; send\('delta', \{ text: endCk\.held \}\)/.source ? /endCk\.held && !clientGone\) \{ endCk\.released = true; send\('delta', \{ text: endCk\.held \}\)/ : /x/);
});

// the code check for values that stand nowhere
const TODAY = new Date(2026, 11, 25);
const inv = (doc, haystack) => inventedValues({ doc, haystack, today: TODAY });
test('invented values: a date, a number or a name that no source or request states is listed (at most 5), with the way it was written', () => {
  assert.deepEqual(inv('Due 23 Dec. Owner: Sara. 45 tasks.', 'Owner: Ravi. 12 tasks. Due 8 January 2027.'), ['23 Dec', '45', 'Sara']);
  assert.equal(inv('1 2 3 4 5 6 7 8 9 10 11 12'.split(' ').map((n) => `${n}0${n} rows`).join('\n'), 'nothing').length <= 5, true);
});
test('invented values: no false alarm for what is stated, written another way, or ordinary', () => {
  const H = 'Sprint ends Friday 8 January 2027. Owner: Ravi. Limit 600 per minute, free 100. Standup at 14:30. Total 1,250 rows. Review by 2026-12-23.';
  assert.deepEqual(inv('Ends Jan 8, 2027. Owner: Ravi. 600/min, free 100. Standup 14:30. 1250 rows. Review 23 December.', H), [], 'the same date in another form; a number without its comma; the same name');
  assert.deepEqual(inv('# Plan for 2027 week 3\n1. First step\n2) Second step\n- Done 25 December\n| Status | Done |\n| Owner | Ravi |', H), [], 'heading, list numbers, today, ordinary capitalised words, a table of statuses');
  assert.deepEqual(inv('Meeting at 09:15 and 7 tasks.', H.replace('Owner', 'Lead')).includes('09:15'), false, 'a time of day is not listed');
});
test('invented values: never quotes something that looks like a secret; not when the model ran a command or used the web (a value may be worked out or looked up)', () => {
  assert.deepEqual(inv('api key sk-abcdefghijklmnop 99999\npassword: 4821337\ntoken ABCDEFGHIJKLMNOPQRSTUVWXYZ123456', 'x'), []);
  assert.deepEqual(inv('card 4111111111111111', 'x'), [], 'a very long number is an id, never quoted');
  const c = ctxOf({ doc: 'Total 987 items\n' }); c.state.b.ran = 1; c.state.b.rawCmds = ['powershell -command "1+1"']; assert.equal(endCheckApplies(c, 'Done.'), true);
  assert.doesNotMatch(finishCheck(c, 'Done.').nudge ?? '', /stand in neither/, 'a command was run: the numbers may be worked out');
  const w = ctxOf({ doc: 'Total 987 items\n' }); w.state.b.usedWeb = true; assert.doesNotMatch(finishCheck(w, 'Done.').nudge ?? '', /stand in neither/);
});
test('the nudge lists the values with the softer wording; with no value and no unread file there is NO end nudge at all (pilot read)', () => {
  const r = finishCheck(ctxOf(), 'Done.'); assert.match(r.nudge, /stand in neither the request nor anything you read: 23 Dec; 45; Sara/); assert.match(r.nudge, /can show from what you read where they come from; otherwise look them up or mark them as unknown/);
  const quiet = finishCheck(ctxOf({ doc: '# Summary\nowner: Ravi\n' }), 'Done.');
  assert.equal(quiet.nudge, undefined); assert.equal(quiet.endCheck, undefined);
});
test('a file read and then appended to (a log) is a source; old lines of it are not the reply\'s words; reads of an earlier message switch the value check off', () => {
  const c = ctxOf({ written: ['out/brief.md', 'log.md'], read: ['board.md', 'log.md'], doc: '# Brief\nowner: Ravi\n' }); assert.equal(endCheckApplies(c, 'Done.'), true, 'board + log read, brief written (a file read and then appended to is a source)');
  const old = ctxOf({ doc: 'appended line' }); old.state.b.readText = []; assert.deepEqual(inv('appended line', ''), []);
  const earlier = ctxOf(); earlier.readLog = new Map([['c:/proj/notes/zzz.md', 1], ['c:/proj/notes/a.md', 1]]); assert.doesNotMatch(finishCheck(earlier, 'Done.').nudge ?? '', /stand in neither/, 'a file read in an earlier message: the value check does not guess');
});
test('real chat: every file read and every value supported: no end nudge is sent at all, and the first answer stays', async (t) => {
  const { seen, final } = await chat(t, [...READS.slice(0, 3), { name: 'write_file', args: { path: 'out/summary.md', content: '# Summary\nowner: Ravi\n', overwrite: true } }, 'The summary is in out/summary.md.']);
  assert.equal(seen.filter((b) => /Before you finish/.test(JSON.stringify(b.messages.at(-1)))).length, 0);
  assert.equal(final.trim(), 'The summary is in out/summary.md.');
});
test('invented values, tightened by the replay: line references, other dashes in a date, percentages, header cells and status words are not listed; the names of files read count as read', () => {
  const H = 'Owner: Ravi\nrow six';
  assert.deepEqual(inv('Cycle (see [10] and [11]) at line 6,8; M6 ([10]) is open.', H), []);
  assert.deepEqual(inv('Prepared 2026\u201112\u201125.', H), [], 'a date written with a non-breaking hyphen is today');
  assert.deepEqual(inv('About 50% built.', H), []);
  assert.deepEqual(inv('| Description | Added |\n|---|---|\n| Missing Owner Column | Added |', H), []);
  assert.deepEqual(inv('Note 2026-12-03 from notes/2026-12-03-ana.md', 'notes/2026-12-03-ana.md\nowner'), [], 'a date in the name of a file that was read');
  assert.deepEqual(inv('Sprint ends 31 Dec.', 'Sprint ends 8 January 2027.'), ['31 Dec'], 'a real invented date is still listed');
});
test('a plain looking-around command (git status, ls, mkdir) does not switch the value check off', () => {
  const c = ctxOf({ doc: 'Ends 31 Dec 2026\n' }); c.state.b.ran = 2; c.state.b.rawCmds = ['git status', 'mkdir .bunny'];
  assert.match(finishCheck(c, 'Done.').nudge, /stand in neither the request nor anything you read: 31 Dec 2026/);
});

test('pilot read: one end nudge per reply, whatever kind: a value nudge first, and a later unread nudge in the same reply is dropped', () => {
  const c = ctxOf({ read: ['board.md', 'log.md'], doc: '# Brief\nowner: Sara\n' });
  const first = finishCheck(c, 'Done.'); assert.ok(first.nudge);
  c.state.b.endShown = false; c.state.b.unreadEndShown = false; c.state.b.unreadList = ['roles.md'];
  const second = finishCheck(c, 'Done again.'); assert.equal(second.nudge, undefined, 'a second nudge in the same reply is dropped');
});
test('pilot read: a table header cell ("Approve") is not a name; a name in a body row still is', () => {
  const H = 'nothing here';
  assert.deepEqual(inv('| Task | Owner | Approve |\n|---|---|---|\n| B1 | Ravi | yes |\n', H).filter((x) => /approve/i.test(x)), []);
  assert.ok(inv('| Task | Owner |\n|---|---|\n| B1 | Ravi |\n', H).includes('Ravi'));
  assert.deepEqual(inv('| Task | Owner |\n|---|---|\n| B1 | Approve |\n', H), [], '"Approve" is a status word, not a name');
});

test('pilot read: reply text: noise at the end of a tail goes; "Left: Nothing." stays; the FIRST answer always stays, a restated summary adds only what is new; a new paragraph starts after a nudge', () => {
  const S1 = 'Changed: Created out/brief.md.\n\nChecked: Read board.md.\n\nLeft: Nothing.';
  assert.equal(settleReply({ first: S1, tail: '(No further output)', steppedAfter: false }).reply, S1);
  assert.equal(settleReply({ first: S1, tail: 'Added a line to log.md stating the brief was written. Nothing.', steppedAfter: true }).reply, `${S1}\n\nAdded a line to log.md stating the brief was written.`);
  assert.equal(settleReply({ first: S1, tail: 'Changed: Created out/brief.md.\nLeft: Nothing.', steppedAfter: false }).reply, S1, 'the summary again, nothing new: the first stays alone');
  // the Tech Lead's probe: a full answer, then "Changed: fixed one date. Left: Nothing." after steps: BOTH stay
  const FULL = '| ID | Owner |\n|---|---|\n| B1 | Ravi |\n\nThe board and the notes disagree on B1 (board: Ravi, notes: Sara).\n\nChanged: Created out/brief.md.\n\nLeft: needs your approval: release 1.8.';
  const probe = settleReply({ first: FULL, tail: 'Changed: fixed one date. Left: Nothing.', steppedAfter: true });
  assert.ok(probe.reply.startsWith(FULL), 'the first answer is never replaced'); assert.equal(probe.append, 'Changed: fixed one date.'); assert.equal(probe.reply, `${FULL}\n\nChanged: fixed one date.`);
  // no steps after the check: a "Changed" is not new, but a NEW "Left" caveat is shown and kept
  const caveat = settleReply({ first: S1, tail: 'Changed: Created out/brief.md. Left: notes.md could not be read.', steppedAfter: false });
  assert.equal(caveat.append, 'Left: notes.md could not be read.'); assert.equal(caveat.reply, `${S1}\n\nLeft: notes.md could not be read.`);
  assert.equal(settleReply({ first: S1, tail: 'Left: Nothing.', steppedAfter: false }).reply, S1, 'a restated "Left: Nothing." adds nothing'); assert.equal(settleReply({ first: 'ok', tail: 'Left: Nothing.', steppedAfter: false }).reply, 'ok\n\nLeft: Nothing.', 'against a first answer that is no summary it is words, not noise');
  const chat = readFileSync(new URL('../src/server/chat.js', import.meta.url), 'utf8');
  assert.match(chat, /yield '\\n\\n'; \/\/ the model's next words start a new paragraph/);
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /the words after the LAST step are held again, so that what is shown is what is kept/);
});
test('pilot read: one end nudge per reply, and a later REAL gap is said in the closing line, not lost', () => {
  const c = ctxOf({ read: ['board.md', 'log.md'], doc: '# Brief\nowner: Sara\n' }); c.state.checklist = [{ kind: 'output', path: 'out/other.md', text: 'write out/other.md' }];
  const first = finishCheck(c, 'Done.'); assert.ok(first.nudge, 'the first nudge goes out');
  const second = finishCheck(c, 'Done again.'); assert.equal(second.nudge, undefined);
  assert.match(second.note ?? '', /Bunny's check: not done: .*out\/other\.md/, 'the open gap is said in the closing line');
});

test('Security LOW: words before the labels and a Checked: part are kept unless they say nothing new; a pure repeat is still dropped', () => {
  const S1 = 'Changed: Created out/brief.md.\n\nChecked: Read board.md.\n\nLeft: Nothing.';
  const lead = settleReply({ first: S1, tail: 'I could not read budget.md. Changed: Created out/brief.md. Left: Nothing.', steppedAfter: false });
  assert.equal(lead.append, 'I could not read budget.md.'); assert.equal(lead.reply, `${S1}\n\nI could not read budget.md.`);
  const checked = settleReply({ first: S1, tail: 'Changed: Created out/brief.md. Checked: could not run the tests, no runner is installed. Left: Nothing.', steppedAfter: false });
  assert.equal(checked.append, 'Checked: could not run the tests, no runner is installed.');
  assert.equal(settleReply({ first: S1, tail: 'Changed: Created out/brief.md.\nChecked: Read board.md.\nLeft: Nothing.', steppedAfter: false }).append, '', 'a pure repeat is dropped');
  assert.equal(settleReply({ first: S1, tail: 'Checked. Changed: Created out/brief.md. Left: Nothing.', steppedAfter: false }).append, '', 'a bare acknowledgement in front is dropped');
  assert.equal(settleReply({ first: S1, tail: 'I could not read budget.md. Changed: fixed a date. Left: Nothing.', steppedAfter: true }).append, 'I could not read budget.md.\n\nChanged: fixed a date.');
});

const FIRST = 'Summary of the notes: the owner is Sara, the board says Ravi. Two sources disagree and the release needs your approval.';
const STEPS = [...READS.slice(0, 3), { name: 'write_file', args: { path: 'out/summary.md', content: '# Summary\nowner: Sara\n', overwrite: true } }, FIRST, { name: 'write_file', args: { path: 'out/summary.md', content: '# Summary\nowner: Ravi\n', overwrite: true } }];
const count = (msgs, needle) => msgs.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.split(needle).length - 1 : 0) + (typeof m.note === 'string' ? m.note.split(needle).length - 1 : 0), 0);
test('pilot read (b): a stored chat where the end check led to a file edit holds the first answer ONCE (not as the step note as well as in the reply), whole', async (t) => {
  const { msgs, final } = await chat(t, [...STEPS, 'Changed: the owner is now Ravi.']);
  assert.ok(final.startsWith(FIRST), final); assert.match(final, /Changed: the owner is now Ravi\./);
  assert.equal(count(msgs, FIRST), 1, 'the first answer stands once in everything stored');
});
test('pilot read (a): the provider fails after the end check led to a file edit: the first full answer is in the saved reply, whole, once (the stop path is covered by the source check below)', async (t) => {
  const { msgs } = await chat(t, [...STEPS, 'FAIL', 'FAIL', 'FAIL']);
  const kept = msgs.filter((m) => m.role === 'assistant' && (m.kind === 'partial' || m.kind === 'text') && typeof m.content === 'string');
  assert.ok(kept.some((m) => m.content.includes(FIRST)), JSON.stringify(msgs.map((m) => [m.role, m.kind, m.tool, m.status, String(m.content ?? '').slice(0, 50), String(m.result ?? '').slice(0, 50)])));
  assert.equal(count(msgs, FIRST), 1);
});
test('pilot read (a): a Stop or an error after steps that followed the end check keeps the first answer whole (source)', () => {
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.equal((app.match(/withFirstAnswer\(/g) ?? []).length, 3, 'used on the three partial paths');
  assert.match(app, /stepsTaken\.length === endCk\.stepsAt && note\.includes\(endCk\.first\)/);
});

test('pilot read (a), Stop for real: the end check led to a file edit, Stop comes during the step after it: the stored chat holds the first answer once and whole', async (t) => {
  const { msgs } = await chat(t, [...STEPS, 'HANG'], { stopAtHang: true });
  const mine = msgs.filter((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.includes(FIRST));
  assert.equal(mine.length, 1, JSON.stringify(msgs.map((m) => [m.role, m.kind, String(m.content ?? '').slice(0, 40), String(m.note ?? '').slice(0, 30)])));
  assert.ok(['partial', 'text'].includes(mine[0].kind)); assert.equal(count(msgs, FIRST), 1, 'once in everything stored (no step note carries it too)');
});
test('Stop before any end check: nothing is doubled (the words typed so far are saved once)', async (t) => {
  const { msgs } = await chat(t, [...READS.slice(0, 3), { name: 'write_file', args: { path: 'out/summary.md', content: '# Summary\nowner: Ravi\n', overwrite: true } }, 'HANG'], { stopAtHang: true });
  const texts = msgs.filter((m) => m.role === 'assistant' && m.kind !== 'tool_call' && typeof m.content === 'string' && m.content.trim());
  assert.ok(texts.length <= 1, JSON.stringify(texts.map((m) => m.content.slice(0, 50))));
  assert.equal(msgs.filter((m) => m.kind === 'tool_call').length, 3, 'the steps are stored once each (two reads and the write)');
});

const FULL = 'Changed: wrote out/summary.md with the owner and the status of each item, and named both sources where they disagree. Checked: read both notes again. Left: the release still needs your approval.';
const planStep = { name: 'update_tasks', args: { tasks: [{ text: 'Read the notes', state: 'done' }, { text: 'Write the summary file', state: 'doing' }, { text: 'Look at the result', state: 'todo' }] } };
test('an empty round after a nudge never replaces a full answer already given: the saved reply is that answer, once; no "stopped before writing my report"', async (t) => {
  const { msgs, final } = await chat(t, [planStep, READS[0], FULL, READS[1], '']);
  const texts = msgs.filter((m) => m.role === 'assistant' && m.kind !== 'tool_call' && typeof m.content === 'string');
  assert.ok(!texts.some((m) => /stopped before writing my report/.test(m.content)), JSON.stringify(texts.map((m) => m.content.slice(0, 80))));
  assert.ok(final.includes(FULL), final);
  assert.equal(count(msgs, FULL), 1, 'the answer stands once in everything stored (not also as a step note)');
});

// ---- v0.1.23 A1: the list is the harness's record; one message only on evidence ----
test('A1: open steps alone cause no message; a change was asked, no file written and the reply does not say why: ONE message, with no steps and no "mark"', async (t) => {
  const { seen } = await chat(t, [planStep, 'The plan is ready and I will start with the notes soon.', 'Checked.']);
  const lastUsers = seen.map((b) => String(b.messages.at(-1)?.content ?? ''));
  const msgs = lastUsers.filter((c) => /No file was written or changed|these are not there: out\/summary\.md/.test(c)); // the request names out/summary.md: the message that says WHICH file is the one message (never both)
  assert.equal(msgs.length, 1, JSON.stringify(lastUsers.map((c) => c.slice(0, 60))));
  assert.doesNotMatch(msgs[0], /open step|mark|update_tasks|Write the summary file|Look at the result/);
  assert.equal(lastUsers.filter((c) => /task list still has|Carry on with the first open step/.test(c)).length, 0);
});
test('A1: with a file written there is no message at all', async (t) => {
  const { seen } = await chat(t, [planStep, { name: 'write_file', args: { path: 'out/summary.md', content: '# S\n', overwrite: true } }, 'The summary is written and the notes are read.']);
  assert.equal(seen.map((b) => String(b.messages.at(-1)?.content ?? '')).filter((c) => /No file was written|open step/.test(c)).length, 0);
});
test('A1: a step the person sees is kept silently with its mark when the model drops or reopens it (no error)', () => {
  const ctx = { state: {}, typed: ['Do the work.'], permissionMode: 'auto', workMode: 'code' };
  ctx.state.tasks = [{ text: 'Read the notes', done: true, state: 'done' }, { text: 'Write the file', done: false, state: 'doing' }];
  const r = taskUpdate(ctx, { tasks: [{ text: 'Read the notes', state: 'todo' }, { text: 'Write the file', state: 'doing' }] });
  assert.equal(r.error, undefined); assert.equal(r.args.tasks.find((x) => x.text === 'Read the notes').done, true, 'its mark stays');
  const r2 = taskUpdate(ctx, { tasks: [{ text: 'Write the file', state: 'doing' }] });
  assert.equal(r2.error, undefined); assert.ok(r2.args.tasks.some((x) => x.text === 'Read the notes'), 'a dropped step comes back');
});

// ---- review: the reminder reads the request through the one shared function (requestOrders), never needs a list ----
const reminders = async (t, text) => {
  const { seen } = await chat(t, ['I will look at it and get started soon.', 'Checked.'], { text });
  return seen.map((b) => String(b.messages.at(-1)?.content ?? '')).filter((c) => /No file was written or changed/.test(c)).length;
};
test('reminder: "Fix the date in notes.md" with nothing written and no list: ONE reminder; its words never say "Do it now"', async (t) => {
  const { seen } = await chat(t, ['I will look at it and get started soon.', 'Checked.'], { text: 'Fix the date in notes.md.' });
  const sent = seen.map((b) => String(b.messages.at(-1)?.content ?? '')).filter((c) => /No file was written or changed/.test(c));
  assert.equal(sent.length, 1); assert.doesNotMatch(sent[0], /Do it now/);
});
test('reminder: silent when the message forbids a change, asks for an answer, or has an order beside a "don\'t"', async (t) => {
  for (const text of ['Do not change any file, just tell me what you would change in notes.md.', 'Review plan.md and list what to fix.', 'Explain how to update the config.', 'Fix the date in notes.md but do not touch the log.', 'Change nothing.'])
    assert.equal(await reminders(t, text), 0, text);
});
