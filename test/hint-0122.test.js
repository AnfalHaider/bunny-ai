// v0.1.22 fix 7: the hint after a failed edit follows from the real error: text no longer there is not "list the folder to see the real name".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolErrorText } from '../src/server/chat.js';

const hint = (m) => toolErrorText(m).split('Next step: ')[1];

test('old text not found in a file: read the file again and copy the exact lines; never "list the folder"', () => {
  for (const m of [
    'old_text was not found in board.md. new_text is already in the file, so this edit may be done already: read the file before trying again.',
    'old_text was not found in f.txt',
    "edit 2's old_text was not found in f.txt. Nothing was changed",
  ]) {
    assert.match(hint(m), /^Read the file again/, m);
    assert.doesNotMatch(hint(m), /List the folder|real name/, m);
    assert.match(toolErrorText(m), new RegExp(`^ERROR: ${m.slice(0, 20).replace(/[.*+?^${}()|[\]\\']/g, '\\$&')}`));
  }
});

test('a missing FILE still gets the listing hint, and the other hints are unchanged', () => {
  for (const m of ['The tool failed: ENOENT no such file x.js', 'No such file: notes.md', 'path does not exist: a/b.txt', 'could not find the file x']) assert.match(hint(m), /^List the folder to see the real name/, m);
  assert.match(hint('old_text appears 3 times in a.js'), /^Read the file again and add lines around the snippet/);
  assert.match(hint('request timed out'), /^Try once more/);
  assert.match(hint('odd'), /^Read the message, change something/);
});

test('"not found" in a text that is not an edit miss is still a missing file', () => {
  assert.match(hint('workspace folder not found'), /^List the folder/);
  assert.match(hint('A page was not found in the archive'), /^List the folder/, 'only old_text misses change the hint');
});
