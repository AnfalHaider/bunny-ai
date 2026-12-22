/**
 * 0.1.21 lab run r2-0121-b / 04-brainstorm-1: a false "not done" on a step that asks questions when three were asked and answered ("Not sure yet." each)
 * and the step text was cut mid-sentence. (The trimming of a second closing summary was taken out again: it lost real text. 0.1.22 stops it at its cause.)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractChecklist } from '../src/server/harness/checklist.js';
import { answered } from '../src/server/harness/askGate.js';
import { afterTool } from '../src/server/harness/afterTool.js';

test('a dangling "and when you have enough" is not part of the ask step', () => {
  const items = extractChecklist(['I want to think through a new note-taking app with you. Ask me questions one at a time, and when you have enough, write a short spec in out/spec.md. Do not write code.']);
  const texts = items.map((i) => i.text);
  assert.ok(texts.includes('Ask me questions one at a time'), JSON.stringify(texts));
  assert.ok(texts.some((t) => /^write a short spec/i.test(t)), JSON.stringify(texts));
});

test('an ask step is done once a question was answered, even when every answer was "Not sure yet."', () => {
  const ctx = { chatId: 'c-fix-sum', root: null, typed: ['Ask me questions one at a time, then write the spec.'], state: { tasks: [{ text: 'Ask me questions one at a time', done: false, state: 'doing' }], asked: [], sources: [] } };
  answered(ctx, { question: 'How should notes link?' }, { text: 'Not sure yet.' });
  afterTool(ctx, 'read_file', { path: 'idea.md' }, '1: x');
  assert.equal(ctx.state.tasks[0].done, true);
  const none = { chatId: 'c-fix-sum2', root: null, typed: ['Ask me questions'], state: { tasks: [{ text: 'Ask me questions one at a time', done: false, state: 'doing' }], asked: [], sources: [] } };
  afterTool(none, 'read_file', { path: 'idea.md' }, '1: x');
  assert.equal(none.state.tasks[0].done, false, 'no question answered: not done');
});

// ---- Security's findings on 1f2f4f5f ----
test('N1: only a real "not sure" answer counts as asked: a skipped card or an empty answer does not', () => {
  const mk = (id) => ({ chatId: id, root: null, typed: ['x'], state: { tasks: [], asked: [], sources: [] } });
  const skipped = mk('c-n1a'); answered(skipped, { question: 'q?' }, { skipped: true });
  assert.equal(skipped.state.askedUnsure ?? 0, 0);
  const empty = mk('c-n1b'); answered(empty, { question: 'q?' }, { text: '' });
  assert.equal(empty.state.askedUnsure ?? 0, 0);
  const real = mk('c-n1c'); answered(real, { question: 'q?' }, { text: 'Not sure yet.' });
  assert.equal(real.state.askedUnsure, 1);
});

// ---- Tech Lead's complete rule ----
test('TL: only a trailing ", and when/once/if/after/until …" leaves the step; other conditions stay', () => {
  const texts = (s) => extractChecklist([s]).map((i) => i.text);
  assert.ok(texts('Deploy when the build is green, then check the site.').some((t) => /^Deploy when the build is green/i.test(t)));
  assert.ok(texts('Check the logs until the error stops, and write notes.md.').some((t) => /until the error stops/i.test(t)));
  assert.ok(texts('Ask me questions one at a time, and when you have enough, write a short spec in out/spec.md.').includes('Ask me questions one at a time'));
});
