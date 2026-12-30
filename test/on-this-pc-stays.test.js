/**
 * Words from a chat with a hand-picked model on this PC don't reach an online model unless the person sends them there. Here Ollama (a local app) stands for the model on this PC
 * and openai for an online provider; both are stand-ins. With Auto as the model choice, Auto may use any model: the same calls then do reach it, which shows the tests can see it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const sse = (delta, finish) => `data: ${JSON.stringify({ choices: [{ delta, ...(finish ? { finish_reason: finish } : {}) }] })}\n\n`;
const SECRET = 'the blue folder is under the stairs';

async function stand(t, answer) {
  const got = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (!req.url.endsWith('/chat/completions')) { res.writeHead(200, j); res.end(JSON.stringify({ data: [{ id: 'small' }, { id: 'openai/test-model-2' }] })); return; }
      const body = JSON.parse(raw); got.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`${answer(body)}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return { url: `http://127.0.0.1:${server.address().port}/v1`, got };
}

/** The model on this PC calls `call` once, then says it is done. */
async function world(t, call) {
  const online = await stand(t, () => sse({ content: 'from online' }));
  const local = await stand(t, (body) => (body.messages.some((m) => m.role === 'tool') || !body.messages.some((m) => m.role === 'user' && String(m.content).includes('go now'))
    ? sse({ content: 'done' }) : sse({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args()) } }] }, 'tool_calls')));
  const { base } = await startApp(t, { fake: false });
  assert.ok((await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: online.url })).status < 300);
  assert.ok((await post(base, '/api/providers/ollama/connect', { baseUrl: local.url })).status < 300);
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const say = async (extra = {}) => {
    const made = await post(base, '/api/sessions', { title: 'private', providerId: 'ollama', model: 'small' });
    return (await fetch(`${base}/api/sessions/${made.body.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: `go now: ${SECRET}`, providerId: 'ollama', model: 'small', permissionMode: 'auto', ...extra }) })).text();
  };
  const reached = () => online.got.filter((b) => JSON.stringify(b.messages).includes('blue folder'));
  return { base, say, reached, local };
}

for (const [what, args] of [['an online model asked for by name', { model: 'openai/test-model-2' }], ['a job an online model is ranked best for', { job: 'chat' }]]) {
  for (const tool of ['run_subagent', 'start_session']) {
    test(`${tool} from a chat on this PC, with ${what}: the helper runs on the chat's own model and nothing goes online`, async (t) => {
      const w = await world(t, { name: tool, args: () => ({ title: 'look', task: `find this: ${SECRET}`, ...args }) });
      const text = await w.say();
      await new Promise((r) => setTimeout(r, 500)); // a background helper finishes on its own
      assert.deepEqual(w.reached(), []);
      assert.match(text, /event: done/);
      assert.ok(w.local.got.some((b) => JSON.stringify(b.messages).includes('helper agent')), `the helper did run, on this PC: ${text.slice(0, 600)}`);
      if (args.model) assert.ok(w.local.got.some((b) => b.messages.some((m) => m.role === 'tool' && String(m.content).includes('runs on this PC'))), 'the model is told why it was not the one asked for');
    });
  }
}

test('message_session from a chat on this PC to a chat on an online model: not sent, and both the model and the person are told why', async (t) => {
  let target = '';
  const w = await world(t, { name: 'message_session', args: () => ({ session_id: target, message: SECRET }) });
  target = (await post(w.base, '/api/sessions', { title: 'online one', providerId: 'openai', model: 'openai/test-model-2' })).body.id;
  const text = await w.say();
  assert.deepEqual(w.reached(), []);
  assert.match(text, /Not sent/, 'the step says so');
  assert.ok(w.local.got.some((b) => b.messages.some((m) => m.role === 'tool' && /Not sent\..*online model/.test(String(m.content)))));
  const kept = (await (await fetch(`${w.base}/api/sessions/${target}`)).json()).messages;
  assert.equal(kept.length, 0, 'nothing is left in the other chat to be sent online later');
});

for (const [what, args] of [['by name', { model: 'openai/test-model-2' }], ['by job', { job: 'chat' }]]) {
  test(`with Auto as the model choice, Auto may use any model: a helper ${what} reaches it`, async (t) => {
    const w = await world(t, { name: 'run_subagent', args: () => ({ title: 'look', task: `find this: ${SECRET}`, ...args }) });
    const text = await w.say({ auto: true });
    assert.ok(w.reached().length > 0, text.slice(0, 700));
  });
}

test('a failure note and the line about tools are never read back by a model', async () => {
  const { buildHistory } = await import('../src/server/history.js');
  const { history } = buildHistory([
    { id: '1', role: 'user', content: 'hello' },
    { id: '2', role: 'assistant', kind: 'error', content: 'the program echoed something' },
    { id: '3', role: 'assistant', kind: 'tools-note', content: 'left something out' },
  ], (m) => ({ role: m.role, content: m.content }));
  assert.doesNotMatch(JSON.stringify(history), /echoed|left something out/);
});

test('another chat shown to a model leaves out the line about tools: it names connectors', async (t) => {
  let target = '';
  const w = await world(t, { name: 'read_session', args: () => ({ session_id: target }) });
  const made = await startApp(t, { fake: false });
  assert.ok((await post(made.base, '/api/providers/ollama/connect', { baseUrl: w.local.url })).status < 300);
  const a = (await post(made.base, '/api/sessions', { title: 'earlier', providerId: 'ollama', model: 'small' })).body.id;
  const file = join(made.dataDir, 'sessions', `${a}.json`);
  const chat = JSON.parse(await readFile(file, 'utf8'));
  chat.messages.push({ id: 'm1', role: 'user', content: 'hello there' }, { id: 'm2', role: 'assistant', kind: 'tools-note', content: 'Left out: Payroll connector' });
  await writeFile(file, JSON.stringify(chat));
  target = a;
  const reader = (await post(made.base, '/api/sessions', { title: 'reader', providerId: 'ollama', model: 'small' })).body.id;
  await (await fetch(`${made.base}/api/sessions/${reader}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go now: look', providerId: 'ollama', model: 'small', permissionMode: 'auto' }) })).text();
  const shown = w.local.got.flatMap((b) => b.messages).find((m) => m.role === 'tool' && String(m.content).includes('hello there'));
  assert.ok(shown, 'the other chat was read');
  assert.doesNotMatch(String(shown.content), /Payroll/);
});

// The other direction: an online chat's model gets no text from a chat whose model on this PC was picked by hand.
async function reader(t, call) {
  const online = await stand(t, (body) => (body.messages.some((m) => m.role === 'tool') || !body.messages.some((m) => m.role === 'user' && String(m.content).includes('go now'))
    ? sse({ content: 'done' }) : sse({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args()) } }] }, 'tool_calls')));
  const local = await stand(t, () => sse({ content: `I remember: ${SECRET}` }));
  const { base, dataDir } = await startApp(t, { fake: false });
  assert.ok((await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: online.url })).status < 300);
  assert.ok((await post(base, '/api/providers/ollama/connect', { baseUrl: local.url })).status < 300);
  const target = (await post(base, '/api/sessions', { title: 'earlier', providerId: 'ollama', model: 'small' })).body.id;
  const file = join(dataDir, 'sessions', `${target}.json`);
  const write = async (extra = {}) => { const chat = JSON.parse(await readFile(file, 'utf8')); chat.messages = [{ id: 'm1', role: 'user', content: `remember ${SECRET}` }, { id: 'm2', role: 'assistant', content: 'noted', providerId: 'ollama', model: 'small', ...extra }]; await writeFile(file, JSON.stringify(chat)); };
  await write();
  const say = async () => {
    const id = (await post(base, '/api/sessions', { title: 'reader', providerId: 'openai', model: 'openai/test-model-2' })).body.id;
    const res = await fetch(`${base}/api/sessions/${id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go now: look', providerId: 'openai', model: 'openai/test-model-2', permissionMode: 'auto' }) });
    // sending a message to another chat asks first: the person allows it here
    let text = ''; let answered = false; const read = new TextDecoder();
    for await (const chunk of res.body) {
      text += read.decode(chunk, { stream: true });
      const card = !answered && /event: permission\ndata: (.*)\n/.exec(text);
      if (card) { answered = true; await post(base, `/api/sessions/${id}/permission/${JSON.parse(card[1]).id}`, { allowed: true }); }
    }
    return text;
  };
  const results = () => online.got.flatMap((b) => b.messages).filter((m) => m.role === 'tool').map((m) => String(m.content)).join('\n');
  const leaked = () => JSON.stringify(online.got).includes('blue folder');
  return { base, say, results, leaked, target, write, local };
}

test('read_session from an online chat of a chat on this PC: a plain line, none of its text', async (t) => {
  let id = '';
  const w = await reader(t, { name: 'read_session', args: () => ({ session_id: id }) });
  id = w.target;
  await w.say();
  assert.match(w.results(), /That chat uses a model on this PC, so its text isn't shown to an online model\./);
  assert.equal(w.leaked(), false);
});

test('read_session reads it when Auto picked that model', async (t) => {
  let id = '';
  const w = await reader(t, { name: 'read_session', args: () => ({ session_id: id }) });
  id = w.target;
  await w.write({ auto: true });
  await w.say();
  assert.equal(w.leaked(), true);
});

test('search_chats from an online chat leaves those chats out and says how many; the person\'s own search still finds them', async (t) => {
  const w = await reader(t, { name: 'search_chats', args: () => ({ query: 'folder' }) });
  await w.say();
  assert.match(w.results(), /1 chat that uses a model on this PC was left out/);
  assert.equal(w.leaked(), false);
  const mine = await (await fetch(`${w.base}/api/sessions?q=folder`)).json();
  assert.ok(JSON.stringify(mine).includes(w.target));
});

test('message_session from an online chat to a chat on this PC: answered there, the answer stays there', async (t) => {
  let id = '';
  const w = await reader(t, { name: 'message_session', args: () => ({ session_id: id, message: 'what did they say?' }) });
  id = w.target;
  await w.say();
  assert.ok(w.local.got.length > 0, 'the model on this PC answered');
  assert.equal(w.leaked(), false);
  assert.match(w.results(), /stays in that chat/);
});

test('message_session to such a chat whose app is closed: not sent, and the online model never sees its history', async (t) => {
  let id = '';
  const w = await reader(t, { name: 'message_session', args: () => ({ session_id: id, message: 'what did they say?' }) });
  id = w.target;
  assert.ok((await post(w.base, '/api/providers/ollama/disconnect', {})).status < 300);
  await w.say();
  assert.equal(w.leaked(), false);
  assert.match(w.results(), /Not sent/);
});

test('list_sessions for an online model does not name a chat whose model runs on this PC; for the model on this PC it does', async (t) => {
  const offer = (name) => sse({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name, arguments: '{}' } }] }, 'tool_calls');
  const answer = (body) => (body.messages.some((m) => m.role === 'tool') || !body.messages.some((m) => m.role === 'user' && m.content === 'list them') ? sse({ content: 'done' }) : offer('list_sessions'));
  const online = await stand(t, answer);
  const local = await stand(t, answer);
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: online.url });
  await post(base, '/api/providers/ollama/connect', { baseUrl: local.url });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const chat = async (title, providerId, model, content) => {
    const { body: s } = await post(base, '/api/sessions', { title, providerId, model });
    await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId, model, permissionMode: 'auto' }) })).text();
  };
  await chat('home matter', 'ollama', 'small', 'hello');
  await chat('asks online', 'openai', 'openai/test-model-2', 'list them');
  await chat('asks here', 'ollama', 'small', 'list them');
  const listed = (got) => got.flatMap((b) => b.messages).find((m) => m.role === 'tool')?.content ?? '';
  assert.ok(listed(online.got), 'the online model did list the chats');
  assert.doesNotMatch(listed(online.got), /home matter/);
  assert.match(listed(local.got), /home matter/);
});

test('a private chat nested under this one is not named to an online model; the model on this PC still sees it', async (t) => {
  const offer = sse({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'list_sessions', arguments: '{}' } }] }, 'tool_calls');
  const answer = (body) => (body.messages.some((m) => m.role === 'tool') || !body.messages.some((m) => m.role === 'user' && m.content === 'list them') ? sse({ content: 'done' }) : offer);
  const online = await stand(t, answer);
  const local = await stand(t, answer);
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: online.url });
  await post(base, '/api/providers/ollama/connect', { baseUrl: local.url });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const listFrom = async (providerId, model, stand_) => {
    const { body: s } = await post(base, '/api/sessions', { title: 'asks', providerId, model });
    const kid = await post(base, '/api/sessions', { title: 'quiet matter', providerId: 'openai', model: 'openai/test-model-2', parentId: s.id, incognito: true });
    assert.equal(kid.body.parentId, s.id);
    stand_.got.length = 0;
    await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'list them', providerId, model, permissionMode: 'auto' }) })).text();
    return stand_.got.flatMap((b) => b.messages).find((m) => m.role === 'tool')?.content ?? '';
  };
  assert.doesNotMatch(await listFrom('openai', 'openai/test-model-2', online), /quiet matter/);
  assert.match(await listFrom('ollama', 'small', local), /quiet matter/);
});
