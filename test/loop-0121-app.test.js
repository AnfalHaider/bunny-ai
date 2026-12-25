/**
 * v0.1.21 L1 (harness) through a whole reply: scripted provider, invented profile. No tools when asked for none; the checklist ticks without update_tasks;
 * a second identical read is told so; one summary. No real model, no network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isCheckCommand, statesNotChecked, toolErrorText, isToolFailure, declinedText } from '../src/server/chat.js';
import { cleanTasks } from '../src/server/agentTools.js';
import { workRecord, statedRules } from '../src/server/workRecord.js';
import { createSessionStore } from '../src/server/sessions.js';
import { createWorkspace } from '../src/server/workspace.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };

/** A chat against a scripted provider. `messages` are sent one after the other; each reply follows its own script (tool calls or text). */
async function chat(t, { mode = 'auto', workMode = 'code', folder = true, deny = false, appOptions = {}, settings = null, scripts }) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-rt3-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = [];
  let turn = 0;
  const queue = scripts.map((s) => [...s]);
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw);
      seen.push(body);
      const script = queue[Math.min(turn, queue.length - 1)];
      const step = script.shift() ?? 'Finished. All the steps are done.';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step }
        : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base, app } = await startApp(t, { fake: false, ...appOptions });
  if (settings) await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify(settings) });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'RT3' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', mode);
  if (folder) await patch('folder', dir);
  const caps = { count: 0 };
  const send = async (content, { answer = false } = {}) => {
    const before = seen.length;
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode }) });
    // read the stream; a question card is answered when asked to
    let buf = '';
    const dec = new TextDecoder();
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        if (/^event: capability/m.test(frame)) caps.count += 1;
        if (deny && /^event: permission/m.test(frame)) {
          const card = JSON.parse(/^data: (.*)$/m.exec(frame)[1]);
          await fetch(`${base}/api/sessions/${session.id}/permission/${card.id}`, { method: 'POST', headers: j, body: JSON.stringify({ allowed: false }) });
        }
        if (answer && /^event: question/m.test(frame)) {
          const card = JSON.parse(/^data: (.*)$/m.exec(frame)[1]);
          await fetch(`${base}/api/sessions/${session.id}/question/${card.id}`, { method: 'POST', headers: j, body: JSON.stringify({ text: 'go ahead' }) });
        }
      }
    }
    turn += 1;
    return seen.slice(before);
  };
  const saved = async () => (await (await fetch(`${base}/api/sessions/${session.id}`)).json());
  return { send, saved, seen, patch, app, dir, base, sessionId: session.id, caps };
}

const systemText = (body) => body.messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
const toolTexts = (requests) => requests.flatMap((b) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content)));
const hasTools = (body) => Array.isArray(body.tools) && body.tools.length > 0;
const plan = (...texts) => ({ name: 'update_tasks', args: { tasks: texts.map((text, i) => ({ text, state: i === 0 ? 'doing' : 'todo' })) } });

test('L1 item 3: "do not use any tools" sends no tools, carries no open steps and nudges nothing', async (t) => {
  const c = await chat(t, { scripts: [['Hello! The repo has a few files.']] });
  const seen = await c.send('Do not use any tools. Just answer in one line: what is a repo?');
  assert.equal(seen.length, 1, 'one request, no nudge');
  assert.equal(hasTools(seen[0]), false, 'no tools were sent');
  assert.doesNotMatch(systemText(seen[0]), /earlier task list/i);
});

test('L1 item 3: after a job with open steps, a "no tools" message is not pulled back to them', async (t) => {
  const c = await chat(t, { scripts: [[plan('Read a.md', 'Write b.md', 'Run c'), 'I will stop here for now.'], ['A repo is a folder under version control.']] });
  await c.send('Read a.md, write b.md and run c.');
  const seen = await c.send("Don't use tools. Just say: what is a repo?");
  assert.equal(hasTools(seen[0]), false);
  assert.doesNotMatch(JSON.stringify(seen[0].messages), /Your own earlier notes|earlier task list/);
  assert.equal(seen.length, 1);
});

test('L1 item 1: a model that never ticks its plan still gets a true checklist, no carry-on nudge and no false "not done" note', async (t) => {
  const c = await chat(t, { scripts: [[
    plan('Read notes.md', 'Write a short spec in out/spec.md'),
    { name: 'read_file', args: { path: 'notes.md' } },
    { name: 'write_file', args: { path: 'out/spec.md', content: '# Spec\nIt works.' } },
    'Changed: out/spec.md.\nChecked: nothing to run.\nLeft: nothing.',
  ]] });
  await writeFile(join(c.dir, 'notes.md'), 'The notes: build a spec.');
  const seen = await c.send('Read notes.md and write a short spec in out/spec.md.');
  const all = JSON.stringify(seen.map((b) => b.messages));
  assert.doesNotMatch(all, /task list still has|Carry on with the first open step|Before you finish, these from the request/, 'nothing was nudged');
  const reply = (await c.saved()).messages.filter((m) => m.role === 'assistant').at(-1);
  assert.doesNotMatch(reply.content, /Bunny's check/, 'no false note');
  assert.deepEqual((reply.tasks ?? []).map((x) => x.done), [true, true], 'both steps ticked from the record');
});

test('L1 item 4: the second identical read returns the text plus "unchanged since you read it" and the next step', async (t) => {
  const c = await chat(t, { scripts: [[
    plan('Read notes.md', 'Write out/a.md'),
    { name: 'read_file', args: { path: 'notes.md' } },
    { name: 'read_file', args: { path: 'notes.md' } },
    'Done reading.',
  ]] });
  await writeFile(join(c.dir, 'notes.md'), 'some notes here');
  const seen = await c.send('Read notes.md then write out/a.md.');
  const all = toolTexts([seen.at(-1)]).filter((x) => /notes\.md|some notes here/.test(x));
  assert.equal(all.length, 2);
  assert.match(all[0], /some notes here/);
  assert.doesNotMatch(all[0], /unchanged since you read it/i);
  assert.doesNotMatch(all[1], /some notes here/, 'L5: the second identical read is not sent again');
  assert.match(all[1], /notes\.md is unchanged since you read it/);
  assert.doesNotMatch(all[1], /Your next step/, 'v0.1.23 A1: the open step is not named to the model');
});

test('L4: computer use asked for to look at pictures in the folder: no card, the model is told read_file and the path', async (t) => {
  const c = await chat(t, { scripts: [[
    { name: 'request_capability', args: { capability: 'computer_use', reason: 'I need to look at the chat screenshots' } },
    'Done.',
  ]] });
  await writeFile(join(c.dir, 'chat-1.png'), 'not really a png'); await writeFile(join(c.dir, 'chat-2.png'), 'not really a png');
  const seen = await c.send('Look at the chat screenshots in the work folder and write a timeline.');
  assert.equal(c.caps.count, 0, 'no card was shown');
  const told = toolTexts([seen.at(-1)]).join('\n');
  assert.match(told, /read_file/);
  assert.match(told, /chat-1\.png/);
});

test('L4: a reply that says the pictures cannot be read, with read_file never tried, is sent back once naming the file', async (t) => {
  const c = await chat(t, { scripts: [[
    'The pictures cannot be read without computer use. Please type out chat-1.png for me.',
    { name: 'read_file', args: { path: 'chat-1.png' } },
    'I read it.',
  ]] });
  await writeFile(join(c.dir, 'chat-1.png'), 'not really a png');
  const seen = await c.send('Look at the screenshots in the folder.');
  const all = JSON.stringify(seen.map((b) => b.messages));
  assert.match(all, /read_file has not been tried on .{0,6}chat-1\.png/);
  assert.equal((all.match(/read_file has not been tried/g) ?? []).length >= 1, true);
});
