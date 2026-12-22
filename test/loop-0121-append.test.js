/**
 * v0.1.21 L5: "add one line to log.md" made a model read log.md 13 to 18 times: Bunny had write_file (whole file) and edit_file (exact snippet) and nothing that adds a line.
 * append_file adds text at the end, the start, or after a line or heading; and a repeated identical read says it is unchanged and names the tool that does the job.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace, workspaceToolDefinitions, TOOL_RISK } from '../src/server/workspace.js';
import { afterTool, forgetReads } from '../src/server/harness/afterTool.js';
import { startApp, post } from './helpers.js';

async function ws(t, files = {}, opts = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-l5-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [n, c] of Object.entries(files)) await writeFile(join(dir, n), c);
  return { dir, w: createWorkspace(dir, opts) };
}
const rd = (dir, n) => readFile(join(dir, n), 'utf8');

test('append_file: at the end keeps the final newline as it was', async (t) => {
  const { w, dir } = await ws(t, { 'a.md': 'a\nb\n', 'n.md': 'a\nb' });
  const r = await w.run('append_file', { path: 'a.md', text: 'c' });
  assert.equal(await rd(dir, 'a.md'), 'a\nb\nc\n');
  assert.match(r, /Added 1 line to a\.md/);
  await w.run('append_file', { path: 'n.md', text: 'c\nd' });
  assert.equal(await rd(dir, 'n.md'), 'a\nb\nc\nd');
});

test('append_file: at the start, and after a heading or a line (newest on top)', async (t) => {
  const { w, dir } = await ws(t, { 'log.md': '# Log\n- old\n', 's.md': 'a\nb\n' });
  await w.run('append_file', { path: 's.md', text: 'z', where: 'start' });
  assert.equal(await rd(dir, 's.md'), 'z\na\nb\n');
  await w.run('append_file', { path: 'log.md', text: '- new', where: 'after', after: '# Log' });
  assert.equal(await rd(dir, 'log.md'), '# Log\n- new\n- old\n');
  await assert.rejects(w.run('append_file', { path: 'log.md', text: 'x', where: 'after', after: '## Nope' }), /No line is exactly .* in log\.md/);
  await writeFile(join(dir, 'dup.md'), '- x\n- x\n');
  await assert.rejects(w.run('append_file', { path: 'dup.md', text: 'y', where: 'after', after: '- x' }), /more than one line/);
  await assert.rejects(w.run('append_file', { path: 'log.md', text: 'x', where: 'after' }), /after/);
});

test('append_file: the file\'s own newline style is kept', async (t) => {
  const { w, dir } = await ws(t, { 'c.txt': 'a\r\nb\r\n' });
  await w.run('append_file', { path: 'c.txt', text: 'c\nd' });
  assert.equal(await rd(dir, 'c.txt'), 'a\r\nb\r\nc\r\nd\r\n');
});

test('append_file: refuses a file that is not there, goes through the checkpoint and the write limit like edit_file', async (t) => {
  const seen = [];
  const { w, dir } = await ws(t, { 'a.md': 'a\n', 'keep.md': 'k\n' }, { beforeWrite: async (abs) => { seen.push(abs); }, writeLimit: (_canon, rel) => (rel === 'keep.md' ? 'The person said not to change keep.md.' : null) });
  await assert.rejects(w.run('append_file', { path: 'nope.md', text: 'x' }), /does not exist.*write_file/s);
  await w.run('append_file', { path: 'a.md', text: 'b' });
  assert.equal(seen.length, 1);
  await assert.rejects(w.run('append_file', { path: 'keep.md', text: 'x' }), /not to change keep\.md/);
  assert.equal(await rd(dir, 'keep.md'), 'k\n');
  await assert.rejects(w.run('append_file', { path: '../x.md', text: 'x' }), /outside/);
});

test('append_file is an edit tool with a definition', () => {
  assert.equal(TOOL_RISK.append_file, 'edit');
  const d = workspaceToolDefinitions().find((x) => x.function.name === 'append_file');
  assert.ok(d);
  assert.match(d.function.description, /add|append/i);
  assert.deepEqual(d.function.parameters.required, ['path', 'text']);
  assert.equal(workspaceToolDefinitions(['read']).some((x) => x.function.name === 'append_file'), false, 'not offered in Plan mode');
});

test('repeats: from the second identical read the content is not sent again; the file is said to be unchanged and the tool that does the job is named', () => {
  const ctx = { chatId: 'c-l5', root: null, typed: ['Add one line to log.md saying the brief is done.'], state: { tasks: [{ text: 'Add one line to log.md', done: false, state: 'doing' }] } };
  assert.equal(afterTool(ctx, 'read_file', { path: 'log.md' }, '1: # Log\n2: - old'), undefined, 'the first read is plain');
  const second = afterTool(ctx, 'read_file', { path: 'log.md' }, '1: # Log\n2: - old');
  assert.equal(typeof second, 'object');
  assert.match(second.replace, /log\.md is unchanged since you read it/);
  assert.match(second.replace, /append_file/);
  assert.doesNotMatch(second.replace, /- old/);
  assert.match(afterTool(ctx, 'read_file', { path: 'log.md' }, '1: # Log\n2: - old').replace, /append_file/, 'and again after "Keep going"');
  assert.equal(afterTool(ctx, 'read_file', { path: 'log.md' }, '1: # Log\n2: - old\n3: - new'), undefined, 'a changed file is read as normal');
});

test('repeats: after compaction a reread gives the content as normal; a step that is an edit names edit_file', () => {
  const ctx = { chatId: 'c-l5b', root: null, typed: ['Fix the typo in notes.md'], state: { tasks: [{ text: 'Fix the typo in notes.md', done: false, state: 'doing' }] } };
  afterTool(ctx, 'read_file', { path: 'notes.md' }, '1: teh');
  assert.match(afterTool(ctx, 'read_file', { path: 'notes.md' }, '1: teh').replace, /edit_file/);
  forgetReads(ctx);
  assert.equal(afterTool(ctx, 'read_file', { path: 'notes.md' }, '1: teh'), undefined);
});

// ---- through a whole reply ----
const j = { 'content-type': 'application/json' };
async function chat(t, scripts, { mode = 'auto' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-l5-app-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = []; const cards = []; const questions = [];
  const queue = [...scripts];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? 'Done.';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'L5' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', mode); await patch('folder', dir);
  const send = async (content) => {
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
    let buf = ''; const dec = new TextDecoder();
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        if (/^event: permission/m.test(frame)) { const c = JSON.parse(/^data: (.*)$/m.exec(frame)[1]); cards.push(c); await fetch(`${base}/api/sessions/${session.id}/permission/${c.id}`, { method: 'POST', headers: j, body: JSON.stringify({ allowed: true }) }); }
        if (/^event: question/m.test(frame)) { const c = JSON.parse(/^data: (.*)$/m.exec(frame)[1]); questions.push(c); await fetch(`${base}/api/sessions/${session.id}/question/${c.id}`, { method: 'POST', headers: j, body: JSON.stringify({ choices: ['Keep going'] }) }); }
      }
    }
  };
  return { dir, seen, cards, questions, send };
}
const toolMsgs = (body) => body.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));

test('whole reply: the permission card for append_file shows exactly the added lines, and the file gets them', async (t) => {
  const c = await chat(t, [{ name: 'append_file', args: { path: 'log.md', text: '- brief written\n- checked' } }, 'Added it.'], { mode: 'ask' });
  await writeFile(join(c.dir, 'log.md'), '# Log\n');
  await c.send('Add one line to log.md saying the brief is done.');
  assert.equal(await rd(c.dir, 'log.md'), '# Log\n- brief written\n- checked\n');
  const card = c.cards.find((x) => /log\.md/.test(JSON.stringify(x)));
  assert.ok(card, 'a card was asked');
  assert.match(card.detail, /\+ - brief written/);
  assert.match(card.detail, /\+ - checked/);
  assert.match(card.detail, /end/i);
});

test('whole reply: the same read again and again gets "unchanged" and the tool, never the plain text; the card says what it is stuck on', async (t) => {
  const read = { name: 'read_file', args: { path: 'log.md' } };
  const c = await chat(t, [read, read, read, read, 'Stopping.']);
  await writeFile(join(c.dir, 'log.md'), '# Log\n- UNIQUE-OLD-LINE\n');
  await c.send('Add one line to log.md saying the brief is done.');
  const last = c.seen.at(-1);
  const results = toolMsgs(last);
  assert.match(results[0], /UNIQUE-OLD-LINE/);
  for (const r of results.slice(1)) { assert.doesNotMatch(r, /UNIQUE-OLD-LINE/); assert.match(r, /log\.md is unchanged since you read it/); assert.match(r, /append_file/); }
  const q = c.questions.find((x) => /same step/.test(x.question));
  assert.ok(q, 'the repeat card was asked');
  assert.match(q.question, /reading log\.md/);
  assert.doesNotMatch(q.question, /\(read_file\)/);
});

// ---- Tech Lead's T1 / T2: tidy first, and its note reaches the model ----
test('T1: when a write was settled, the model hears it in the tool result', async (t) => {
  const c = await chat(t, [{ name: 'read_file', args: { path: 'other.txt' } }, { name: 'write_file', args: { path: 'keys.yml', content: '1: Not found\n2: Denied\n3: Timed out\n' } }, 'Done.']);
  await writeFile(join(c.dir, 'other.txt'), 'something here\nand more\n');
  await c.send('Make a YAML map keys.yml of error names.');
  assert.equal(await rd(c.dir, 'keys.yml'), '1: Not found\n2: Denied\n3: Timed out\n');
  const result = toolMsgs(c.seen.at(-1)).at(-1);
  assert.match(result, /this text has line numbers like a read; if they came from one, write it again without them/);
});

test('T2: the card, the checks and "Allow for this task" see the settled text, not the numbered text', async (t) => {
  const c = await chat(t, [{ name: 'read_file', args: { path: 'notes.txt' } }, { name: 'write_file', args: { path: 'notes.txt', content: '1: alpha beta\n2: gamma delta\n' } }, 'Done.'], { mode: 'ask' });
  await writeFile(join(c.dir, 'notes.txt'), 'alpha beta\ngamma delta\n');
  await c.send('Rewrite notes.txt the same.');
  const card = c.cards.find((x) => /^Write notes\.txt/.test(x.title ?? ''));
  assert.ok(card, `the write card was shown: ${JSON.stringify(c.cards).slice(0, 300)}`);
  assert.doesNotMatch(card.detail, /1: alpha/, 'the card shows what will be saved: no numbers');
  assert.equal(await rd(c.dir, 'notes.txt'), 'alpha beta\ngamma delta\n');
});

// ---- Tech Lead's L5 fixes A to D ----
test('A: reads are remembered per agent: a helper\'s read is not "shown above" to the main model, nor the reverse; start_line/end_line are part of the read', () => {
  const ctx = { chatId: 'c-l5a', root: null, typed: ['Add a line to log.md'], state: { tasks: [{ text: 'Add a line to log.md', done: false, state: 'doing' }] } };
  const text = '1: # Log\n2: - old';
  assert.equal(afterTool(ctx, 'read_file', { path: 'log.md' }, text, 'helper-1'), undefined);
  assert.equal(afterTool(ctx, 'read_file', { path: 'log.md' }, text, 'main'), undefined, 'the main model has not seen it');
  assert.equal(typeof afterTool(ctx, 'read_file', { path: 'log.md' }, text, 'main'), 'object');
  assert.equal(typeof afterTool(ctx, 'read_file', { path: 'log.md' }, text, 'helper-1'), 'object');
  assert.equal(afterTool(ctx, 'read_file', { path: 'log.md', start_line: 1, end_line: 2 }, text, 'main'), undefined, 'a different range is a different read');
  forgetReads(ctx, 'helper-1');
  assert.equal(afterTool(ctx, 'read_file', { path: 'log.md' }, text, 'helper-1'), undefined, 'the helper\'s conversation was cut');
  assert.equal(typeof afterTool(ctx, 'read_file', { path: 'log.md' }, text, 'main'), 'object', 'the main record stays');
});

test('B: append_file after a line is exact: "## Log" never lands under "## Logging notes"; the near lines are named', async (t) => {
  const { w, dir } = await ws(t, { 'n.md': '## Logging notes\n- x\n', 'o.md': '# Log\n- a\n' });
  await assert.rejects(w.run('append_file', { path: 'n.md', text: '- y', where: 'after', after: '## Log' }), /Logging notes/);
  assert.equal(await rd(dir, 'n.md'), '## Logging notes\n- x\n');
  await w.run('append_file', { path: 'o.md', text: '- b', where: 'after', after: '  # Log  ' });
  assert.equal(await rd(dir, 'o.md'), '# Log\n- b\n- a\n', 'a line is matched ignoring spaces at its ends');
});

test('B: a file with mixed line endings keeps every other line exactly as it was; the start goes after a byte-order mark; "1 line"', async (t) => {
  const { w, dir } = await ws(t, { 'm.txt': 'one\r\ntwo\nthree\r\nfour\n', 'b.txt': '\uFEFFfirst\nsecond\n' });
  const r = await w.run('append_file', { path: 'm.txt', text: 'added', where: 'after', after: 'two' });
  assert.equal(await rd(dir, 'm.txt'), 'one\r\ntwo\nadded\nthree\r\nfour\n', 'inserted with the matched line\'s own ending; nothing else rewritten');
  assert.match(r, /Added 1 line to/);
  assert.doesNotMatch(r, /1 lines/);
  await w.run('append_file', { path: 'b.txt', text: 'zero', where: 'start' });
  assert.equal(await rd(dir, 'b.txt'), '\uFEFFzero\nfirst\nsecond\n');
});

test('C: the repeat note names no write tool when the words check or ask; log/note/record count as adding only first in a clause', () => {
  const mk = (typed, step, id) => ({ chatId: id, root: null, typed: [typed], state: { tasks: [{ text: step, done: false, state: 'doing' }] } });
  const note = (ctx) => { afterTool(ctx, 'read_file', { path: 'x.md' }, '1: a'); return afterTool(ctx, 'read_file', { path: 'x.md' }, '1: a').replace; };
  for (const [typed, step] of [['Check that x.md has the heading', 'Check x.md'], ['Make sure the file is right', 'Verify x.md'], ['See if x.md is there', 'See if x.md has a title'], ['Is there a log entry in x.md?', 'Confirm x.md'], ['Does x.md mention the date?', 'Read x.md']]) {
    const n = note(mk(typed, step, `c-c-${step}`));
    assert.doesNotMatch(n, /append_file|edit_file|write_file/, `${typed} / ${step}`);
  }
  assert.match(note(mk('Log that the brief is done in x.md', 'Log that the brief is done', 'c-c1')), /append_file/, 'log first in a clause: adding');
  assert.match(note(mk('Add a line to x.md', 'Add a line', 'c-c2')), /append_file/);
  assert.doesNotMatch(note(mk('Read the change log in x.md', 'Read x.md', 'c-c3')), /append_file/, '"log" inside a clause is not adding');
});

test('D: append_file is named where the other file-changing tools are', async () => {
  const { describeToolCall: describeTool } = await import('../src/server/workspace.js');
  assert.match(describeTool('append_file', { path: 'log.md' }), /^Add to log\.md/);
  const cap = await import('../src/server/capabilityHelp.js');
  assert.match(cap.stillCan(['read_file', 'append_file', 'edit_file']), /append_file/);
  const chatSrc = await readFile(new URL('../src/server/chat.js', import.meta.url), 'utf8');
  assert.match(chatSrc, /append_file/);
  const wsSrc = await readFile(new URL('../src/server/workspace.js', import.meta.url), 'utf8');
  assert.match(wsSrc.split('\n').slice(0, 12).join('\n'), /append_file/);
  const prSrc = await readFile(new URL('../src/server/permissionRules.js', import.meta.url), 'utf8');
  assert.match(prSrc.split('\n').slice(0, 20).join('\n'), /append_file/);
});

test('N3 (Security): append_file has edit_file\'s size cap, on the added text and on the resulting file, with a plain refusal and nothing changed', async (t) => {
  const { w, dir } = await ws(t, { 'a.txt': 'x\n', 'big.txt': 'y'.repeat(19_999_990) });
  await assert.rejects(w.run('append_file', { path: 'a.txt', text: 'z'.repeat(20_000_001) }), /past the 20 MB limit\. Nothing was changed/);
  await assert.rejects(w.run('append_file', { path: 'big.txt', text: 'z'.repeat(100) }), /past the 20 MB limit\. Nothing was changed/);
  assert.equal(await rd(dir, 'a.txt'), 'x\n');
  assert.equal((await rd(dir, 'big.txt')).length, 19_999_990);
});
