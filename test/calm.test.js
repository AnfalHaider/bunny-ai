/** The calmer view: what folds in a long job, the first sentence of a thought, and each thought kept with its steps. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstSentence, foldPlan, restThinking } from '../src/ui/calm.js';
import { createSessionStore } from '../src/server/sessions.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const t_ = (status = 'done', extra = false) => ({ tool: true, status, extra });
const cut = { tool: false };

test('a job of 8 steps or fewer is left as it is', () => {
  assert.deepEqual(foldPlan([t_(), t_(), t_(), t_(), cut, t_(), t_(), t_(), t_()]), []);
});

test('over 8 steps, older finished runs fold; the newest, a failed step and a step with a card stay rows', () => {
  const rows = [t_(), t_(), t_('failed'), t_(), t_(), cut, t_(), t_('done', true), t_(), cut, t_(), t_()];
  assert.deepEqual(foldPlan(rows), [[0, 1], [3, 4]]);
  assert.deepEqual(foldPlan([cut, t_()], 20), [], 'the newest run stays open');
});

test('steps already folded still count', () => {
  assert.deepEqual(foldPlan([cut, t_(), t_(), cut, t_()], 7), [[1, 2]]);
});

test('the first sentence of a thought, on one line, about 80 characters, never the sentence already above', () => {
  assert.equal(firstSentence('Three links point to a renamed page. Then more.'), 'Three links point to a renamed page.');
  assert.equal(firstSentence(`**Plan**\n${'word '.repeat(40)}`), 'Plan');
  const long = firstSentence(`${'word '.repeat(40)}.`);
  assert.ok(long.length <= 81 && long.endsWith('…') && !long.includes('wor…'), long);
  assert.equal(firstSentence('I will read the file. Now.', 'I will read the file.'), '');
});

test('the thinking already shown before its steps is not shown again with the answer', async (t) => {
  assert.deepEqual(restThinking({ thinking: 'one. two. three.', thinkingMs: 9000 }, [{ thought: 'one. ', thoughtMs: 4000 }, { thought: 'two. ', thoughtMs: 2000 }]), { thinking: 'three.', thinkingMs: 3000 });
  assert.equal(restThinking({ thinking: 'one. ' }, [{ thought: 'one. ' }]).thinking, '');
  assert.equal(restThinking({ thinking: 'other' }, [{ thought: 'one. ' }]).thinking, 'other');
  const dir = await mkdtemp(join(tmpdir(), 'bunny-calm-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const sessions = createSessionStore({ dir });
  const { id } = await sessions.create({ title: 'x' });
  const step = (await sessions.append(id, { role: 'assistant', kind: 'tool_call', tool: 'Read a', status: 'done', content: '', thought: 'x'.repeat(5000), thoughtMs: 1200 })).messages.at(-1);
  assert.deepEqual([step.thought.length, step.thoughtMs], [5000, 1200]);
});
