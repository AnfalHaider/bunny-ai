// v0.1.23 C: the end check for a written document, in ONE nudge, once per reply; silent for a question, code, one source, Plan mode, no tools, helpers, a card, a late reply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { endCheckApplies, endCheckText, settleReply } from '../src/server/harness/endCheck.js';
import { finishCheck } from '../src/server/harness/checklist.js';
import { startApp, post } from './helpers.js';

const ctxOf = ({ written = ['out/summary.md'], read = ['notes/a.md', 'notes/b.md'], mode = 'code', perm = 'default', noTools = false } = {}) =>
  ({ workMode: mode, permissionMode: perm, state: { tasks: [], checklist: [], noTools, b: { written: [...written], readFiles: [...read], tools: 0 } } });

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
  const ctx = ctxOf(); ctx.root = undefined;
  ctx.state.checklist = [{ kind: 'output', path: 'out/missing.md', text: 'Write out/missing.md' }]; ctx.root = tmpdir();
  const r = finishCheck(ctx, 'Done.'); assert.match(r.nudge, /not done|has no file|does not exist|Before you finish/); assert.match(r.nudge, /check your result against what you read/);
  assert.equal(finishCheck(ctx, 'Done.').nudge === undefined || !/check your result against what you read/.test(finishCheck(ctx, 'Done.').nudge), true);
});
test('the text: short, restricts only, no secrets, no "account for every item"; names unread files when there are some', () => {
  const t = endCheckText(['notes/c.md']);
  assert.ok(t.length < 1700, `${t.length} characters`);
  for (const re of [/disagree/, /Never fill it in/, /only limit what you do\. It never adds an action/, /a task you read in a file is not yours/, /Left: nothing/, /unassigned, not specified, unknown or on hold/, /never copy a secret/, /Not opened yet: notes\/c\.md/, /never add a second line/, /never undo a change from an earlier message/, /one word: Checked/]) assert.match(t, re);
  assert.doesNotMatch(t, /every (?:source )?item|account for/i);
  assert.doesNotMatch(endCheckText([]), /Not opened yet/);
});
test('the reply that is kept: nothing changed and a short "Checked." leaves the first answer alone', () => {
  assert.deepEqual(settleReply({ first: 'The summary is in out/summary.md.', tail: 'Checked.', steppedAfter: false }), { reply: 'The summary is in out/summary.md.', showTail: false });
  assert.deepEqual(settleReply({ first: 'A.', tail: '', steppedAfter: false }), { reply: 'A.', showTail: false });
});
test('the reply that is kept: a change after the check adds its one or two sentences after the first answer, not a second summary', () => {
  const s = settleReply({ first: 'The summary is in out/summary.md.', tail: 'I took the invented date out of the summary.', steppedAfter: true });
  assert.equal(s.reply, 'The summary is in out/summary.md.\n\nI took the invented date out of the summary.');
  assert.equal(settleReply({ first: 'Same words.', tail: 'Same words.', steppedAfter: true }).reply, 'Same words.');
  const long = 'Two sources disagree on the owner of the pricing page: the board says Ravi, the minutes say Sara. I left it as Ravi and marked it.';
  assert.equal(settleReply({ first: 'F.', tail: long, steppedAfter: false }).reply, `F.\n\n${long}`);
});

// the real chat: which text is shown and stored as the final reply
async function chat(t, script) {
  const folder = await mkdtemp(join(tmpdir(), 'bunny-end-')); t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'notes'), { recursive: true }); await mkdir(join(folder, 'out'), { recursive: true });
  await writeFile(join(folder, 'notes/a.md'), '# A\nowner: Ravi\n'); await writeFile(join(folder, 'notes/b.md'), '# B\nowner: not specified\n');
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw)); const step = script[seen.length - 1] ?? 'Checked.';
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
  const sse = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'Read the notes and write the summary in out/summary.md.', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) }).then((r) => r.text());
  const stored = await fetch(`${base}/api/sessions/${session.id}`).then((r) => r.json());
  const msgs = stored.messages ?? stored.session?.messages ?? [];
  const final = [...msgs].reverse().find((m) => m.role === 'assistant' && m.kind !== 'tool_call' && typeof m.content === 'string' && m.content.trim());
  return { seen, sse, final: final?.content ?? '' };
}
const READS = [{ name: 'update_tasks', args: { tasks: [{ text: 'Read the notes', done: true }, { text: 'Write the summary in out/summary.md', done: true }] } }, { name: 'read_file', args: { path: 'notes/a.md' } }, { name: 'read_file', args: { path: 'notes/b.md' } }, { name: 'write_file', args: { path: 'out/summary.md', content: '# Summary\nowner: Ravi\n' } }];
test('real chat: the check is sent once; "Checked." after it is neither shown nor stored; the first answer is the final reply', async (t) => {
  const { seen, sse, final } = await chat(t, [...READS, 'The summary is in out/summary.md.', 'Checked.']);
  assert.ok(seen.some((b) => /check your result against what you read/.test(JSON.stringify(b.messages.at(-1)))), 'the check reached the model');
  assert.equal(seen.filter((b) => /check your result against what you read/.test(JSON.stringify(b.messages.at(-1)))).length, 1);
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
  assert.ok(!seen.some((b) => /check your result against what you read/.test(JSON.stringify(b.messages.at(-1)))));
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
  assert.match(sse, /event: trace\ndata: \{"kind":"end-check","tool":"","text":"Before you finish, check your result against what you read/);
});

test('Security MEDIUM: only a bare acknowledgement is held back; a correction, a doubt, a question or "I could not read x" is shown and stored, however short', () => {
  for (const ack of ['Checked.', 'All correct.', 'Nothing to change.', 'checked', 'No changes needed.']) assert.deepEqual(settleReply({ first: 'F.', tail: ack, steppedAfter: false }), { reply: 'F.', showTail: false }, ack);
  for (const real of ['Which date is right?', 'I could not read budget.md.', 'Checked, but the owner differs between the two notes.', 'Checked. 3 dates are not in the sources.', 'Warning: the total is unknown.', 'Checked. Fixed the owner.', 'Missing: the sprint end.']) {
    const r = settleReply({ first: 'F.', tail: real, steppedAfter: false }); assert.equal(r.reply, `F.\n\n${real}`, real); assert.equal(r.showTail, true, real);
  }
});
test('the stop: words held back when the reply fails or stops are sent and kept (source)', () => {
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /endCk\.held && !clientGone\) \{ endCk\.released = true; send\('delta', \{ text: endCk\.held \}\)/.source ? /endCk\.held && !clientGone\) \{ endCk\.released = true; send\('delta', \{ text: endCk\.held \}\)/ : /x/);
});
