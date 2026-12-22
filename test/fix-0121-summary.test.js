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

// ---- Security's findings on 1f2f4f5f ----
test('S1: an earlier summary with no Left line loses only the summary: a warning after it stays', () => {
  const t = 'Changed: a\nChecked: b\n\nWarning: I could not save x; the file is protected.\n\nChanged: c\nChecked: d\nLeft: e';
  const out = dropRepeatedParagraphs(t);
  assert.match(out, /Warning: I could not save x; the file is protected\./);
  assert.doesNotMatch(out, /Changed: a/);
  assert.match(out, /Changed: c/);
  // a summary followed directly by a plain line: that line is not part of the summary
  const t2 = 'Changed: a\nChecked: b\nNote: the build was skipped.\nChanged: c\nLeft: nothing';
  assert.match(dropRepeatedParagraphs(t2), /Note: the build was skipped\./);
  // list items under a summary go with it
  const t3 = 'Changed:\n- one\n- two\nLeft: nothing\n\nChanged: three\nLeft: nothing';
  assert.equal(dropRepeatedParagraphs(t3).includes('- one'), false);
});

test('S1b: an earlier "Left: something not done" goes only if the last summary says it too; "Left: nothing" always goes', () => {
  const kept = dropRepeatedParagraphs('Changed: a.\nLeft: the sync backend is not chosen.\n\nChanged: b.\nLeft: nothing.');
  assert.match(kept, /Left: the sync backend is not chosen\./, 'the last summary does not say it: the line stays');
  assert.doesNotMatch(kept, /Changed: a\./);
  const said = dropRepeatedParagraphs('Changed: a.\nLeft: the sync backend is not chosen.\n\nChanged: b.\nLeft: The sync backend is not chosen');
  assert.equal((said.match(/sync backend/g) ?? []).length, 1);
  const none = dropRepeatedParagraphs('Changed: a.\nLeft: nothing.\n\nChanged: b.\nLeft: x.');
  assert.doesNotMatch(none, /nothing/);
});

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
test('TL: a lone "Changed:" is never cut: a changelog and a one-line report stay byte for byte', () => {
  const log = '## 1.2.0\nChanged: the parser.\n\n## 1.1.0\nChanged: the lexer.\n';
  assert.equal(dropRepeatedParagraphs(log), log);
  const rep1 = 'Report\nChanged: three files.\nSomething else\nChanged: one more.';
  assert.equal(dropRepeatedParagraphs(rep1), rep1);
  // a full summary followed by a lone Changed: line: nothing is cut either (the last must be a summary too)
  const mixed = 'Changed: a.\nChecked: b.\nLeft: nothing.\n\nChanged: only this line.';
  assert.equal(dropRepeatedParagraphs(mixed), mixed);
});

test('TL: a run is label lines with the list items and indented lines under them; a list after Left goes or stays as a whole; ~~~ is a fence', () => {
  const t = 'Changed: a.\nChecked: b.\nLeft:\n- sync backend\n- tests\n\nChanged: c.\nChecked: d.\nLeft:\n- sync backend\n- tests\n- docs';
  const out = dropRepeatedParagraphs(t);
  assert.equal((out.match(/- sync backend/g) ?? []).length, 1, 'the earlier list went whole (the last says it too)');
  assert.match(out, /Changed: c\./);
  const stays = dropRepeatedParagraphs('Changed: a.\nLeft:\n- the sync backend\n\nChanged: c.\nLeft: nothing.');
  assert.match(stays, /- the sync backend/);
  const fenced = '~~~\nChanged: a.\nChecked: b.\n~~~\n\nChanged: c.\nChecked: d.';
  assert.equal(dropRepeatedParagraphs(fenced), fenced);
  const indented = 'Changed: a.\n  more about a\nChecked: b.\nLeft: nothing.\n\nChanged: c.\nLeft: nothing.';
  assert.doesNotMatch(dropRepeatedParagraphs(indented), /more about a/);
});

test('TL: only a trailing ", and when/once/if/after/until …" leaves the step; other conditions stay', () => {
  const texts = (s) => extractChecklist([s]).map((i) => i.text);
  assert.ok(texts('Deploy when the build is green, then check the site.').some((t) => /^Deploy when the build is green/i.test(t)));
  assert.ok(texts('Check the logs until the error stops, and write notes.md.').some((t) => /until the error stops/i.test(t)));
  assert.ok(texts('Ask me questions one at a time, and when you have enough, write a short spec in out/spec.md.').includes('Ask me questions one at a time'));
});

test('S1b (Chief): Ali is not Sara: an earlier Left goes only when it says nothing or the same item is in the last Left', () => {
  const t = 'Changed: a.\nLeft: email to Ali not sent\n\nChanged: b.\nLeft: email to Sara not sent';
  assert.match(dropRepeatedParagraphs(t), /email to Ali not sent/);
  const same = dropRepeatedParagraphs('Changed: a.\nLeft: Email to Ali not sent.\n\nChanged: b.\nLeft:  email  to ali not sent');
  assert.equal((same.match(/ali not sent/gi) ?? []).length, 1);
});
