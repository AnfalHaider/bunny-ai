// A chat's title from its first message ends at a word; a suggested message that was cut off by the limit is not offered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleFrom } from '../src/server/sessions.js';
import { suggestionLines } from '../src/server/suggestLines.js';

test('a title is the first line, cut after a whole word and marked, never in the middle of one', () => {
  assert.equal(titleFrom('  Fix the login page  '), 'Fix the login page');
  assert.equal(titleFrom('Plan the week\nand list what is late'), 'Plan the week');
  const long = titleFrom('Please look through every invoice in the folder and tell me which ones are overdue by more than a week');
  assert.equal(long, 'Please look through every invoice in the folder and tell me…');
  assert.ok(long.length <= 60);
  assert.equal(titleFrom('x'.repeat(80)), `${'x'.repeat(59)}…`); // one very long word is cut where the room ends
  assert.equal(titleFrom('   '), '');
});

test('suggestions: one a line without numbers or quotes; an answer cut off loses its unfinished line', () => {
  assert.deepEqual(suggestionLines('1. Show an example\n- "What next?"\n\n* Explain it\nFourth one', {}), ['Show an example', 'What next?', 'Explain it']);
  assert.deepEqual(suggestionLines('Show an example\nWhat should I do ab', { finish: 'length' }), ['Show an example']);
  assert.deepEqual(suggestionLines('Show an example\nWhat should I do ab', { unended: true }), ['Show an example']);
  assert.deepEqual(suggestionLines('Show an example\nWhat next?\n', { finish: 'length' }), ['Show an example', 'What next?']); // the last line was ended
  assert.deepEqual(suggestionLines(`${'long '.repeat(30)}\nShort one`, {}), ['Short one']);
});
