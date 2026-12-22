/**
 * v0.1.20 piece F (models): the first round is asked again when the provider is only busy; providers say whether they take tool_choice;
 * the Code-ready list is data read from src/providers/codeReady.json; Auto in a Code job keeps to that list.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { streamChat } from '../src/server/chat.js';
import { PROVIDERS } from '../src/providers/catalog.js';
import { codeReadyIds, isCodeReady, codeState, normModelId, looksSmall } from '../src/providers/codeReady.js';
import { normalizeModels } from '../src/providers/discovery.js';
import { codeReadyOnly } from '../src/ui/model-abilities.js';

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;

async function provider(t, script) {
  const seen = []; let n = 0;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      seen.push(JSON.parse(raw || '{}'));
      const step = script[Math.min(n, script.length - 1)]; n += 1;
      if (typeof step === 'number') { res.writeHead(step, j); res.end(`{"error":{"message":"busy ${step}"}}`); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (step === 'cut') { res.write(sse({ content: 'half an ans' })); res.destroy(); return; }
      res.end(sse({ content: step }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return { seen, baseUrl: `http://127.0.0.1:${server.address().port}/v1` };
}
async function run(opts) { let out = ''; for await (const d of streamChat({ model: 'm', messages: [{ role: 'user', content: 'go' }], sleep: async () => {}, ...opts })) out += d; return out; }

test('F: a busy answer (429, then 503) on the very first round is retried and the reply goes on', async (t) => {
  const p = await provider(t, [429, 503, 'it worked']);
  const notices = [];
  assert.equal(await run({ baseUrl: p.baseUrl, onRetry: (x) => notices.push(x.status) }), 'it worked');
  assert.equal(p.seen.length, 3);
  assert.deepEqual(notices, [429, 503], 'the person is told each time');
});

test('F: a first round that always fails is asked 3 more times, then the error reaches the caller (who names the next model)', async (t) => {
  const p = await provider(t, [503]);
  await assert.rejects(run({ baseUrl: p.baseUrl, onRetry: () => {} }), /503/);
  assert.equal(p.seen.length, 4);
  const q = await provider(t, [503]);
  await assert.rejects(run({ baseUrl: q.baseUrl }), /503/);
  assert.equal(q.seen.length, 1, 'a helper, title or judge call (no onRetry) gives up at once');
});

test('F: a 401 or a 400 on the first round is never retried', async (t) => {
  const p = await provider(t, [400]);
  await assert.rejects(run({ baseUrl: p.baseUrl }));
  assert.equal(p.seen.length, 1);
  const q = await provider(t, [401]);
  await assert.rejects(run({ baseUrl: q.baseUrl }));
  assert.equal(q.seen.length, 1);
});

test('F: providers that take tool_choice say so in the catalogue; the others do not', () => {
  const by = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));
  for (const id of ['openai', 'openrouter', 'deepseek', 'moonshot', 'groq', 'nvidia']) assert.equal(by[id].toolChoice, true, id);
  for (const id of ['anthropic', 'google', 'ollama', 'bunny-local']) assert.notEqual(by[id].toolChoice, true, id);
});

test('F: three states: listed ready, listed notReady or small, unknown (never "not in models" alone)', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-cr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(codeReadyIds(path.join(dir, 'missing.json')).size, 0);
  assert.equal(codeState('deepseek-v4.1-flash', path.join(dir, 'missing.json')), 'unknown');
  const f = path.join(dir, 'codeReady.json');
  fs.writeFileSync(f, JSON.stringify({ models: [{ id: 'Good-Model', result: 'x.md', date: '2026-12-22' }, 'plain-id'], notReady: [{ id: 'weak-one' }] }));
  assert.equal(codeState('good-model', f), 'ready');
  assert.equal(codeState('models/plain-id', f), 'ready');
  assert.equal(codeState('weak-one', f), 'notReady');
  assert.equal(codeState('nvidia/nemotron-3-nano-omni-30b', f), 'notReady', 'small-model rule: nano');
  assert.equal(codeState('qwen3-30b-a3b', f), 'notReady', 'small-model rule: A3B class');
  assert.equal(codeState('gpt-5-mini', f), 'unknown', 'mini alone is not weak');
  assert.equal(codeState('openai/gpt-4o-mini', f), 'unknown');
  assert.equal(codeState('o4-mini', f), 'unknown');
  assert.equal(codeState('llama-3.1-8b-instruct', f), 'notReady', '8B dense');
  assert.equal(codeState('llama-3.1-70b-instruct', f), 'unknown');
  assert.equal(codeState('qwen3-235b-a22b', f), 'unknown');
  assert.equal(codeState('phi-4-tiny', f), 'notReady');
  assert.equal(codeState('moonshotai/kimi-k3.1-pro', f), 'unknown', 'not in models is not "not ready"');
  assert.ok(isCodeReady('good-model', f) && !isCodeReady('kimi', f));
  fs.writeFileSync(f, '{not json');
  assert.equal(codeReadyIds(f).size, 0);
});

test('F: a model row carries a codeState only when it is ready or not ready', () => {
  const rows = normalizeModels({ data: [{ id: 'nemotron-3-nano' }, { id: 'kimi-k3' }] });
  assert.equal(rows.find((r) => r.id === 'nemotron-3-nano').codeState, 'notReady');
  assert.equal(rows.find((r) => r.id === 'kimi-k3').codeState, undefined);
});

test('F: Auto in a Code job leaves out notReady models, keeps unknown ones, puts ready first, and with only weak ones keeps the lot and says so', () => {
  const a = { id: 'a', codeState: 'ready' }; const b = { id: 'b', codeState: 'notReady' }; const c = { id: 'c' };
  assert.deepEqual(codeReadyOnly([b, c, a]), { models: [a, c], none: false, dropped: true });
  assert.deepEqual(codeReadyOnly([c]), { models: [c], none: false, dropped: false });
  assert.deepEqual(codeReadyOnly([b]), { models: [b], none: true, dropped: false });
  assert.deepEqual(codeReadyOnly([]), { models: [], none: false, dropped: false });
});

test('F: ids match across a provider prefix, ":free" and "models/"', (t) => {
  assert.equal(normModelId('nvidia/nemotron-3-nano-omni-30b:free'), 'nemotron-3-nano-omni-30b');
  assert.equal(normModelId('models/Gemini-X'), 'gemini-x');
  assert.equal(normModelId('a/b/c:free'), 'c');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-cr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = path.join(dir, 'codeReady.json');
  fs.writeFileSync(f, JSON.stringify({ models: [{ id: 'good-one' }], notReady: [{ id: 'nemotron-3-nano-omni-30b' }] }));
  assert.equal(codeState('openrouter/Good-One:free', f), 'ready');
  assert.equal(codeState('nvidia/nemotron-3-nano-omni-30b:free', f), 'notReady');
  assert.ok(looksSmall('x/foo-nano') && !looksSmall('gpt-4o-mini'));
});

test('F: a provider that answers 400 to the forced tool_choice is asked again without it, silently', async (t) => {
  const seen = []; let n = 0;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}'); seen.push(body); n += 1;
      if (body.tool_choice) { res.writeHead(400, j); res.end('{"error":{"message":"tool_choice is not supported for this model"}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(sse({ content: 'planned' }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const tools = [{ type: 'function', function: { name: 'update_tasks', description: 'plan', parameters: { type: 'object', properties: {} } } }];
  const notices = [];
  const out = await run({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, tools, runTool: async () => 'ok', firstToolChoice: 'update_tasks', onToolsRefused: (m) => notices.push(m) });
  assert.equal(out, 'planned');
  assert.equal(seen.length, 2);
  assert.ok(seen[0].tool_choice && !seen[1].tool_choice && seen[1].tools, 'tools stay, only the forcing goes');
  assert.deepEqual(notices, [], 'no notice about tools: the tools were not refused');
});

test("F (Design's model line): secondary-text colour, no 'unknown provider', the Auto line names the provider, the three Code notices word for word", () => {
  const ui = fs.readFileSync(new URL('../src/ui/chat.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.auto-meta, \.model-meta \{ color: var\(--text-dim\); \}/);
  assert.doesNotMatch(css, /\.auto-meta \{ color: var\(--text-faint\)/);
  assert.match(css, /\.switch-note \{ color: var\(--warn-text\); \}/, 'the amber note stays');
  assert.doesNotMatch(ui, /unknown provider/);
  assert.match(ui, /Auto · \$\{job\} → \$\{shownModel\}\$\{shownProvider \?/);
  for (const text of [
    "Bunny's Auto can't find a model tested for Code jobs, so it uses the best it has and may miss steps. Pick one yourself if you prefer.",
    "Auto left out models that haven't passed Code tests yet.",
    "hasn't passed Bunny's Code tests, so it may miss steps on this one.",
  ]) assert.ok(ui.includes(text), text);
});
