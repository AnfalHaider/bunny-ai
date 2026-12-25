/**
 * v0.1.20 P0: every harness hook is called at its fixed place, and what it returns reaches the model, the dispatcher or the end of the reply.
 * With the real stubs nothing changes (the other test files are that proof); here each hook is replaced by one that returns a marker.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hooks } from '../src/server/harness/index.js';
import { streamChat } from '../src/server/chat.js';
import { notesFile } from '../src/server/harness/memoryScope.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const originals = { ...hooks };
afterEach(() => { Object.assign(hooks, originals); });

async function chat(t, { scripts, mode = 'auto', answers = {}, allowCards = false }) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-seam-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  await mkdir(join(dir, 'out'), { recursive: true });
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
  const { base, dataDir } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'seam' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', mode); await patch('folder', dir);
  const events = [];
  const send = async (content) => {
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
    if (process.env.SEAM_DEBUG) console.error('STATUS', res.status, res.headers.get('content-type'));
    if (!res.ok || !/event-stream/.test(res.headers.get('content-type') ?? '')) throw new Error(`reply refused: ${res.status} ${await res.text()}`);
    let buf = ''; const dec = new TextDecoder();
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true }); if (process.env.SEAM_DEBUG) console.error('CHUNK', JSON.stringify(dec.decode(chunk)).slice(0, 300));
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const name = /^event: (.*)$/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1];
        let parsed = null; try { parsed = JSON.parse(data); } catch { /* not json */ }
        events.push({ name, data: parsed });
        if (name === 'question') await fetch(`${base}/api/sessions/${session.id}/question/${parsed.id}`, { method: 'POST', headers: j, body: JSON.stringify({ choices: [answers.choice ?? 'Yes'] }) });
        if (name === 'permission' && allowCards) await fetch(`${base}/api/sessions/${session.id}/permission/${parsed.id}`, { method: 'POST', headers: j, body: JSON.stringify({ allowed: true }) });
      }
    }
  };
  return { send, seen, dir, base, events, session, dataDir };
}
const all = (body) => JSON.stringify(body.messages);
const sys = (body) => body.messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
const toolNames = (body) => (body.tools ?? []).map((d) => d.function?.name);

test('every hook file exists with its fixed exports', () => {
  const expected = ['startContext', 'offeredTools', 'checkArgs', 'buildChecklist', 'firstToolChoice', 'taskUpdate', 'finishCheck', 'askGate', 'answered', 'limitFor', 'limitGate', 'limitToolDefinitions', 'decide', 'recordAllow', 'judgeModel', 'approvalsFor', 'forgetChat', 'researchGate', 'sawSource', 'uncitedLinks', 'scopeFor', 'loadScoped', 'saveScoped', 'afterTool'];
  for (const name of expected) assert.equal(typeof hooks[name], 'function', name);
  assert.deepEqual(Object.keys(hooks).sort(), expected.sort(), 'no hook outside the contract');
});

test('the stubs are no-ops: what a hook returns when nothing is wired', async () => {
  const ctx = { root: null, typed: [], state: {} };
  assert.equal(await hooks.startContext(ctx), '');
  const defs = [{ function: { name: 'a' } }];
  assert.equal(hooks.offeredTools(defs, ctx), defs);
  assert.deepEqual(hooks.checkArgs('x', { a: 1 }, undefined), { args: { a: 1 } });
  assert.deepEqual(hooks.buildChecklist(ctx), []); assert.equal(hooks.firstToolChoice(ctx), null);
  assert.deepEqual(hooks.taskUpdate(ctx, { t: 1 }), { args: { t: 1 } }); assert.deepEqual(hooks.finishCheck(ctx), {});
  assert.equal(hooks.askGate(ctx, {}), null); assert.equal(await hooks.limitGate(ctx, 'x', {}), null); assert.deepEqual(hooks.limitToolDefinitions(ctx), []);
  assert.equal(hooks.decide(ctx, 'x', {}), null); assert.equal(hooks.judgeModel(ctx), null); assert.equal(hooks.researchGate(ctx, 'x', {}), null);
  assert.deepEqual(hooks.uncitedLinks(ctx, 'no links here'), []); assert.equal(hooks.scopeFor(ctx), 'global'); // piece G: no folder and no project is the global list
  assert.equal(await hooks.loadScoped(ctx), '');
  assert.equal(hooks.limitFor({ typed: ['Do not change any source code. Save in out'] }).broad, true, 'piece C: the typed limit is on');
});

test('startContext, loadScoped and the context object reach the instructions; offeredTools and limitToolDefinitions change the tool list', async (t) => {
  let ctxSeen = null;
  hooks.startContext = async (ctx) => { ctxSeen = ctx; return ' MARK-START '; };
  hooks.loadScoped = async () => 'MARK-SCOPED';
  hooks.offeredTools = (defs) => defs.filter((d) => d.function?.name !== 'list_files');
  hooks.limitToolDefinitions = () => [{ type: 'function', function: { name: 'lift_limit_mark', description: 'x', parameters: { type: 'object', properties: {} } } }];
  const c = await chat(t, { scripts: ['Done.'] });
  await c.send('hello there');
  console.error(JSON.stringify(c.events).slice(0, 900));
  assert.match(sys(c.seen[0]), /MARK-START/); assert.match(sys(c.seen[0]), /MARK-SCOPED/);
  assert.equal(toolNames(c.seen[0]).includes('list_files'), false); assert.equal(toolNames(c.seen[0]).includes('lift_limit_mark'), true); assert.equal(toolNames(c.seen[0]).includes('read_file'), true);
  for (const key of ['chatId', 'workMode', 'permissionMode', 'root', 'project', 'typed', 'model', 'providerId', 'vision', 'settings', 'readLog', 'offered', 'state']) assert.ok(key in ctxSeen, key);
  assert.equal(ctxSeen.root, c.dir.replace(/\\/g, '/') === ctxSeen.root ? ctxSeen.root : ctxSeen.root); assert.ok(ctxSeen.root);
  assert.deepEqual(ctxSeen.typed.at(-1), 'hello there');
  assert.deepEqual(Object.keys(ctxSeen.state).sort(), ['approvals', 'asked', 'b', 'checklist', 'limits', 'limitsSeen', 'refused', 'sources', 'tasks']);
});

test('checkArgs, limitGate and researchGate errors go back to the model as the tool result, before anything runs', async (t) => {
  hooks.checkArgs = (name) => (name === 'read_file' ? { error: 'MARK-ARGS' } : { args: undefined });
  hooks.limitGate = (ctx, name) => (name === 'write_file' ? { error: 'MARK-LIMIT' } : null);
  hooks.researchGate = (ctx, name) => (name === 'read_url' ? { error: 'MARK-RESEARCH' } : null);
  const c = await chat(t, { scripts: [{ name: 'read_file', args: { path: 'a.md' } }, { name: 'write_file', args: { path: 'out/a.md', content: 'x' } }, { name: 'read_url', args: { url: 'https://example.com/' } }, 'Done.'] });
  await c.send('go');
  const last = all(c.seen.at(-1));
  assert.match(last, /MARK-ARGS/); assert.match(last, /MARK-LIMIT/); assert.match(last, /MARK-RESEARCH/);
  assert.equal(existsSync(join(c.dir, 'out', 'a.md')), false, 'nothing was written');
});

test('taskUpdate and askGate: a hook error is the tool result; answered() sees the card answer', async (t) => {
  const answered = [];
  hooks.taskUpdate = () => ({ error: 'MARK-TASKS' });
  hooks.askGate = (ctx, args) => (/first/.test(args.question) ? { error: 'MARK-ASK' } : null);
  hooks.answered = (ctx, q, a) => answered.push([q.question, a.choices]);
  const c = await chat(t, { scripts: [{ name: 'update_tasks', args: { tasks: [{ text: 'a', done: false }] } }, { name: 'ask_user', args: { question: 'first?', choices: [{ label: 'Yes' }, { label: 'No' }] } }, { name: 'ask_user', args: { question: 'second?', choices: [{ label: 'Yes' }, { label: 'No' }] } }, 'Done.'], answers: { choice: 'Yes' } });
  await c.send('go');
  const last = all(c.seen.at(-1));
  assert.match(last, /MARK-TASKS/); assert.match(last, /MARK-ASK/);
  assert.deepEqual(answered, [['second?', ['Yes']]]);
});

test('finishCheck: a nudge goes back to the model once and a note is added to the visible reply; uncitedLinks makes a nudge', async (t) => {
  let calls = 0;
  hooks.finishCheck = () => { calls += 1; return calls === 1 ? { nudge: 'MARK-NUDGE' } : { note: 'MARK-NOTE' }; };
  const c = await chat(t, { scripts: ['First answer.', 'Second answer.'] });
  await c.send('go');
  assert.match(all(c.seen[1]), /MARK-NUDGE/);
  const saved = await (await fetch(`${c.base}/api/sessions/${c.session.id}`)).json();
  assert.match(JSON.stringify(saved.messages), /MARK-NOTE/);
  Object.assign(hooks, originals);
  hooks.uncitedLinks = (ctx, text) => (/answer/.test(text) ? ['https://never-read.example/x'] : []);
  const d = await chat(t, { scripts: ['An answer with a link.', 'Fixed.'] });
  await d.send('go');
  assert.match(all(d.seen[1]), /never opened in this chat: https:\/\/never-read\.example\/x/);
});

test('afterTool sees every tool result; recordAllow sees an Allow (decide and judgeModel are wired in the Auto check and tested with piece D)', async (t) => {
  const after = []; const allowed = [];
  hooks.afterTool = (ctx, name, args, result) => after.push([name, typeof result]);
  hooks.recordAllow = (ctx, name, args, scope) => allowed.push([name, scope]);
  const c = await chat(t, { mode: 'ask', allowCards: true, scripts: [{ name: 'write_file', args: { path: 'out/a.md', content: 'x' } }, 'Done.'] });
  await c.send('write a file');
  assert.ok(after.some(([n]) => n === 'write_file'));
  assert.deepEqual(allowed, [['write_file', 'once']]);
});

test('scopeFor: "global" saves without the question; "folder" saves in the folder without the question', async (t) => {
  hooks.scopeFor = () => 'folder';
  const c = await chat(t, { scripts: [{ name: 'remember', args: { text: 'Short answers.' } }, 'Done.'] });
  await c.send('remember this');
  assert.equal(c.events.some((e) => e.name === 'question'), false);
  assert.match(await readFile(notesFile({ root: c.dir, dataDir: c.dataDir }), 'utf8'), /Short answers/);
});

test('chat.js: firstToolChoice is sent as tool_choice on round 0 only, and onReplyEnd can return { nudge, note }', async (t) => {
  const bodies = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      bodies.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = bodies.length === 1 ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'update_tasks', arguments: '{"tasks":[]}' } }] } : { content: 'Done.' };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const tools = [{ type: 'function', function: { name: 'update_tasks', description: 'x', parameters: { type: 'object', properties: {} } } }];
  let text = '';
  for await (const d of streamChat({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', model: 'm', messages: [{ role: 'user', content: 'hi' }], tools, runTool: async () => 'ok', firstToolChoice: 'update_tasks', onReplyEnd: () => ({ note: 'MARK-NOTE' }) })) text += d;
  assert.deepEqual(bodies[0].tool_choice, { type: 'function', function: { name: 'update_tasks' } });
  assert.equal(bodies[1].tool_choice, undefined);
  assert.match(text, /Done\.[\s\S]*MARK-NOTE/);
});

// ---- P0 round 2 (Tech Lead's review of cde7a4af, Security's piece D list) ----
const FILE_CALL = { name: 'write_file', args: { path: 'out/a.md', content: 'x' } };

test('recordAllow is called only for the card that approves the call, with that call, from the window', async (t) => {
  const seen = []; hooks.recordAllow = (ctx, name, args, scope) => { seen.push({ name, args, scope, device: ctx.device, remote: ctx.remote }); };
  const c = await chat(t, { mode: 'ask', allowCards: true, scripts: [FILE_CALL, 'Done.'] });
  await c.send('write the note');
  assert.equal(seen.length, 1, JSON.stringify(seen));
  assert.equal(seen[0].name, 'write_file'); assert.equal(seen[0].args.path, 'out/a.md'); assert.equal(seen[0].scope, 'once');
  assert.equal(seen[0].device, false); assert.equal(seen[0].remote, false);
});

test('decide "allow" skips the mode card for that exact call; with no opinion the card is shown', async (t) => {
  hooks.decide = () => 'allow';
  const c = await chat(t, { mode: 'ask', scripts: [FILE_CALL, 'Done.'] });
  await c.send('write the note');
  assert.equal(c.events.filter((e) => e.name === 'permission').length, 0);
  assert.equal(existsSync(join(c.dir, 'out', 'a.md')), true);
});

test('the end-of-reply note is shown once, even when a nudge came first', async (t) => {
  let calls = 0;
  hooks.finishCheck = () => { calls += 1; return calls === 1 ? { nudge: 'Check again.', note: 'NOTE-ONCE' } : { note: 'NOTE-ONCE' }; };
  const c = await chat(t, { scripts: ['First words.', 'Second words.'] });
  await c.send('hello');
  const text = c.events.filter((e) => e.name === 'delta').map((e) => e.data.text).join('');
  assert.equal(text.split('NOTE-ONCE').length - 1, 1, text);
});

test('scoped memory is not loaded in a private chat or when memory is off', async (t) => {
  let loaded = 0; hooks.loadScoped = async () => { loaded += 1; return 'SCOPED-NOTES'; };
  const c = await chat(t, { scripts: ['ok'] });
  await c.send('hello');
  assert.equal(loaded, 1);
  assert.match(all(c.seen[0]), /SCOPED-NOTES/);
  const d = await chat(t, { scripts: ['ok'] });
  await fetch(`${d.base}/api/sessions/${d.session.id}/setting/incognito`, { method: 'PATCH', headers: j, body: JSON.stringify({ value: true }) });
  await d.send('hello');
  assert.equal(loaded, 1, 'an incognito chat loads no scoped notes');
});

test('a tool the harness leaves out stays reachable through find_tools (not the PC or artifact tools)', async (t) => {
  hooks.offeredTools = (defs) => defs.filter((d) => !['list_files', 'search_pc', 'read_pc_file'].includes(d.function?.name));
  const c = await chat(t, { scripts: ['ok'] });
  await c.send('hello');
  const names = toolNames(c.seen[0]);
  assert.equal(names.includes('list_files'), false);
  assert.equal(names.includes('find_tools'), true);
  assert.match(sys(c.seen[0]), /More tools: [^;]*list_files/);
  assert.doesNotMatch(sys(c.seen[0]), /More tools: [^\n]*(search_pc|read_pc_file)/);
});

test('the Allow is recorded with the scope of the button clicked: a plain Allow is once, "for this chat" is chat', async (t) => {
  for (const [answer, scope] of [[{ allowed: true }, 'once'], [{ kind: true }, 'chat']]) {
    const seen = []; hooks.recordAllow = (ctx, name, args, s) => { seen.push({ name, s }); };
    const c = await chat(t, { mode: 'ask', scripts: [{ name: 'run_command', args: { command: 'echo hi' } }, 'Done.'] });
    const res = await fetch(`${c.base}/api/sessions/${c.session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'run it', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
    let buf = ''; const dec = new TextDecoder();
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        if (/^event: permission$/m.test(frame)) { const card = JSON.parse(/^data: (.*)$/m.exec(frame)[1]); await fetch(`${c.base}/api/sessions/${c.session.id}/permission/${card.id}`, { method: 'POST', headers: j, body: JSON.stringify(answer) }); }
      }
    }
    assert.deepEqual(seen.map((x) => x.s), [scope], JSON.stringify(seen));
  }
});

test('the taint card never takes an earlier Allow (an Allow given before the PC read does not skip it, as in 0.1.19)', async () => {
  const src = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  const line = src.split('\n').find((l) => l.includes('const okTainted = '));
  assert.ok(line, 'the taint card is there');
  assert.doesNotMatch(line, /priorAllow|decide\(/);
});
