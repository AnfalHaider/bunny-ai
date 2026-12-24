// v0.1.23 B: read_file takes a list of paths. Each is a read of its own through the same runner; one refusal does not stop the others;
// the answer stays under the one-result cap; a file not shown whole is named and is NOT recorded as read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readMany, MAX_READ_PATHS } from '../src/server/readMany.js';
import { RESULT_LIMIT } from '../src/server/chat.js';
import { afterTool } from '../src/server/harness/afterTool.js';

const CALL = { name: 'read_file', arguments: '{}' };
const rig = (files, { refuse = {}, boom = {} } = {}) => {
  const ran = [], recorded = [];
  const runPart = async (c) => { const p = JSON.parse(c.arguments).path; ran.push(p); if (boom[p]) throw new Error(boom[p]); if (refuse[p]) return refuse[p]; return files[p] ?? `ERROR: ${p} does not exist`; };
  const recordPart = (c, out) => { recorded.push(JSON.parse(c.arguments).path); return out; };
  return { ran, recorded, runPart, recordPart };
};

test('several paths: each runs as a single read in order, each is headed by its path, each is recorded as read', async () => {
  const r = rig({ 'a.md': '1: alpha', 'b.md': '1: beta' });
  const out = await readMany(['a.md', 'b.md'], CALL, r.runPart, r.recordPart);
  assert.deepEqual(r.ran, ['a.md', 'b.md']); assert.deepEqual(r.recorded, ['a.md', 'b.md']);
  assert.match(out, /=== a\.md ===\n1: alpha/); assert.match(out, /=== b\.md ===\n1: beta/); assert.ok(out.indexOf('a.md') < out.indexOf('b.md'));
});
test('one refused path (a rule, an error text, a throw) is named as refused and the others still come; refused ones are not recorded as read', async () => {
  const r = rig({ 'a.md': '1: ok', 'c.md': '1: fine' }, { refuse: { 'b.md': 'Blocked by your permission rule x.' }, boom: { 'd.md': 'too big for this' } });
  const out = await readMany(['a.md', 'b.md', 'd.md', 'c.md', 'gone.md'], CALL, r.runPart, r.recordPart);
  assert.match(out, /=== b\.md ===\nRefused: Blocked by your permission rule/); assert.match(out, /=== d\.md ===\nRefused: too big/); assert.match(out, /=== gone\.md ===\nRefused: ERROR/);
  assert.deepEqual(r.recorded, ['a.md', 'c.md']); assert.match(out, /1: fine/);
});
test('the total stays under the cap: what does not fit whole is named as not shown and is not recorded as read', async () => {
  const big = (c) => `1: ${c.repeat(30_000)}`;
  const r = rig({ 'a.md': big('a'), 'b.md': big('b'), 'c.md': '1: small' });
  const out = await readMany(['a.md', 'b.md', 'c.md'], CALL, r.runPart, r.recordPart);
  assert.ok(out.length <= RESULT_LIMIT, `${out.length} over the cap`);
  assert.match(out, /Not shown[^\n]*b\.md/); assert.doesNotMatch(out.split('[Not shown')[0], /=== b\.md/);
  assert.deepEqual(r.recorded, ['a.md', 'c.md'], 'b.md did not fit and is not read; the small c.md after it still fits and is');
});
test('a first file as big as the cap is shown alone, the rest named as not shown', async () => {
  const r = rig({ 'a.md': `1: ${'a'.repeat(RESULT_LIMIT - 20)}`, 'b.md': '1: x' });
  const out = await readMany(['a.md', 'b.md'], CALL, r.runPart, r.recordPart);
  assert.deepEqual(r.recorded, ['a.md']); assert.match(out, /Not shown[^\n]*b\.md/);
});
test('a picture result (an object) is not mixed in: named as not shown, not recorded', async () => {
  const r = rig({ 'a.md': '1: x', 'p.png': { content: 'words', images: [{}] } });
  const out = await readMany(['a.md', 'p.png'], CALL, r.runPart, r.recordPart);
  assert.deepEqual(r.recorded, ['a.md']); assert.match(out, /Not shown[^\n]*p\.png/);
});
test('more than the most allowed: the extra ones are named as not read and never run', async () => {
  const files = {}; const names = []; for (let i = 0; i < MAX_READ_PATHS + 3; i += 1) { names.push(`f${i}.md`); files[`f${i}.md`] = `1: ${i}`; }
  const r = rig(files); const out = await readMany(names, CALL, r.runPart, r.recordPart);
  assert.equal(r.ran.length, MAX_READ_PATHS); assert.match(out, new RegExp(`Not read, at most ${MAX_READ_PATHS}[^\\n]*f${MAX_READ_PATHS}\\.md`));
});
test('the harness counts only the shown files as read (afterTool is fed by recordPart)', async () => {
  const ctx = { chatId: 'c-many', root: 'C:/nowhere', typed: ['x'], state: { tasks: [] } };
  const files = { 'a.md': `1: ${'a'.repeat(40_000)}`, 'b.md': `1: ${'b'.repeat(40_000)}` };
  const recordPart = (c, out) => { afterTool(ctx, 'read_file', JSON.parse(c.arguments), out); return out; };
  await readMany(['a.md', 'b.md'], CALL, async (c) => files[JSON.parse(c.arguments).path], recordPart);
  const read = (ctx.state.b?.readFiles ?? []).map((p) => String(p).replace(/\\/g, '/'));
  assert.ok(read.some((p) => p.endsWith('a.md'))); assert.ok(!read.some((p) => p.endsWith('b.md')), 'b.md was cut out and does not count as read (so "Not opened yet" still names it)');
});
test('the tool says it takes a list, the list is not required to carry a path, and the folder listing says it too; the runner routes a list call', async () => {
  const src = readFileSync(new URL('../src/server/workspace.js', import.meta.url), 'utf8');
  assert.match(src, /paths: \{ type: 'array'/); assert.match(src, /read_file takes several files in one step/);
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /Array\.isArray\(a\.paths\)\) return runOne\(call\)/); assert.match(app, /readMany\(list, call, runPart, recordPart\)/);
});

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';
test('the real workspace: read_file has a paths list and needs no path; list_files says it takes several; a lone path still works; no path says so', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'bunny-many-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'a.md'), 'alpha'); writeFileSync(join(root, 'b.md'), 'beta');
  const ws = createWorkspace(root);
  const list = await ws.run('list_files', {}); assert.match(list, /read_file takes several files/);
  assert.match(await ws.run('read_file', { path: 'a.md' }), /1: alpha/);
  await assert.rejects(() => ws.run('read_file', {}), /needs "path"/);
  const one = await ws.run('list_files', { path: '.' }); assert.match(one, /a\.md/);
});
