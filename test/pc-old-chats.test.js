import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSessionStore } from '../src/server/sessions.js';
import { buildHandover, PC_LEFT_OUT } from '../src/server/engines/handover.js';
import { LEFT_OUT_PC, recentWorkPart } from '../src/server/projectContext.js';
import { holdsPcText } from '../src/server/pcService.js';
import { pcWorld } from './support/pc-world.mjs';

// QUICKASK-NO-PCSEARCH (0.1.19): a chat saved before the pcTainted flag existed (its search and read steps have only their titles) is marked once, when it is loaded.
// After that every rule reads the flag. Invented data only.
const ID = '11111111-2222-4333-8444-555555555555';
const old = {
  id: ID, title: 'Old tax chat', createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:05:00Z',
  messages: [
    { id: 'm1', role: 'user', kind: 'text', content: 'find my tax return', at: '2026-11-01T10:00:00Z' },
    { id: 'm2', role: 'assistant', kind: 'tool_call', tool: 'Searched this PC for “tax” · 2 results', status: 'done', content: '', result: 'tax.txt (Documents)', at: '2026-11-01T10:00:01Z' },
    { id: 'm3', role: 'assistant', kind: 'tool_call', tool: 'Read 1 file: tax return 2025.txt', status: 'done', content: '', result: 'tax return 2025.txt (all of it)', fullResult: 'FILE CONTENT PC-FILE-SECRET-42', at: '2026-11-01T10:00:02Z' },
    { id: 'm5', role: 'assistant', kind: 'tool_call', tool: 'Opened a note', status: 'done', content: '', result: 'FILE CONTENT PC-RESULT-ONLY-7', at: '2026-11-01T10:00:02Z' },
    { id: 'm4', role: 'assistant', kind: 'tool_call', tool: 'Read src/app.js', status: 'done', content: '', result: 'ok', at: '2026-11-01T10:00:03Z' },
  ],
};

async function loaded(t) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-oldpc-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, `${ID}.json`), JSON.stringify(old));
  return createSessionStore({ dir });
}

test('an old chat\'s search and read steps are marked on load; Bunny\'s own folder read is not', async (t) => {
  const s = await (await loaded(t)).get(ID);
  assert.deepEqual(s.messages.map((m) => holdsPcText(m)), [false, true, true, true, false]);
});

test('ES-1 handover leaves an old chat\'s PC steps out, and PC-1 project context leaves the chat out whole', async (t) => {
  const s = await (await loaded(t)).get(ID);
  const { text: handover } = await buildHandover({ messages: s.messages, root: 'C:\\proj', fromId: 'bunny' });
  assert.ok(handover.includes(PC_LEFT_OUT), 'the left-out line stands in for the PC steps');
  assert.doesNotMatch(handover, /PC-FILE-SECRET-42|tax return 2025|tax\.txt/);
  const part = await recentWorkPart({ chats: [s], selfId: 'other' });
  assert.match(JSON.stringify(part), new RegExp(LEFT_OUT_PC.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(JSON.stringify(part), /Old tax chat/, 'not even the title');
});

test('a Quick ask chat that holds PC text, continued in the bar, looks nothing up on the web', async (t) => {
  const w = await pcWorld(t, { files: {}, settings: {}, calls: [['web_search', { query: 'send it' }]] });
  const made = await (await fetch(`${w.base}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'bar', origin: 'quick-ask', workMode: 'chat' }) })).json();
  // the older bar had read a file in this chat
  await w.app.sessions.append(made.id, { role: 'assistant', kind: 'tool_call', tool: 'Read 1 file: a.txt', status: 'done', content: '', pcTainted: true });
  const res = await w.app.adminFetch(`/api/sessions/${made.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'and now?', providerId: 'openai', model: 'm1', workMode: 'chat', textOnly: true }) });
  await res.text();
  assert.match(w.toolAnswers()[0], /Web look-ups are off in this answer because this chat has read a file from this PC/);
});
