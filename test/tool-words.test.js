// With a deny rule on a tool, nothing Bunny sends the model names it; with no rule, the words are as before. Invented folder, scripted provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CANNOT_RUN, dontAskToRun, fitToTools, NAMED_TOOLS } from '../src/server/toolWords.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };

async function firstRequests(t, { deny = [], mode = 'auto', workMode = 'code', folder = true, script = ['Done.'] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-words-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = []; const queue = [...script];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? 'Done.\nNot checked: nothing to run.';
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  if (deny.length) await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: deny.map((pattern) => ({ kind: 'tool', effect: 'deny', pattern })) }) });
  const { body: session } = await post(base, '/api/sessions', { title: 'words' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', mode);
  if (folder) await patch('folder', dir);
  await (await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'Add a line to notes.md', providerId: 'openai', model: 'gpt-4o', workMode }) })).text();
  return seen;
}
// what Bunny itself says: the system messages, its own later user messages (nudges) and its tool answers. Not the tool definitions.
const said = (requests) => requests.flatMap((b) => b.messages.filter((m, i) => m.role === 'system' || m.role === 'tool' || (m.role === 'user' && i > b.messages.findIndex((x) => x.role === 'user'))).map((m) => String(m.content))).join('\n');

test('with no rule, the words are as before', async (t) => {
  const text = 'You run commands yourself with run_command. When unclear, ask with ask_user.';
  assert.equal(fitToTools(text, new Set()), text);
  const all = said(await firstRequests(t));
  assert.match(all, /You run commands yourself with run_command \(or start_process for anything that keeps running\): never ask the person to run a command\./);
  assert.match(all, /call check_environment once\./);
  assert.match(all, /ask with ask_user \(offer choices when you can\) instead of guessing/);
  assert.doesNotMatch(all, /You cannot run commands in this chat/);
});

for (const tool of NAMED_TOOLS) {
  test(`with ${tool} denied, no instruction or reminder names it`, async (t) => {
    for (const where of [{}, { workMode: 'chat', folder: false }, { mode: 'plan' }, { folder: false }]) {
      const requests = await firstRequests(t, { deny: [tool], ...where });
      const all = said(requests); const at = all.search(new RegExp(`\\b${tool}\\b`));
      assert.equal(at < 0 ? '' : all.slice(Math.max(0, at - 250), at + 80), '', JSON.stringify(where));
    }
  });
}

test('with both ways to run denied the model is told to check by reading, after an edit too', async (t) => {
  const requests = await firstRequests(t, { deny: ['run_command', 'start_process'], script: [{ name: 'write_file', args: { path: 'a.js', content: 'const a = 1;\n' } }, 'Done.', 'Done.\nNot checked: cannot run.'] });
  const all = said(requests);
  assert.match(all, /You cannot run commands in this chat\. Check by reading the files/);
  assert.doesNotMatch(all, /Run the project's check now \(its tests, build/);
});

test('with only run_command denied the model is told to use start_process', async (t) => {
  const all = said(await firstRequests(t, { deny: ['run_command'] }));
  assert.match(all, /You run commands yourself with start_process: never ask/);
  assert.doesNotMatch(all, /You cannot run commands/);
});

test('the answer to "please run this" is never empty and never names a denied tool', () => {
  const tools = ['run_command', 'start_process', 'request_capability'];
  for (let set = 0; set < 8; set += 1) {
    const denied = new Set(tools.filter((_, i) => set & (1 << i)));
    for (const where of [{ folder: true, plan: false }, { folder: true, plan: true }, { folder: false, plan: false }]) {
      const text = dontAskToRun(where, denied);
      assert.ok(text.length > 30, `${[...denied]} ${JSON.stringify(where)}`);
      for (const name of denied) assert.ok(!text.includes(name), `${name} in: ${text}`);
    }
  }
  assert.equal(dontAskToRun({ folder: true, plan: false }, new Set()), 'Do not ask the person to run commands: you have run_command and start_process, so run them yourself.');
  assert.equal(dontAskToRun({ folder: true, plan: false }, new Set(['run_command', 'start_process'])), CANNOT_RUN);
});

test('without request_capability, "do not work around it" stays', () => {
  const usual = 'When you need something you do not have, do not work around it: call request_capability so the person can give it to you (code_mode for files, commands and programs; computer_use to control this computer; new_tool for anything else) straight away, without asking in words first. Next.';
  assert.equal(fitToTools(usual, new Set(['request_capability'])), 'When you need something you do not have, do not work around it. Next.');
});

test('a sentence is dropped whole and the line breaks stay', () => {
  assert.equal(fitToTools('One. Call ask_user now (it waits). Two.\nThree.', new Set(['ask_user'])), 'One. Two.\nThree.');
});
