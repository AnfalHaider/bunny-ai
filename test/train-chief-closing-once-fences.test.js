import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropRepeatedParagraphs as once } from '../src/server/repeatedText.js';

const FENCE = '```';
const count = (text) => (text.match(/Changed\s*:/g) ?? []).length;

test('two sample summaries inside a code block stay exactly as they are', () => {
  const sample = `Here is the format:\n\n${FENCE}\nChanged: a.\nChecked: b.\nLeft: none.\n\nChanged: c.\nChecked: d.\nLeft: none.\n${FENCE}\n\nDone.`;
  assert.equal(once(sample), sample);
});

test('a code block between or after real groups keeps the whole reply as it is', () => {
  const groups = 'Changed: a.\n\nChecked: b.\n\nLeft: nothing.\n\n';
  const between = `${groups}${FENCE}\nx = 1\n${FENCE}\n\nChanged: a and c.\n\nChecked: b and d.\n\nLeft: nothing.`;
  assert.equal(once(between), between);
});

test('a normal glued reply still ends with one group', () => {
  const glued = 'Changed: a.\n\nChecked: b.\n\nLeft: nothing.Changed: a and c.\n\nChecked: b and d.\n\nLeft: nothing.';
  assert.equal(count(once(glued)), 1);
});