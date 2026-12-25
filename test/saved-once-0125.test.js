// v0.1.23 (corrected A): a nudge that sends the model back to work after a full report leaves ONE closing summary in the saved reply (the last);
// what only the first said is kept after "Earlier:", a failure stated earlier always survives; the check-failed message never invites bending a test; every plain nudge is traced for the lab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dropRepeatedParagraphs } from '../src/server/repeatedText.js';
import { startApp, post } from './helpers.js';

const count = (s) => (s.match(/Changed:/g) ?? []).length;

test('fold: a failure stated in the first report survives a last report that says "passed", as an "Earlier:" sentence with its list', () => {
  const first = 'Changed: wrote the checks in out/a.test.js.\n\nChecked: ran the checks; 3 checks failed:\n\n- adds up wrongly at the limit\n- rounds the wrong way\n- ignores the flag\n\nLeft: the code needs fixing.';
  const last = 'Changed: wrote the checks in out/a.test.js.\n\nChecked: ran the checks; all 5 checks passed.\n\nLeft: nothing.';
  const out = dropRepeatedParagraphs(`${first}\n\n${last}`);
  assert.equal(count(out), 1, out);
  assert.match(out, /all 5 checks passed\. Earlier: ran the checks; 3 checks failed:\n\n- adds up wrongly at the limit\n- rounds the wrong way\n- ignores the flag/);
  assert.match(out, /Left: nothing\. Earlier: the code needs fixing/);
});
test('fold: "no failures" earlier is not a failure; a plain repeat folds to the last one with no "Earlier:"', () => {
  const a = 'Changed: updated notes.md with the new date.\n\nChecked: opened notes.md and read it back, no failures, all lines present.\n\nLeft: nothing.';
  const b = 'Changed: updated notes.md with the new date.\n\nChecked: opened notes.md and read it back, all lines present.\n\nLeft: nothing.';
  const out = dropRepeatedParagraphs(`${a}\n\n${b}`);
  assert.equal(count(out), 1); assert.doesNotMatch(out, /Earlier:/);
});
test('fold: a part the last group does not have is kept as it is (no "Earlier:" when nothing is set against it)', () => {
  const a = 'Not checked: no package file, so no check could be run.\n\nChanged: wrote out/x.md from the notes.\n\nLeft: nothing.';
  const b = 'Changed: wrote out/x.md from the notes and the minutes.\n\nChecked: read it back.\n\nLeft: nothing.';
  const out = dropRepeatedParagraphs(`${a}\n\n${b}`);
  assert.equal(count(out), 1); assert.match(out, /Not checked: no package file/); assert.doesNotMatch(out, /Not checked: Earlier/);
});

// the real chat: a scripted model; `seen` holds every request the app sent
async function chat(t, script, { text, files = {}, perm = 'auto' } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'bunny-once-')); t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'out'), { recursive: true });
  await writeFile(join(folder, 'package.json'), '{"name":"x","private":true,"type":"module","scripts":{"test":"node --test"}}');
  await writeFile(join(folder, 'CHANGES.md'), '# Week\nOnly the rounding changed.\n');
  for (const [k, v] of Object.entries(files)) await writeFile(join(folder, k), v);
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
  const { body: session } = await post(base, '/api/sessions', { title: 'once' });
  const patch = (k, v) => fetch(`${base}/api/sessions/${session.id}/setting/${k}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: v }) });
  await patch('permissionMode', perm); await patch('folder', folder);
  const sse = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) }).then((r) => r.text());
  const stored = await fetch(`${base}/api/sessions/${session.id}`).then((r) => r.json());
  const msgs = stored.messages ?? [];
  const final = [...msgs].reverse().find((m) => m.role === 'assistant' && m.kind !== 'tool_call' && typeof m.content === 'string' && m.content.trim());
  return { seen, sse, final: final?.content ?? '', msgs, folder };
}
const lastUser = (seen) => seen.map((b) => String(b.messages.at(-1)?.content ?? ''));

test('real chat: the file named is missing, the first report was written as chat text, the file is then written and reported again: ONE closing summary saved, the stale "not found" is gone', async (t) => {
  const R1 = 'Changed: read CHANGES.md; only the rounding was altered.\n\nChecked: compared the note with the code, it matches.\n\nLeft: the file out/qa.md was not found.';
  const R2 = 'Changed: created out/qa.md with the findings.\nChecked: listed out/ and the file is there.\nLeft: nothing.';
  const { seen, final } = await chat(t, [{ name: 'read_file', args: { path: 'CHANGES.md' } }, R1, { name: 'write_file', args: { path: 'out/qa.md', content: '# QA\n' } }, R2], { text: "Check that only the rounding changed this week. Tell me what you find in out/qa.md. Don't change anything else." });
  assert.ok(lastUser(seen).some((c) => /these are not there: out\/qa\.md/.test(c)), 'the message about the missing file was sent');
  assert.equal(count(final), 1, final);
  assert.match(final, /created out\/qa\.md/);
  assert.doesNotMatch(final, /not found/, 'the statement that the file is missing is no longer true: the file was saved after it and is there');
  assert.match(final, /Earlier: .*only the rounding was altered/s, 'what only the first report found still shows as Earlier');
});
test('real chat: a failing check that IS the answer: the message no longer says "fix the cause" alone; it keeps the three parts, and the saved reply keeps the earlier failure', async (t) => {
  const ctx = process.env.NODE_TEST_CONTEXT; delete process.env.NODE_TEST_CONTEXT; t.after(() => { if (ctx !== undefined) process.env.NODE_TEST_CONTEXT = ctx; }); // the scripted command runs `node --test` for real: it must not think it is nested in this test run
  const FAILING = "import { test } from 'node:test'; import assert from 'node:assert/strict'; test('boundary', () => { assert.equal(1, 2); });\n";
  const R1 = 'Changed: wrote out/a.test.js.\n\nChecked: ran node --test; 1 check failed: boundary, expected 2 got 1.\n\nLeft: the code looks wrong; I did not change it.';
  const R2 = 'Changed: nothing more.\nChecked: ran node --test again; the same 1 check failed.\nLeft: nothing.';
  const { seen, final } = await chat(t, [{ name: 'write_file', args: { path: 'out/a.test.js', content: FAILING } }, { name: 'run_command', args: { command: 'node --test' } }, R1, { name: 'run_command', args: { command: 'node --test' } }, R2], { text: 'Write checks for the boundary in out/a.test.js, run them and tell me which fail and why.' });
  const nudge = lastUser(seen).find((c) => /Your last check failed/.test(c));
  assert.ok(nudge, JSON.stringify(lastUser(seen).map((c) => c.slice(0, 50))));
  assert.match(nudge, /If fixing it is part of what was asked and allowed, fix the cause and run it again/);
  assert.match(nudge, /If the failures are what you were asked to report, or you may not change the code, report them as they are/);
  assert.match(nudge, /Never change a test or an expected result to make a failing check pass/);
  assert.match(nudge, /"Not checked:"/);
  assert.equal(count(final), 1, final);
  assert.match(final, /boundary/);
});
test('real chat: an empty round after the nudge still keeps the first full answer whole (not "I stopped before writing my report")', async (t) => {
  const R1 = 'Changed: wrote out/a.md from the notes, and named where the two disagree. Checked: read it back. Left: the owner is still open, ask the team lead.';
  const { final } = await chat(t, [R1, { name: 'write_file', args: { path: 'out/a.md', content: '# A\n' } }, ''], { text: 'Write the notes summary in out/a.md.' });
  assert.ok(final.includes('the owner is still open'), final);
  assert.doesNotMatch(final, /stopped before writing my report/);
});
test('lab trace on: a plain nudge is sent as a "nudge" trace event; off: never', async (t) => {
  const before = process.env.BUNNY_LAB_TRACE; const dir = process.env.BUNNY_DATA_DIR; process.env.BUNNY_LAB_TRACE = '1'; process.env.BUNNY_DATA_DIR ??= tmpdir();
  t.after(() => { if (before === undefined) delete process.env.BUNNY_LAB_TRACE; else process.env.BUNNY_LAB_TRACE = before; if (dir === undefined) delete process.env.BUNNY_DATA_DIR; });
  const { sse } = await chat(t, ['Done. Left: Nothing.', { name: 'write_file', args: { path: 'out/qa.md', content: '# QA\n' } }, 'Created out/qa.md. Left: nothing.'], { text: 'Tell me what you find in out/qa.md.' });
  assert.match(sse, /event: trace\ndata: \{"kind":"nudge","tool":"","text":"You were asked to save files/);
});

test('fold: a stated failure is kept when the last report says it works (negation and crashes count as failure words)', () => {
  for (const [bad, good] of [['the build does not work', 'the build does work'], ['one test did not pass', 'the test did pass'], ['two tests crash', 'the tests pass'], ['the page cannot be opened', 'the page opens']]) {
    const out = dropRepeatedParagraphs(`Changed: wrote the notes in out/n.md.\n\nChecked: I ran it; ${bad}.\n\nLeft: nothing.\n\nChanged: wrote the notes in out/n.md.\n\nChecked: I ran it; ${good}.\n\nLeft: nothing.`);
    assert.equal(count(out), 1, out); assert.match(out, new RegExp(`Earlier: I ran it; ${bad}`), out);
  }
});
test('real chat: a change ordered on a file that EXISTS and nothing written: the general reminder is still sent (the named-place message is only for a place that is really missing)', async (t) => {
  const { seen } = await chat(t, ['I looked at the report and will get to it.', { name: 'write_file', args: { path: 'out/report.md', content: '# R\ntotal: 5\n', overwrite: true } }, 'Updated out/report.md. Left: nothing.'], { text: 'Fix the total in out/report.md.', files: { 'out/report.md': '# R\ntotal: 4\n' } });
  assert.ok(lastUser(seen).some((c) => /No file was written or changed/.test(c)), JSON.stringify(lastUser(seen).map((c) => c.slice(0, 50))));
  assert.ok(!lastUser(seen).some((c) => /these are not there/.test(c)));
});

test('real chat: a reply that gives up after a failed step is sent the RT3 message ("try a different approach"), never the general no-file reminder in its place', async (t) => {
  const { seen } = await chat(t, [{ name: 'read_file', args: { path: 'data/missing.csv' } }, 'I could not open data/missing.csv.', { name: 'write_file', args: { path: 'summary.md', content: '# S\n\n## What is missing and why\nthe file does not exist\n' } }, 'Saved summary.md.'], { text: 'Summarise data/missing.csv in summary.md.' });
  const nudges = lastUser(seen);
  assert.ok(nudges.some((c) => /different approach/.test(c)), JSON.stringify(nudges.map((c) => c.slice(0, 50))));
  assert.ok(!nudges.some((c) => /No file was written or changed/.test(c)));
});
