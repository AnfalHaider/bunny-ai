import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropRepeatedParagraphs as once } from '../src/server/repeatedText.js';

// Shortened real replies (invented data).
const glued = 'Changed: Created out/spec.md, a short spec.\n\nChecked: Read idea.md and notes.md.\n\nLeft: No open items; the spec is saved.Changed: Created out/spec.md, a short spec based on idea.md and notes.md.  \n\nChecked: Read the two files; no code written.  \n\nLeft: Nothing.\n\nBunny\'s check: not done: step not done: "Tell me at the end".';
const notChecked = 'Changed: Updated out/audit.md.  \nChecked: Read index.html; verified each issue (broken link, dead Export button).  \nLeft: No further items pending.Not checked: No package.json was found, so no automated check can be run.\nChanged: Nothing changed.\nChecked: No build files found.\nLeft: Nothing left.Changed: Updated out/audit.md with file and line references.  \nChecked: Confirmed audit.md names every issue.  \nLeft: Nothing left.';
const alone = 'Changed: Created out/chronology.txt.\nChecked: Read contract.txt.\nLeft: Open questions: whether the $750 final payment was paid, and the exact deposit amount.Changed:\nAdded the chronology.\n\nChecked:\nRead the files again.\n\nLeft:\nNothing';
const count = (text) => (text.match(/Changed\s*:/g) ?? []).length;

test('glued groups leave one, and Bunny\'s check stays last', () => {
  const out = once(glued);
  assert.equal(count(out), 1);
  assert.match(out, /based on idea\.md and notes\.md/);
  assert.equal((out.match(/Bunny's check:/g) ?? []).length, 1);
  assert.match(out.split('\n\n').at(-1), /^Bunny's check: not done/);
});
test('a group starting with "Not checked:"; what only an earlier group said is kept', () => {
  const out = once(notChecked);
  assert.equal(count(out), 1);
  assert.match(out, /dead Export button/);
  assert.match(out, /Not checked: No package\.json/);
  assert.match(out, /file and line references/);
});
test('headings alone on a line; an open question only in an earlier group is kept', () => {
  const out = once(alone);
  assert.equal(count(out), 1);
  assert.match(out, /\$750 final payment was paid/);
});
test('normal replies stay exactly as they are', () => {
  const one = 'Changed: out/spec.md.\n\nChecked: read it back.\n\nLeft: nothing.';
  const list = 'Released.\n\nChanged: the login page.\nChanged: the footer.\nChanged: the header.';
  for (const text of [one, list, 'Plain answer.', '']) assert.equal(once(text), text);
});
