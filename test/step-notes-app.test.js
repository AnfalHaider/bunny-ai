/** The note of a command that is running, through the app: parallel helpers, Stop, a deleted chat, a private chat. Invented folder, scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const clear = { recursive: true, force: true, maxRetries: 20, retryDelay: 200 };
// Waits until the test writes go-<name>, at most 20 seconds.
const WAIT = "const fs=require('fs');const end=Date.now()+20000;const t=setInterval(()=>{if(fs.existsSync('go-'+process.argv[2])||Date.now()>end){clearInterval(t)}},100);\n";
const cmd = (name) => ['run_command', { command: `node wait.js ${name}` }];

/** `script(messages)` gives the tool calls of the next model turn, or a string for its words. */
async function world(t, script, chat = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-notes-')); t.after(() => rm(dataDir, clear));
  const dir = await mkdtemp(join(tmpdir(), 'bunny-noteswork-')); t.after(() => rm(dir, clear));
  await writeFile(join(dir, 'wait.js'), WAIT);
  const { base } = await startApp(t, { fake: false, dataDir });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      const next = script(body.messages, body.tools ?? []);
      const delta = typeof next === 'string' ? { content: next } : { tool_calls: next.map(([name, args], i) => ({ index: i, id: `c${body.messages.length}-${i}`, function: { name, arguments: JSON.stringify(args) } })) };
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: s } = await post(base, '/api/sessions', { title: 'notes', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'ask', ...chat });
  const cards = [];
  async function say(content) {
    const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
    const reader = res.body.getReader(); const decoder = new TextDecoder(); let text = ''; let seen = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break; text += decoder.decode(value, { stream: true });
        const all = [...text.matchAll(/event: permission\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
        for (const card of all.slice(seen)) { seen += 1; cards.push(card); await post(base, `/api/sessions/${s.id}/permission/${card.id}`, { allowed: true }); }
      }
    } catch { /* the chat was deleted under it */ }
    return text;
  }
  const notes = async () => Promise.all((await readdir(join(dataDir, 'drafts')).catch(() => [])).filter((n) => n.endsWith('.step')).map((n) => readFile(join(dataDir, 'drafts', n), 'utf8').then(JSON.parse)));
  const until = async (ok) => { for (let i = 0; i < 100; i += 1) { const now = await notes().catch(() => null); if (now && ok(now)) return now; await sleep(100); } assert.fail(`still ${JSON.stringify(await notes())}`); };
  const go = (name) => writeFile(join(dir, `go-${name}`), '');
  return { base, dir, dataDir, s, say, notes, until, go, cards, chat: async () => (await (await fetch(`${base}/api/sessions/${s.id}`)).json()).messages };
}
const once = (calls) => (messages) => (messages.at(-1).role === 'tool' ? 'done' : calls);

test('two helpers: each command has its own note, and one ending leaves the other', { timeout: 60000 }, async (t) => {
  const w = await world(t, (messages) => {
    if (messages.at(-1).role === 'tool') return 'done';
    const asked = String(messages.findLast((m) => m.role === 'user').content);
    if (asked.includes('TASK-A')) return [cmd('a')];
    if (asked.includes('TASK-B')) return [cmd('b')];
    return [['run_subagent', { title: 'A', task: 'TASK-A' }], ['run_subagent', { title: 'B', task: 'TASK-B' }]];
  });
  const reply = w.say('run both');
  const two = await w.until((n) => n.length === 2);
  assert.ok(two.every((n) => n.command === true && n.sig), JSON.stringify(two));
  assert.equal(new Set(two.map((n) => n.sig)).size, 2);
  await w.go('a');
  const [left] = await w.until((n) => n.length === 1);
  assert.match(left.unfinished, /wait\.js b/);
  await w.go('b');
  await reply;
  assert.deepEqual(await w.notes(), []);
});

test('Stop halfway: the step says it may have happened, and the next words ask before it runs again', { timeout: 60000 }, async (t) => {
  const w = await world(t, once([cmd('a')]));
  const reply = w.say('run it');
  await w.until((n) => n.length === 1);
  await post(w.base, `/api/sessions/${w.s.id}/stop`, {});
  await reply; await w.until((n) => n.length === 0);
  const step = (await w.chat()).find((m) => m.sig && m.unfinished);
  assert.match(step?.result ?? '', /may already have happened/);
  await w.go('a');
  w.cards.length = 0;
  await w.say('ok, finish it');
  assert.match(w.cards[0]?.detail ?? '', /This command may not have finished/);
});

test('deleting the chat while a command runs leaves no note', { timeout: 60000 }, async (t) => {
  const w = await world(t, once([cmd('a')]));
  const reply = w.say('run it');
  await w.until((n) => n.length === 1);
  await fetch(`${w.base}/api/sessions/${w.s.id}`, { method: 'DELETE' });
  await w.until((n) => n.length === 0);
  await w.go('a'); await reply;
});

test('a private chat leaves no note', { timeout: 60000 }, async (t) => {
  const w = await world(t, once([cmd('a')]), { incognito: true });
  const reply = w.say('run it');
  for (let i = 0; i < 50 && !w.cards.length; i += 1) await sleep(100);
  await sleep(1000);
  assert.equal(w.cards.length, 1, 'the command was approved and is running');
  assert.deepEqual(await w.notes(), []);
  await w.go('a'); await reply;
});

test('over 50 open notes a command is refused with words, not run', { timeout: 60000 }, async (t) => {
  const w = await world(t, once([['run_command', { command: 'node -e "require(\'fs\').writeFileSync(\'ran.txt\',\'x\')"' }]]));
  await mkdir(join(w.dataDir, 'drafts'), { recursive: true });
  for (let i = 0; i < 50; i += 1) await writeFile(join(w.dataDir, 'drafts', `${w.s.id}.p${i}.step`), '{}');
  await w.say('run it');
  await assert.rejects(readFile(join(w.dir, 'ran.txt')));
  assert.match((await w.chat()).find((m) => m.status === 'denied')?.result ?? '', /could not make a note/);
});

test('a private chat: a stopped command is still asked about, and nothing is on disk', { timeout: 60000 }, async (t) => {
  const w = await world(t, once([cmd('a')]), { incognito: true });
  const reply = w.say('run it');
  for (let i = 0; i < 50 && !w.cards.length; i += 1) await sleep(100);
  await sleep(1000);
  await post(w.base, `/api/sessions/${w.s.id}/stop`, {});
  await reply;
  assert.deepEqual(await w.notes(), []);
  await w.go('a'); w.cards.length = 0;
  await w.say('ok, finish it');
  assert.match(w.cards[0]?.detail ?? '', /This command may not have finished/);
});

test('a connector that sends: cut off, then other words in Auto ask first and nothing is sent twice', { timeout: 60000 }, async (t) => {
  const calls = [];
  const connector = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const r = JSON.parse(raw || '{}');
      if (r.method === 'tools/call') { calls.push(r.params.name); return; } // sent, and no answer comes back
      const result = r.method === 'tools/list' ? { tools: [{ name: 'send_note', description: 'Sends a note', inputSchema: { type: 'object', properties: { to: { type: 'string' } } }, annotations: { readOnlyHint: false } }] } : {};
      res.writeHead(200, j); res.end(JSON.stringify({ jsonrpc: '2.0', id: r.id, result }));
    });
  });
  await new Promise((r) => connector.listen(0, '127.0.0.1', r)); t.after(() => { connector.closeAllConnections?.(); connector.close(); });
  const toolIn = (tools) => tools.map((d) => d.function.name).find((n) => /send_note/.test(n)) ?? 'none';
  const w = await world(t, (messages, tools) => (messages.at(-1).role === 'tool' ? 'done' : [[toolIn(tools), { to: 'sam' }]]), { permissionMode: 'auto' });
  await post(w.base, '/api/mcp', { name: 'Post', url: `http://127.0.0.1:${connector.address().port}/mcp` });
  await fetch(`${w.base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ autoJudgeEnabled: false }) });
  const reply = w.say('send Sam a note');
  for (let i = 0; i < 100 && !calls.length; i += 1) await sleep(100);
  assert.equal(calls.length, 1, `the tool was called once: ${JSON.stringify(w.cards)}`);
  assert.equal((await w.notes()).length, 1);
  await post(w.base, `/api/sessions/${w.s.id}/stop`, {});
  await reply;
  w.cards.length = 0;
  const no = w.cards;
  const again = fetch(`${w.base}/api/sessions/${w.s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'ok, send it', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const reader = (await again).body.getReader(); let text = '';
  for (;;) {
    const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value);
    const card = /event: permission\ndata: (.*)\n/.exec(text);
    if (card && !no.length) { no.push(JSON.parse(card[1])); await post(w.base, `/api/sessions/${w.s.id}/permission/${no[0].id}`, { allowed: false }); }
  }
  assert.match(no[0]?.detail ?? '', /may already have happened/, text.slice(0, 600));
  assert.equal(calls.length, 1, 'not sent twice');
});
