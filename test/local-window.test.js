import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ollamaWindow, withLocalWindows, LOCAL_ASSUMED_WINDOW } from '../src/providers/discovery.js';
import { createProviderRegistry, memorySecretStore, onThisNetwork } from '../src/providers/connections.js';
import { shrinkConversation, contextCharsFor, SMALL_WINDOW_CHARS, streamChat } from '../src/server/chat.js';

// E1: a local server (Ollama, Jan, a custom address) that does not report a window is ASSUMED small, Ollama is asked for the real one, and a small window is
// never filled with history at the cost of the rules and tools. Invented servers only (a stand-in fetch).
const json = (body, status = 200) => ({ ok: status < 200 || status > 299 ? false : true, status, json: async () => body });
const ollama = (shows) => async (url, init) => {
  assert.ok(String(url).endsWith('/api/show'), 'only /api/show is asked');
  const model = JSON.parse(init.body).model;
  return shows[model] ? json(shows[model]) : json({}, 404);
};

test('Ollama: num_ctx from the parameters wins (never above the model), else the default 4,096, else null', async () => {
  const fetchImpl = ollama({
    a: { model_info: { 'llama.context_length': 131072 }, parameters: 'stop "x"\nnum_ctx                        32768' },
    b: { model_info: { 'qwen2.context_length': 32768 }, parameters: 'temperature 0.7' },
    c: { model_info: { 'tiny.context_length': 2048 }, parameters: '' },
    d: { model_info: { 'llama.context_length': 8192 }, parameters: 'num_ctx 99999' },
    e: { license: 'x' },
  });
  const ask = (model) => ollamaWindow({ baseUrl: 'http://127.0.0.1:11434/v1', model, fetchImpl });
  assert.equal(await ask('a'), 32768);
  assert.equal(await ask('b'), 4096, 'no num_ctx: Ollama serves its default, not the model limit');
  assert.equal(await ask('c'), 2048, 'never above what the model itself can take');
  assert.equal(await ask('d'), 8192, 'a num_ctx above the model limit is capped');
  assert.equal(await ask('e'), null);
  assert.equal(await ask('missing'), null, 'a server that is not Ollama (404)');
  assert.equal(await ollamaWindow({ baseUrl: 'http://x/v1', model: 'a', fetchImpl: async () => { throw new Error('down'); } }), null);
});

test('withLocalWindows: a reported window is kept as is; Ollama fills what it knows; the rest is ASSUMED 8,192 (contextAssumed, never contextLength)', async () => {
  const fetchImpl = ollama({ known: { model_info: { 'x.context_length': 32768 }, parameters: 'num_ctx 16384' } });
  const out = await withLocalWindows([{ id: 'reported', contextLength: 65536 }, { id: 'known' }, { id: 'unknown' }], { baseUrl: 'http://127.0.0.1:11434/v1', fetchImpl });
  assert.deepEqual(out.map((m) => [m.id, m.contextLength ?? null, m.contextAssumed ?? null]), [['reported', 65536, null], ['known', null, 16384], ['unknown', null, LOCAL_ASSUMED_WINDOW]]);
  assert.equal(LOCAL_ASSUMED_WINDOW, 8192);
});

test('the registry gives a local or a custom-on-this-network provider a window; a cloud one is untouched', async () => {
  assert.equal(onThisNetwork({ kind: 'local' }, 'http://127.0.0.1:11434/v1'), true);
  for (const host of ['localhost:1337', '192.168.1.20:1234', '10.0.0.5:8000', '172.20.1.1:80', 'mybox:8080', 'mybox.local:1', '[::1]:5000']) assert.equal(onThisNetwork({ kind: 'apiKey', custom: true }, `http://${host}/v1`), true, host);
  for (const host of ['api.example.com', '172.32.0.1', '8.8.8.8']) assert.equal(onThisNetwork({ kind: 'apiKey', custom: true }, `https://${host}/v1`), false, host);
  assert.equal(onThisNetwork({ kind: 'apiKey' }, 'http://localhost:1'), false, 'a built-in cloud provider is never treated as local');
  const asked = [];
  const registry = createProviderRegistry({
    secrets: memorySecretStore(), probe: async () => ({ ok: true }),
    discover: async () => [{ id: 'm1', displayName: 'm1' }],
    windows: async (list, { baseUrl }) => { asked.push(baseUrl); return list.map((m) => ({ ...m, contextAssumed: 8192 })); },
  });
  await registry.connect('ollama', { baseUrl: 'http://127.0.0.1:11434/v1' });
  assert.deepEqual((await registry.models('ollama')).map((m) => m.contextAssumed), [8192]);
  await registry.connect('openai', { apiKey: 'sk-invented-0000000000000000' });
  assert.equal((await registry.models('openai'))[0].contextAssumed, undefined);
  assert.deepEqual(asked, ['http://127.0.0.1:11434/v1']);
});

const turn = (role, n, extra = {}) => ({ role, content: `${role} ${'x'.repeat(n)}`, ...extra });
test('a small window drops the OLDEST turns whole, keeps the rules and the last message, and tells the model once', () => {
  assert.ok(contextCharsFor(8192) <= SMALL_WINDOW_CHARS);
  const conv = [turn('system', 3000), turn('user', 6000), turn('assistant', 6000), turn('user', 6000), turn('assistant', 6000), turn('user', 500)];
  assert.equal(shrinkConversation(conv, 12_000, { dropOldest: true }), true);
  assert.equal(conv[0].role, 'system'); assert.match(conv[0].content, /^system x+$/, 'the rules are first and whole');
  assert.equal(conv.at(-1).content, `user ${'x'.repeat(500)}`, 'the last message is whole');
  assert.equal(conv.filter((m) => /left out/.test(m.content)).length, 1, 'one note, not one per drop');
  const size = conv.reduce((n, m) => n + m.content.length, 0);
  assert.ok(size <= 12_000 + 300, `fits (${size})`);
  shrinkConversation(conv, 12_000, { dropOldest: true });
  assert.equal(conv.filter((m) => /left out/.test(m.content)).length, 1, 'a second round does not add a second note');
});

test('a tool call and its answers go together; history never starts on an orphaned answer; without dropOldest nothing is dropped (as before)', () => {
  const call = { role: 'assistant', content: '', tool_calls: [{ id: 'c1', function: { name: 'f', arguments: '{}' } }] };
  const conv = [turn('system', 100), turn('user', 2000), call, { role: 'tool', tool_call_id: 'c1', content: 'r'.repeat(500) }, turn('assistant', 2000), turn('user', 300)];
  const copy = structuredClone(conv);
  shrinkConversation(copy, 10_000);
  assert.equal(copy.length, conv.length, 'default: unchanged');
  shrinkConversation(conv, 900, { dropOldest: true });
  assert.ok(!conv.some((m) => m.role === 'tool') || conv.some((m) => m.tool_calls), 'no tool answer left without its call');
  const first = conv.find((m) => m.role !== 'system');
  assert.notEqual(first.role, 'tool');
  assert.equal(conv.at(-1).role, 'user');
});

test('streamChat: in a small window a long tool list is swapped for the core tools from the start', async () => {
  const tool = (name, pad = 0) => ({ type: 'function', function: { name, description: 'd'.repeat(pad), parameters: { type: 'object', properties: {} } } });
  const full = [tool('core_a'), ...Array.from({ length: 30 }, (_, i) => tool(`extra_${i}`, 800))];
  const sent = [];
  const fetchImpl = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')); c.close(); } }), headers: new Headers() };
  };
  const drain = async (args) => { let t = ''; for await (const c of streamChat({ baseUrl: 'http://127.0.0.1:11434/v1', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl, runTool: async () => 'x', ...args })) t += c; return t; };
  await drain({ tools: full, coreTools: [tool('core_a')], contextChars: 14_745 });
  assert.deepEqual(sent[0].tools.map((t) => t.function.name), ['core_a'], 'small window, big list: core tools');
  await drain({ tools: full, coreTools: [tool('core_a')], contextChars: 200_000 });
  assert.equal(sent[1].tools.length, full.length, 'a big window keeps the whole list');
});

// Tech Lead's cases (the last person's message and the current turn's tool pair are never dropped, and nothing throws)
test('pass 5: [system 9000, user, assistant, user] at budget 8000 does not throw and keeps the last user message whole', () => {
  const conv = [turn('system', 9000), turn('user', 200), turn('assistant', 200), turn('user', 300)];
  assert.doesNotThrow(() => shrinkConversation(conv, 8000, { dropOldest: true }));
  assert.equal(conv.at(-1).content, `user ${'x'.repeat(300)}`);
  assert.match(conv[0].content, /^system x{9000}$/);
});
test('pass 5: the current turn\'s tool call and its answers (after the last user message) survive whole', () => {
  const call = { role: 'assistant', content: '', tool_calls: [{ id: 'c9', function: { name: 'f', arguments: '{}' } }] };
  const conv = [turn('system', 500), turn('user', 3000), turn('assistant', 3000), turn('user', 400), call, { role: 'tool', tool_call_id: 'c9', content: 'r'.repeat(500) }];
  shrinkConversation(conv, 2000, { dropOldest: true });
  assert.deepEqual(conv.slice(-3).map((m) => m.role), ['user', 'assistant', 'tool']);
  assert.equal(conv.at(-1).content, 'r'.repeat(500));
  assert.equal(conv.find((m) => m.tool_calls)?.tool_calls[0].id, 'c9');
});
test('pass 5: an older tool pair goes together, and a long run of old turns leaves system, the note, the last user message and its tool pair', () => {
  const pair = (n) => [{ role: 'assistant', content: '', tool_calls: [{ id: `t${n}`, function: { name: 'f', arguments: '{}' } }] }, { role: 'tool', tool_call_id: `t${n}`, content: 'r'.repeat(700) }];
  const conv = [turn('system', 400), ...[1, 2, 3].flatMap((n) => [turn('user', 900), ...pair(n)]), turn('user', 300), ...pair(9)];
  shrinkConversation(conv, 1800, { dropOldest: true });
  assert.deepEqual(conv.map((m) => m.role), ['system', 'system', 'user', 'assistant', 'tool']);
  assert.equal(conv.at(-2).tool_calls[0].id, 't9');
  assert.equal(conv.at(-1).tool_call_id, 't9');
});

test('a window Ollama really reported may be below the 12,000-character floor, so a 4,096 window leaves room for the reply; a guessed one keeps the floor', async () => {
  assert.equal(contextCharsFor(4096), 12_000, 'unknown or assumed: the floor');
  assert.equal(contextCharsFor(4096, false, { real: true }), Math.floor(4096 * 3 * 0.6), 'real: 7,372 characters, about 60% of the window');
  assert.equal(contextCharsFor(1000, false, { real: true }), 2_000, 'never below 2,000');
  const fetchImpl = ollama({ m: { model_info: { 'x.context_length': 32768 }, parameters: '' } });
  const [m] = await withLocalWindows([{ id: 'm' }], { baseUrl: 'http://127.0.0.1:11434/v1', fetchImpl });
  assert.deepEqual([m.contextAssumed, m.contextReal], [4096, true]);
  const [g] = await withLocalWindows([{ id: 'nope' }], { baseUrl: 'http://127.0.0.1:11434/v1', fetchImpl });
  assert.deepEqual([g.contextAssumed, g.contextReal ?? false], [8192, false]);
  // a short budget is respected: nothing is padded back up to 8,000
  const conv = [turn('system', 100), turn('user', 3000), turn('assistant', 3000), turn('user', 100)];
  shrinkConversation(conv, 2000, { dropOldest: true });
  assert.ok(conv.reduce((n, x) => n + x.content.length, 0) < 2_500);
});
