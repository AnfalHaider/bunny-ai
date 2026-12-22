/**
 * 0.1.21 lab run r2-0121-b / 04-brainstorm-1: two closing summaries glued into one reply ("Left: nothing.Changed: ..."), and a false
 * "not done" on a step that asks questions when three were asked and answered ("Not sure yet." each) and the step text was cut mid-sentence.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropRepeatedParagraphs } from '../src/server/repeatedText.js';
import { extractChecklist } from '../src/server/harness/checklist.js';
import { answered } from '../src/server/harness/askGate.js';
import { afterTool } from '../src/server/harness/afterTool.js';

test('only the LAST closing summary of a reply stays, also when two are glued with no gap', () => {
  const glued = 'Changed: wrote out/spec.md with a short spec.  \nChecked: listed the out folder.  \nLeft: nothing.Changed: chose note linking first.  \nChecked: verified out/spec.md.  \nLeft: the sync backend choice.';
  assert.equal(dropRepeatedParagraphs(glued), 'Changed: chose note linking first.  \nChecked: verified out/spec.md.  \nLeft: the sync backend choice.');
  const withText = 'I looked at the idea first.\n\nChanged: a.\nChecked: b.\nLeft: nothing.\n\nOne more thing before I go.\n\nChanged: c.\nChecked: d.\nLeft: e.';
  const out = dropRepeatedParagraphs(withText);
  assert.match(out, /I looked at the idea first\./);
  assert.match(out, /One more thing before I go\./);
  assert.match(out, /Changed: c\./);
  assert.doesNotMatch(out, /Changed: a\./);
  assert.equal((out.match(/Changed:/g) ?? []).length, 1);
  const one = 'Changed: x.\nChecked: y.\nLeft: z.';
  assert.equal(dropRepeatedParagraphs(one), one);
  assert.equal(dropRepeatedParagraphs('The word Changed: appears here once.'), 'The word Changed: appears here once.');
});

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
