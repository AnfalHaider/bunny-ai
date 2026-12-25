/**
 * v0.1.20 (a live run): "Save the report and data in out" ended with a Document artifact, no file in `out`, and a summary that said "Left: Nothing".
 * The request's named folders and files are read from the person's words, and the end of the reply is checked against the disk.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { namedOutputs, missingOutputs, safeRelative } from '../src/server/namedOutputs.js';
import { SAVE_WHERE_ASKED_RULE } from '../src/server/screenSafety.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };

test('namedOutputs reads the folders and files the person said to save in, and only those', () => {
  assert.deepEqual(namedOutputs('go through all the pages, read the last 3 posts, make an analytics report. Save the report and data in out').folders, ['out']);
  const both = namedOutputs('save it to the folder reports/q4 as summary.md');
  assert.deepEqual(both.folders, ['reports/q4']); assert.deepEqual(both.files, ['summary.md']); assert.deepEqual(both.sure, ['reports/q4']);
  assert.deepEqual(namedOutputs('write the data into out/data.csv').files, ['out/data.csv']);
  assert.deepEqual(namedOutputs('export it as report.docx').files, ['report.docx']);
  for (const none of ['put the notes in memory', 'tell me in a short plain sentence', 'save it in this chat', 'what is in the folder?', 'save it in C:\\Users\\me\\out', 'save it in ../outside', 'save it to https://example.com/x']) {
    const n = namedOutputs(none); assert.deepEqual([n.folders, n.files], [[], []], none);
  }
  assert.equal(safeRelative('..\\x'), null); assert.equal(safeRelative('/etc/x'), null); assert.equal(safeRelative('out/'), 'out'); assert.equal(safeRelative('./out'), 'out');
});

test('missingOutputs: a named folder with no file in it, a missing file; present ones are not missing; a folder that is only a guess is not a demand', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-named-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  await mkdir(join(dir, 'out'));
  assert.deepEqual(missingOutputs(dir, namedOutputs('Save the report and data in out')), ['out/ (no file in it)']);
  await writeFile(join(dir, 'out', 'report.md'), 'x');
  assert.deepEqual(missingOutputs(dir, namedOutputs('Save the report and data in out')), []);
  assert.deepEqual(missingOutputs(dir, namedOutputs('save it as findings.csv')), ['findings.csv']);
  assert.deepEqual(missingOutputs(dir, namedOutputs('save it in the project')), [], 'not a folder here and not called one');
  assert.deepEqual(missingOutputs(dir, namedOutputs('save it in the folder results')), ['results/ (no file in it)'], 'called a folder: it should exist with a file');
  assert.deepEqual(missingOutputs(null, namedOutputs('save it in out')), []);
});

async function chat(t, { files = {}, folders = ['out'], scripts }) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-named-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const f of folders) await mkdir(join(dir, f), { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  const seen = []; const queue = [...scripts];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? 'Finished. All the steps are done.';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'named' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', 'auto'); await patch('folder', dir);
  const send = async (content) => { const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) }); await res.text(); };
  return { send, seen, dir };
}
const sentText = (body) => JSON.stringify(body.messages);

test('"Save the report and data in out", and the reply ends with no file in out: the reply is sent back once with what is missing, and the files are then written', async (t) => {
  const c = await chat(t, { scripts: ['I made a Document in the chat with the report. Left: Nothing.', { name: 'write_file', args: { path: 'out/report.md', content: '# Report' } }, { name: 'write_file', args: { path: 'out/data.csv', content: 'a,b' } }, 'Saved out/report.md and out/data.csv. Left: the c3 comments (sign-in).'] });
  await c.send('make an analytics report of the pages. Save the report and data in out');
  assert.match(sentText(c.seen[1]), /these are not there: out\/ \(no file in it\)/, 'the second request carries what is missing');
  assert.match(sentText(c.seen[1]), /never instead of the files/);
  assert.match(sentText(c.seen[1]), /do not write \\"Nothing\\"/);
  assert.equal(existsSync(join(c.dir, 'out', 'report.md')), true);
  assert.equal(await readFile(join(c.dir, 'out', 'data.csv'), 'utf8'), 'a,b');
});

test('the files are there: no demand is made, one request only', async (t) => {
  const c = await chat(t, { files: { 'out/report.md': '# Report', 'out/data.csv': 'a,b' }, scripts: ['Saved out/report.md and out/data.csv. Left: Nothing.'] });
  await c.send('Save the report and data in out');
  assert.ok(!c.seen.some((b) => /these are not there/.test(sentText(b))), 'no demand about missing files is made'); // (a change was ordered and nothing was written: the general reminder may still ask once)
});

test('the demand is made once: a reply that still saves nothing is not sent back again', async (t) => {
  const c = await chat(t, { scripts: ['No files. Left: Nothing.', 'Still none. Left: Nothing.', 'Still none.'] });
  await c.send('Save the report in out');
  assert.equal(c.seen.length, 2, 'one nudge, then the reply stands');
});

test('the model is told in its rules to write real files where it was told to', () => {
  assert.match(SAVE_WHERE_ASKED_RULE, /write real files there/);
  assert.match(SAVE_WHERE_ASKED_RULE, /never the replacement/);
  assert.match(SAVE_WHERE_ASKED_RULE, /never write "Nothing" unless every named file exists/);
});

// v0.1.20: a chat stopped with the Stop button kept the "Working" badge in the sidebar: the run sends one more step or word after the connection closed, and that put "working" back with nobody to clear it
test('after Stop the sidebar no longer says Working, even when the run sends one more thing afterwards', async (t) => {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(1);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Starting. ' } }] })}\n\n`);
      setTimeout(() => { try { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'and more words after the stop.' } }] })}\n\ndata: [DONE]\n\n`); res.end(); } catch { /* gone */ } }, 600);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'stop' });
  const statusOf = async () => (await (await fetch(`${base}/api/sessions`)).json()).find((s) => s.id === session.id)?.replyStatus;
  const controller = new AbortController();
  const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, signal: controller.signal, body: JSON.stringify({ content: 'write something long', providerId: 'openai', model: 'gpt-4o', workMode: 'chat' }) });
  const reader = res.body.getReader();
  await reader.read(); // the first bytes of the reply arrived
  assert.equal(await statusOf(), 'working', 'while it runs the sidebar says Working');
  controller.abort(); // Stop
  await reader.read().catch(() => {});
  await new Promise((r) => setTimeout(r, 1500)); // the run has ended by now
  assert.notEqual(await statusOf(), 'working', 'no Working badge is left behind');
});

// v0.1.20: the closing summary was printed twice (once before a nudge, once after)
import { dropRepeatedParagraphs } from '../src/server/repeatedText.js';
test('dropRepeatedParagraphs keeps a long paragraph once, at its last place; short lines, fences and unique text are untouched', () => {
  const summary = 'Changed: wrote out/report.md and out/data.csv with every comment read from the two official pages, and checked the rows against the counters.';
  const text = `Working on it.\n\n${summary}\n\nSaved the files now.\n\n${summary}`;
  const out = dropRepeatedParagraphs(text);
  assert.equal(out.split('Changed: wrote out/report.md').length - 1, 1);
  assert.ok(out.indexOf('Saved the files now.') < out.indexOf('Changed: wrote'), 'the later copy stays');
  assert.equal(dropRepeatedParagraphs('Done.\n\nDone.'), 'Done.\n\nDone.', 'short paragraphs are left alone');
  const fence = '```\n' + 'x'.repeat(100) + '\n```';
  assert.equal(dropRepeatedParagraphs(`${fence}\n\n${fence}`), `${fence}\n\n${fence}`);
  assert.equal(dropRepeatedParagraphs('one paragraph only'), 'one paragraph only');
  assert.equal(dropRepeatedParagraphs(''), '');
});

test('a nudged reply that writes its summary again is saved with the summary once', async (t) => {
  const summary = 'Changed: wrote the report with every comment read from the two official pages, saved in the work folder.';
  const c = await chat(t, { scripts: [`${summary}\n\nLeft: Nothing.`, { name: 'write_file', args: { path: 'out/report.md', content: '# R' } }, `${summary}\n\nLeft: the c3 comments.`] });
  await c.send('Save the report in out');
  const nudge = c.seen[1].messages.at(-1).content;
  assert.match(nudge, /do not write them or your summary again/);
});
