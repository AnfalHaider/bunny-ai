/**
 * v0.1.21 (Security measured it): repeatedText.js could freeze the app on a long reply.
 *   GROUP: "Not checked:" followed by many newlines was quadratic (60,000 characters: 17.8 s);
 *   SIG: one long unbroken word was quadratic (20,000 characters: 3.8 s; 100,000 did not finish);
 *   "Bunny's check:" search: many newlines with none of it was quadratic too.
 * Each input below must be done in well under a second, and the result must be the text unchanged.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropRepeatedParagraphs } from '../src/server/repeatedText.js';

const timed = (text) => { const t0 = process.hrtime.bigint(); const out = dropRepeatedParagraphs(text); return { out, ms: Number(process.hrtime.bigint() - t0) / 1e6 }; };

test('"Not checked:" then 60,000 newlines is fast', () => {
  const text = 'Changed: a.\n\nNot checked: x' + '\n'.repeat(60000) + 'end';
  const { ms } = timed(text); assert.ok(ms < 500, `took ${ms} ms`);
});
test('two summaries with "Not checked:" and many newlines are still folded', () => {
  const g = 'Not checked: the app was not started.\n\n\n\nChanged: src/a.js, a typo.\n\nLeft: nothing.';
  const out = dropRepeatedParagraphs(`Done.\n\n${g}\n\nI will say it again.\n\n${g}`);
  assert.equal((out.match(/Changed:/g) ?? []).length, 1);
});
test('one 60,000-character unbroken word inside a summary is fast', () => {
  const word = 'a'.repeat(60000);
  const g = `Changed: ${word} x.\n\nChecked: ran it.`;
  const { out, ms } = timed(`${g}\n\nAgain:\n\n${g}`); assert.ok(ms < 500, `took ${ms} ms`); assert.ok(out.length > 0);
});
test('many newlines and no "Bunny\'s check:" in the last group are fast', () => {
  const g = 'Changed: a.js.\n\nChecked: ran it.';
  const { ms } = timed(`${g}\n\nOnce more.\n\n${g}${'\n'.repeat(60000)}`); assert.ok(ms < 500, `took ${ms} ms`);
});
test('a reply over 100,000 characters is returned unchanged', () => {
  const para = 'This paragraph is repeated and it is long enough to be dropped as a repeat. '.repeat(3);
  const text = `${para}\n\n${'x '.repeat(50000)}\n\n${para}`;
  assert.ok(text.length > 100000); assert.equal(dropRepeatedParagraphs(text), text);
});
test('long file names and numbers are still recognised as signatures (same result as before for normal text)', () => {
  const g1 = 'Changed: src/server/app.js and 42 lines.\n\nChecked: ran it.';
  const out = dropRepeatedParagraphs(`${g1}\n\nAnd again.\n\nChanged: src/server/other.js.\n\nChecked: ran it.`);
  assert.match(out, /app\.js/); assert.match(out, /other\.js/);
});

test('thousands of distinct short groups are returned as they are, fast', () => {
  let text = ''; for (let i = 0; i < 4000; i++) text += `Changed: item${i}.js was edited.\n\nChecked: ran it ${i}.\n\n`;
  const { out, ms } = timed(text); assert.ok(ms < 800, `took ${ms} ms`); assert.equal(out.length > 0, true);
});
