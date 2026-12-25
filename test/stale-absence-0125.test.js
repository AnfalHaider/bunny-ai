// v0.1.23: an earlier statement that a file is missing is dropped when that file was saved after it and is on disk now, judged by the record (the list the app passes), never by the wording alone;
// a failure that still holds survives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile, mkdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dropRepeatedParagraphs } from '../src/server/repeatedText.js';
import { startApp, post } from './helpers.js';

const LAST = 'Changed: created out/qa-report.md with the findings.\n\nChecked: read it back, all sections are there.';
const fold = (leftEarlier, exist, last = LAST, checked = 'Checked: looked at the folder.') => dropRepeatedParagraphs(`Changed: looked for the report.\n\n${checked}\n\nLeft: ${leftEarlier}\n\n${last}`, { nowExist: exist });
const E = ['out/qa-report.md'];

test('dropped: a statement that the saved file does not exist (with the empty-folder remark)', () => {
  const out = fold('The file out/qa-report.md does not exist; the out folder is empty.', E);
  assert.doesNotMatch(out, /does not exist|is empty|Left:/, out);
});
test('dropped: Windows slashes in the statement, with the empty-folder remark in brackets, and a citation mark', () => {
  const out = fold('out\\qa-report.md was not found (the out folder is empty) [3][4].', E);
  assert.doesNotMatch(out, /not found|Left:/, out);
});
test('dropped: the clause that only asks whether to create that same file goes with the dropped sentence', () => {
  assert.doesNotMatch(fold('The file `out/qa-report.md` does not exist (the `out/` folder is empty); clarification is needed on whether to create it or provide its contents.', E), /clarification|Left:/);
});
test('kept: a following clause that is more than the question about that same file (a request, another change, other findings)', () => {
  for (const x of ['tell me whether you want me to write the two missing sections.', 'say if I should make the source change too.', 'it is unclear whether to create it, and the VAT change is unexplained.', 'clarification is needed on whether to create it and on the rounding.', 'whether to create it or the other file.']) assert.ok(fold(`out/qa-report.md does not exist; ${x}`, E).includes(x.slice(0, 30)), x);
  for (const x of ['whether to create it', 'if I should write the file', 'you can say whether you want me to write it']) { const out = fold(`out/qa-report.md does not exist; ${x}.`, E); assert.equal(out.includes(x.slice(0, 20)), x === 'you can say whether you want me to write it', x); }
});
test('kept: a following clause that asks about another file, or says something else', () => {
  assert.match(fold('The file out/qa-report.md does not exist; clarification is needed on whether to create docs/other.md.', E), /docs\/other\.md/);
  assert.match(fold('The file out/qa-report.md does not exist; the numbers were not checked.', E), /numbers were not checked/);
});
test('kept: the file is the subject only when the clause starts with it: four sentences about something else in a saved file', () => {
  for (const x of ['The senior discount row is missing from out/qa-report.md.', 'Section two of out/qa-report.md is empty.', 'Alt text is missing in out/qa-report.md.', 'out/qa-report.md is missing the VAT finding.']) assert.match(fold(x, E), new RegExp(x.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), x);
});
test('kept: ten more sentences that name a saved file and say something else is missing or wrong', () => {
  const ten = ['The VAT section is missing from out/qa-report.md.', 'No test names are listed in out/qa-report.md, they are missing.', 'out/qa-report.md lacks the steps to reproduce; they were not written.', 'The summary in out/qa-report.md is empty.', 'Two failing tests are not mentioned in out/qa-report.md.', 'I could not find the failing test mentioned in out/qa-report.md.', 'The link at the end of out/qa-report.md does not exist.', 'The heading "Findings" in out/qa-report.md was not found by the checker.', 'The source file for the rounding bug was not found, see out/qa-report.md.', 'The shipping rule was not written to out/qa-report.md.'];
  for (const x of ten) { const out = fold(x, E); assert.ok(out.includes(x.slice(0, 40)), `${x} -> ${out}`); }
});
test('an "is empty" statement about a saved file needs the size: an empty saved file keeps it; a file with text drops it; a bare string list never drops it', () => {
  assert.match(dropRepeatedParagraphs(`Changed: a.\n\nChecked: b.\n\nLeft: out/qa-report.md is empty.\n\n${LAST}`, { nowExist: [{ p: 'out/qa-report.md', size: 0 }] }), /is empty/);
  assert.doesNotMatch(dropRepeatedParagraphs(`Changed: a.\n\nChecked: b.\n\nLeft: out/qa-report.md is empty.\n\n${LAST}`, { nowExist: [{ p: 'out/qa-report.md', size: 120 }] }), /is empty/);
  assert.match(fold('out/qa-report.md is empty.', E), /is empty/);
  assert.doesNotMatch(dropRepeatedParagraphs(`Changed: a.\n\nChecked: b.\n\nLeft: out/qa-report.md does not exist.\n\n${LAST}`, { nowExist: [{ p: 'out/qa-report.md', size: 0 }] }), /does not exist/);
});
test('dropped: a bare file name matches the saved file; so does an audit file', () => {
  assert.doesNotMatch(fold('qa-report.md is missing.', E), /missing/);
  assert.doesNotMatch(fold('out/audit.md was not found.', ['out/audit.md']), /not found/);
});
test('kept: another file is the one saved', () => {
  assert.match(fold('data/missing.csv does not exist.', E), /data\/missing\.csv does not exist/);
});
test('kept: nothing on the list (the file was written before the first report, or was deleted since)', () => {
  assert.match(fold('out/qa-report.md does not exist.', []), /out\/qa-report\.md does not exist/);
});
test('kept: no absence in the statement; another failure inside it; no file named', () => {
  assert.match(fold('out/qa-report.md still needs a review.', E), /still needs a review/);
  assert.match(fold('out/qa-report.md does not exist and 4 tests failed.', E), /4 tests failed/);
  assert.match(fold('the config could not be found.', E), /config could not be found/);
});
test('kept: a different file in the same folder was saved; a different folder with the same file name and a full path', () => {
  assert.match(fold('out/b.md was not created.', ['out/a.md']), /out\/b\.md/);
  assert.match(fold('docs/qa-report.md does not exist.', E), /docs\/qa-report\.md does not exist/);
});
test('kept: a failure stated in Checked: is not touched', () => {
  assert.match(fold('out/qa-report.md does not exist.', E, LAST, 'Checked: ran node --test; 4 tests failed.'), /4 tests failed/);
});
test('kept: the last group\'s own text is never touched', () => {
  const out = dropRepeatedParagraphs(`Changed: looked for it.\n\nChecked: looked.\n\nLeft: nothing.\n\nChanged: wrote it.\n\nChecked: looked.\n\nLeft: the file out/qa-report.md does not exist.`, { nowExist: E });
  assert.match(out, /does not exist/);
});
test('no list given: the fold works as before', () => {
  assert.match(dropRepeatedParagraphs(`Changed: looked for the report.\n\nChecked: looked at the folder.\n\nLeft: The file out/qa-report.md does not exist.\n\n${LAST}`), /does not exist/);
});

// the real chat: a scripted model (as in saved-once-0125)
async function chat(t, script, text, afterWrite) {
  const folder = await mkdtemp(join(tmpdir(), 'bunny-stale-')); t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'out'), { recursive: true });
  await writeFile(join(folder, 'package.json'), '{"name":"x","private":true,"type":"module"}');
  await writeFile(join(folder, 'CHANGES.md'), '# Week\nOnly the rounding changed.\n');
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw)); const step = script[seen.length - 1] ?? 'Checked.';
      if (afterWrite && seen.length === afterWrite.at) await afterWrite.fn(folder);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => server.close(r)));
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'stale' });
  const patch = (k, v) => fetch(`${base}/api/sessions/${session.id}/setting/${k}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: v }) });
  await patch('permissionMode', 'auto'); await patch('folder', folder);
  const sse = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  await sse.text();
  const stored = await fetch(`${base}/api/sessions/${session.id}`).then((r) => r.json());
  const final = [...(stored.messages ?? [])].reverse().find((m) => m.role === 'assistant' && m.kind !== 'tool_call' && typeof m.content === 'string' && m.content.trim());
  return { final: final?.content ?? '' };
}
const ASK = "Check that only the rounding changed this week. Tell me what you find in out/qa-report.md. Don't change anything else.";
const R1 = 'Changed: read CHANGES.md; only the rounding was altered.\n\nChecked: compared the note with the code, it matches.\n\nLeft: The file out/qa-report.md does not exist.';
const R2 = 'Changed: created out/qa-report.md with the findings.\nChecked: listed out/ and the file is there.';
const WRITE = { name: 'write_file', args: { path: 'out/qa-report.md', content: '# QA\n' } };

test('real chat: the file is saved after the nudge: the saved reply no longer says it does not exist', async (t) => {
  const { final } = await chat(t, [{ name: 'read_file', args: { path: 'CHANGES.md' } }, R1, WRITE, R2], ASK);
  assert.doesNotMatch(final, /does not exist/, final);
  assert.match(final, /created out\/qa-report\.md/);
});
test('real chat: the file is saved and then deleted before the reply is put together: the old sentence stays', async (t) => {
  const { final } = await chat(t, [{ name: 'read_file', args: { path: 'CHANGES.md' } }, R1, WRITE, R2], ASK, { at: 4, fn: (f) => unlink(join(f, 'out', 'qa-report.md')) });
  assert.match(final, /does not exist/, final);
});
test('kept: a sentence that already says what happened since ("was missing at the start and is now created"); text with nothing dropped is returned exactly (semicolons stay)', () => {
  assert.match(fold('out/qa-report.md was missing at the start and is now created.', E), /missing at the start/);
  assert.match(fold('The file out/qa-report.md was not found, so the requested report could not be located.', E), /could not be located/); // a consequence after the absence phrase: not widened
  assert.match(fold('ran node --test; 4 tests failed; out/qa-report.md is listed.', E), /ran node --test; 4 tests failed; out\/qa-report\.md is listed\./);
  assert.match(fold('I will write out/qa-report.md with a section on the missing file.', E), /section on the missing file/);
});
