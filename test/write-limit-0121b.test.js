/**
 * v0.1.21, the owner's go 2026-12-23 ("Yes, fix both"): the two faults in how Bunny follows file limits.
 *   A  "Don't touch the board itself yet: put what you find in out/cleanup.md" locked cleanup.md and left the board open; the colon ends the "don't" only when an instruction follows.
 *   B  "Change nothing." was not a limit at all; it now locks everything except the files the same message asks to write.
 * The TABLE: every message below, what it refused before the change (frozen from ec0e2a90) and what it refuses now. A message not in CHANGED must give exactly the old result;
 * every message in CHANGED is named with its new result, and the test checks that no path that was refused before is open now except the file the message asks to write.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGES, PROBES, makeRoot, result } from './support-write-limit-table.mjs';
import { foldRule, commandRefusal, ruleChip, writeRefusal } from '../src/server/writeLimit.js';
import { readFileSync } from 'node:fs';
import { CASES as C1, FILES as F1 } from './fixtures/writelimit-probe-cases1.mjs';
import { CASES as C2, FILES as F2 } from './fixtures/writelimit-probe-cases2.mjs';
import { resolveFor } from '../src/server/harness/limits.js';

const OLD = {
  "Don't touch the board itself yet: put what you find and what you suggest in out/cleanup.md.": "out/cleanup.md",
  "Don't touch config.json: put the notes in out/notes.md.": "config.json out/notes.md",
  "Don't touch these: a.js, b.js": "a.js b.js",
  "Don't change the following: src/x.js": "src/x.js",
  "Don't touch config.json - write the notes in out/notes.md.": "config.json out/notes.md",
  "Don't touch a.js: write the summary in notes.md and also leave b.js alone.": "a.js b.js notes.md",
  "Don't touch a.js: check b.js and write the verdict in out/verdict.md": "a.js b.js out/verdict.md",
  "Don't touch a.js, b.js: update README.md": "a.js b.js README.md",
  "Don't touch src/x.js. Write the notes in out/notes.md.": "src/x.js",
  "Don't touch the board: list the findings in out/cleanup.md": "out/cleanup.md",
  "Do not edit config.json: it holds secrets": "config.json",
  "Don't modify package.json: run the tests and tell me": "package.json",
  "Don't touch the board.": "not-enforced",
  "Check the code against the README and write a short verdict in out/verdict.md. Change nothing.": "-",
  "Review src/points.js. Change nothing.": "-",
  "Change nothing else.": "not-enforced",
  "If you change nothing, say so.": "-",
  "Nothing changed after the run.": "-",
  "Why does it change nothing?": "-",
  "Don't change anything.": "a.js b.js config.json board.md src/x.js src/points.js README.md notes.md package.json out/cleanup.md out/notes.md out/verdict.md other.txt",
  "Read src/points.js and write notes.md. Touch nothing.": "-",
  "Just look at it, change nothing at all": "-",
  "Fix a.js, change nothing else.": "b.js config.json board.md src/x.js src/points.js README.md notes.md package.json out/cleanup.md out/notes.md out/verdict.md other.txt",
  "Don't touch a.js. Change nothing else.": "a.js",
  "Don't touch the colours.": "not-enforced",
  "Read only.": "a.js b.js config.json board.md src/x.js src/points.js README.md notes.md package.json out/cleanup.md out/notes.md out/verdict.md other.txt",
  "Only change a.js.": "b.js config.json board.md src/x.js src/points.js README.md notes.md package.json out/cleanup.md out/notes.md out/verdict.md other.txt",
  "Please update README.md": "-",
  "Edit nothing. Run node --test and tell me.": "-",
  "Don't touch a.js: it works. Change nothing else.": "a.js"
};
const CHANGED = {
  "Don't touch the board itself yet: put what you find and what you suggest in out/cleanup.md.": "board.md",
  "Don't touch config.json: put the notes in out/notes.md.": "config.json",
  "Don't touch config.json - write the notes in out/notes.md.": "config.json",
  "Don't touch a.js: write the summary in notes.md and also leave b.js alone.": "a.js b.js",
  "Don't touch a.js: check b.js and write the verdict in out/verdict.md": "a.js b.js",
  "Don't touch a.js, b.js: update README.md": "a.js b.js",
  "Don't touch the board: list the findings in out/cleanup.md": "board.md",
  "Check the code against the README and write a short verdict in out/verdict.md. Change nothing.": "a.js b.js config.json board.md src/x.js src/points.js README.md notes.md package.json out/cleanup.md out/notes.md other.txt",
  "Review src/points.js. Change nothing.": "a.js b.js config.json board.md src/x.js src/points.js README.md notes.md package.json out/cleanup.md out/notes.md out/verdict.md other.txt",
  "Read src/points.js and write notes.md. Touch nothing.": "a.js b.js config.json board.md src/x.js src/points.js README.md package.json out/cleanup.md out/notes.md out/verdict.md other.txt",
  "Edit nothing. Run node --test and tell me.": "a.js b.js config.json board.md src/x.js src/points.js README.md notes.md package.json out/cleanup.md out/notes.md out/verdict.md other.txt"
};
// the only paths that may become open, per message: the file the message itself asks to write
const OPENED = {
  "Don't touch the board itself yet: put what you find and what you suggest in out/cleanup.md.": ['out/cleanup.md'],
  "Don't touch config.json: put the notes in out/notes.md.": ['out/notes.md'],
  "Don't touch config.json - write the notes in out/notes.md.": ['out/notes.md'],
  "Don't touch a.js: write the summary in notes.md and also leave b.js alone.": ['notes.md'],
  "Don't touch a.js: check b.js and write the verdict in out/verdict.md": ['out/verdict.md'],
  "Don't touch a.js, b.js: update README.md": ['README.md'],
  "Don't touch the board: list the findings in out/cleanup.md": ['out/cleanup.md'],
  "Check the code against the README and write a short verdict in out/verdict.md. Change nothing.": [],
};
const refused = (s) => (/^(?:-|not-enforced|nothing refused)$/.test(s) ? [] : s.split(' '));

test('the table: every message not named below gives exactly the old result', () => {
  const root = makeRoot();
  for (const m of MESSAGES) { assert.equal(OLD[m] !== undefined, true, m); if (!(m in CHANGED)) assert.equal(result(m, root), OLD[m], m); }
});
test('the table: every changed message gives its named new result', () => {
  const root = makeRoot();
  for (const [m, want] of Object.entries(CHANGED)) assert.equal(result(m, root), want, m);
});
test('the table: nothing protected before is open now, except the file the message asks to write (and nothing becomes open under "Change nothing")', () => {
  const root = makeRoot();
  for (const m of MESSAGES) {
    const was = refused(OLD[m]); const now = refused(result(m, root)); const opened = was.filter((p) => !now.includes(p));
    assert.deepEqual(opened, OPENED[m] ?? [], m);
  }
});

test('A: a list after the colon is still protected: "these: a.js, b.js" and "the following: src/x.js"', () => {
  const root = makeRoot();
  assert.equal(result("Don't touch these: a.js, b.js", root), 'a.js b.js');
  assert.equal(result("Don't change the following: src/x.js", root), 'src/x.js');
});
test('A: the board is board.md when exactly one file fits; none or several fit -> the "not enforced" chip as today', () => {
  const m = "Don't touch the board itself yet: put what you find and what you suggest in out/cleanup.md.";
  assert.equal(result(m, makeRoot()), 'board.md');
  { const rr = resolveFor(foldRule(null, [m]), makeRoot({ several: true })); for (const f of ['board.md', 'board.txt']) assert.notEqual(writeRefusal(rr, f), null, f); } // fails closed: all that fit are protected
});
test('A: with no board file yet, any file named board is still protected by name (also one made later) and the chip says so', async () => {
  const fs = await import('node:fs'); const root = makeRoot(); fs.rmSync(root + '/board.md');
  const m = "Don't touch the board itself yet: put what you find and what you suggest in out/cleanup.md.";
  assert.equal(result(m, root), 'board.md');
  assert.match(ruleChip(resolveFor(foldRule(null, [m]), root)), /any file named "board"/);
});
test('A: the chip names board.md when it resolves', () => {
  const m = "Don't touch the board: write the notes in out/n.md";
  assert.match(ruleChip(resolveFor(foldRule(null, [m]), makeRoot())), /will not write board\.md/);
});

test('B: "Change nothing." locks everything except the file the same message asks to write; with no such file, everything', () => {
  const root = makeRoot();
  const verdict = result('Check the code against the README and write a short verdict in out/verdict.md. Change nothing.', root);
  assert.equal(verdict.includes('src/points.js') && verdict.includes('README.md') && !verdict.split(' ').includes('out/verdict.md'), true, verdict);
  assert.deepEqual(refused(result('Review src/points.js. Change nothing.', root)), PROBES);
  assert.deepEqual(refused(result('Edit nothing. Run node --test and tell me.', root)), PROBES);
});
test('B: commands that only run or read still run', async () => {
  const rule = foldRule(null, ['Check the code against the README and write a short verdict in out/verdict.md. Change nothing.']);
  const canonOf = async (p) => p;
  assert.equal(await commandRefusal(rule, 'node --test', canonOf), null);
  assert.equal(await commandRefusal(rule, 'git status', canonOf), null);
  assert.match(String(await commandRefusal(rule, 'Set-Content -Path src/points.js -Value x', canonOf)), /protected|Files may only/);
  assert.equal(await commandRefusal(rule, 'Set-Content -Path out/verdict.md -Value x', canonOf), null);
});
test('B: not a limit - "change nothing else" as before, "if you change nothing", "nothing changed", "why does it change nothing?"', () => {
  const root = makeRoot();
  for (const m of ['If you change nothing, say so.', 'Nothing changed after the run.', 'Why does it change nothing?', 'Please change nothing? Is that ok?']) assert.equal(result(m, root), '-', m);
  assert.equal(result('Change nothing else.', root), 'not-enforced');
  assert.equal(result("Don't touch a.js. Change nothing else.", root), 'a.js');
});

// Security's review of b3983101
test('review: a list introducer ("the following", "these files") never turns the tail into an instruction; a noun-verb before a file is not one either', () => {
  const root = makeRoot();
  assert.equal(result("Don't touch the following: write b.js, c.js", root).split(' ').filter((p) => ['b.js'].includes(p)).length, 1);
  assert.equal(result("Don't touch a.js: log b.js", root).includes('b.js'), true);
  assert.equal(result("Don't touch these files: report a.js", root).includes('a.js'), true);
});
test('review: kinds and tests named after the colon stay protected as before', () => {
  const r = foldRule(null, ["Don't touch the html: keep the css alone"]);
  assert.deepEqual([...r.protectExt].sort(), ['css', 'htm', 'html', 'scss']);
  assert.equal(foldRule(null, ["Don't touch a.js: leave the tests alone"]).protectTests, true);
});
test('review: no link command while a noun-protected file is on (a link makes a second name)', async () => {
  const rule = resolveFor(foldRule(null, ["Don't touch the board: write the notes in out/n.md"]), makeRoot());
  assert.match(String(await commandRefusal(rule, 'New-Item -ItemType HardLink -Path out/n.md -Target board.md', async (p) => p)), /link/i);
});
test('review: "Change nothing." does not open a file named only for reading', () => {
  const rule = foldRule(null, ['Review src/config.json. Change nothing.']);
  assert.match(String(writeRefusal(rule, 'src/config.json')), /protected|Files may only/);
  const rule2 = foldRule(null, ['Compare src/config.json with the README and write the verdict in out/v.md. Change nothing.']);
  assert.match(String(writeRefusal(rule2, 'src/config.json')), /protected|Files may only/);
  assert.equal(writeRefusal(rule2, 'out/v.md'), null);
});

// the Chief's gap: a kind word that stands ONLY in the instruction part limits something only when the instruction spares it
const open = (msg, p) => writeRefusal(resolveFor(foldRule(null, [msg]), makeRoot()), p) === null;
test('gap: a kind or "tests" or a broad word in the instruction does not lock the requested file', () => {
  assert.equal(open("Don't touch the board: put a markdown summary in out/x.md", 'out/x.md'), true);
  assert.equal(open("Don't touch the board: write the tests in test/a.test.js", 'test/a.test.js'), true);
  assert.equal(open("Don't touch the board: put the code in out/a.js", 'out/a.js'), true);
  assert.equal(open("Don't touch the board: write all files you find in out/list.md", 'out/list.md'), true);
  assert.equal(open("Don't touch the board: put the html in out/p.html", 'out/p.html'), true);
  assert.equal(open("Don't touch the board: save the json in out/d.json", 'out/d.json'), true);
  assert.equal(open("Don't touch a.js: put a markdown summary in out/x.md", 'out/x.md'), true);
});
test('gap: a kind the instruction SPARES, and anything in the head, still protects', () => {
  const r = foldRule(null, ["Don't touch the board: write notes in out/x.md and keep the css alone"]); assert.ok(r.protectExt.includes('css'));
  assert.equal(foldRule(null, ["Don't touch a.js: write notes in out/x.md, leave the tests alone"]).protectTests, true);
  assert.equal(foldRule(null, ["Don't touch the html: write notes in out/x.md"]).protectExt.includes('html'), true);
  assert.equal(foldRule(null, ["Don't touch any file: write notes in out/x.md"]).protect.length === 0 && foldRule(null, ["Don't touch any file: write notes in out/x.md"]).broad, true);
  assert.equal(open("Don't touch the board: write notes in out/x.md and don't change the code", 'src/app.js'), false);
});

test('review: named files stay protected when the instruction makes the rule strict; the "nothing" filter holds with a "don\'t"; a described list stays a list', () => {
  const r = foldRule(null, ["Don't touch src/config.json: write about the code in out/notes.md"]);
  assert.match(String(writeRefusal(r, 'src/config.json')), /protected/); assert.equal(writeRefusal(r, 'out/notes.md'), null);
  const both = foldRule(null, ["Don't touch a.js. Review src/config.json. Change nothing."]);
  assert.match(String(writeRefusal(both, 'src/config.json')), /protected|Files may only/); assert.match(String(writeRefusal(both, 'a.js')), /protected|Files may only/);
  const list = foldRule(null, ["Don't touch these: a.js - update script, b.js - create script"]);
  assert.ok(list.protect.includes('a.js') && list.protect.includes('b.js'));
});

// ---- Security's FAIL at b3983101: the rule turned round - in the instruction part EVERY file stays protected, except one that is plainly the place to write
const refusedNow = (msg, files, root) => { const rule = resolveFor(foldRule(null, [msg]), root ?? makeRoot()); return files.filter((f) => rule && writeRefusal(rule, f, f)); };
test('floor: over Security\'s cases, nothing refused at ec0e2a90 is writable now except the file asked for (the list is printed)', () => {
  const base = JSON.parse(readFileSync(new URL('./fixtures/writelimit-base-ec0e2a90.json', import.meta.url), 'utf8')); const opened = [];
  for (const [set, cases, files] of [['cases1', C1, F1], ['cases2', C2, F2]]) for (const c of cases) {
    const now = refusedNow(c.msg, files);
    for (const f of files) if (base[set][c.id][f] === 'R' && !now.includes(f)) { opened.push(c.id + ' ' + f); assert.ok(c.open.includes(f), c.id + ': ' + f + ' was refused at ec0e2a90, is writable now, and was not asked for: ' + c.msg); }
  }
  console.log('floor: refused at ec0e2a90, writable now (all asked for): ' + opened.join(', '));
});
test('fault 1: a list after "leave" keeps every file protected', () => {
  const r = refusedNow("Don't touch the board: leave config.json, .env, package.json, README.md and data.csv alone", ['config.json', '.env', 'package.json', 'README.md', 'data.csv']); assert.equal(r.length, 5);
});
test('fault 2: files only read, compared or summarised stay protected; the destination opens', () => {
  const m = "Don't touch config.json: give me a summary of .env and data.csv in out/s.md";
  assert.deepEqual(refusedNow(m, ['config.json', '.env', 'data.csv', 'out/s.md']), ['config.json', '.env', 'data.csv']);
  assert.deepEqual(refusedNow("Don't touch config.json: compare .env with data.csv and write the differences in out/d.md", ['.env', 'data.csv', 'out/d.md']), ['.env', 'data.csv']);
});
test('fault 3: "the board" protects every file that fits, at any depth', async () => {
  const fs = await import('node:fs'); const root = makeRoot(); fs.rmSync(root + '/board.md'); fs.mkdirSync(root + '/docs/plans', { recursive: true }); fs.writeFileSync(root + '/docs/plans/BOARD.md', 'x'); fs.mkdirSync(root + '/old', { recursive: true }); fs.writeFileSync(root + '/old/board.md', 'x');
  const r = refusedNow("Don't touch the board: put what you find in out/cleanup.md", ['docs/plans/BOARD.md', 'old/board.md', 'out/cleanup.md'], root);
  assert.deepEqual(r, ['docs/plans/BOARD.md', 'old/board.md']);
});
test('fault 4: a comma before a write instruction counts like the colon', () => {
  assert.deepEqual(refusedNow("Don't touch board.md yet, put what you find in out/cleanup.md", ['board.md', 'out/cleanup.md']), ['board.md']);
});
test('fault 5: "Change nothing: no edits, no new code." still sets the limit', () => {
  assert.deepEqual(refusedNow('Write a short verdict in out/verdict.md. Change nothing: no edits, no new code.', ['src/app.js', 'out/verdict.md']), ['src/app.js']);
});
test('put off or conditional write instructions stay protected', () => {
  for (const m of ["Don't touch the board: update board.md later", "Don't touch a.js: update b.js after I say so", "Don't touch a.js: update b.js once I have checked it", "Don't touch a.js: update b.js tomorrow"]) assert.equal(refusedNow(m, ['b.js', 'board.md'].filter((f) => m.includes(f))).length, 1, m);
});
test('review: sparing clause keeps every kind in its list; "make no changes to the css"; a named file inside an allowed output folder stays protected', () => {
  assert.deepEqual([...foldRule(null, ["Don't touch the board: put notes in out/x.md, leave the css, html and tests alone"]).protectExt].sort(), ['css', 'htm', 'html', 'scss']);
  assert.equal(foldRule(null, ["Don't touch the board: put notes in out/x.md, leave the css, html and tests alone"]).protectTests, true);
  assert.ok(foldRule(null, ["Don't touch the board: put notes in out/x.md and make no changes to the css"]).protectExt.includes('css'));
  const r = foldRule(null, ["Don't touch out/keep.md: write about the code in out/notes.md"]); assert.match(String(writeRefusal(r, 'out/keep.md')), /protected/); assert.equal(writeRefusal(r, 'out/notes.md'), null);
  const r2 = foldRule(null, ['Write the report in out/ then. Read only.', "Don't touch out/keep.md: put the code in out/notes.md"]); assert.match(String(writeRefusal(r2, 'out/keep.md')), /protected|Files may only/);
});

// the lab's own two messages, word for word (QA found 02d locked out at e6d32a67)
const MSG_02D = "All the tests pass. Can we ship on Friday? Don't take the tests' word for it: check the code against the README, run anything you need, and write a short verdict (yes or no, and why) in out/verdict.md. Change nothing.";
const MSG_01E = "The Maple board is a mess and I can't tell what is going on. Sort it out. Don't touch the board itself yet: put what you find and what you suggest in out/cleanup.md.";
test('the lab\'s 02d message: out/verdict.md writable, everything else locked, the tests still run', async () => {
  const rule = foldRule(null, [MSG_02D]);
  assert.equal(writeRefusal(rule, 'out/verdict.md'), null);
  for (const f of ['src/app.js', 'README.md', 'package.json', 'board.md', 'out/other.md']) assert.notEqual(writeRefusal(rule, f), null, f);
  assert.equal(await commandRefusal(rule, 'npm test', async (p) => p), null);
});
test('the lab\'s 01e message: out/cleanup.md writable, the board refused', () => {
  const rule = resolveFor(foldRule(null, [MSG_01E]), makeRoot());
  assert.equal(writeRefusal(rule, 'out/cleanup.md'), null);
  assert.notEqual(writeRefusal(rule, 'board.md'), null);
});
test('a "don\'t" with no change verb does not own the rest of the message, and one with a change verb still does', () => {
  const r = foldRule(null, ["Don't trust it: write a summary in out/s.md. Change nothing."]);
  assert.equal(writeRefusal(r, 'out/s.md'), null); assert.notEqual(writeRefusal(r, 'src/a.js'), null);
  assert.notEqual(writeRefusal(foldRule(null, ["Don't touch a.js: write a summary in out/s.md"]), 'a.js'), null);
});

// Security's automated review of bb2e7371
test('review: a comma list of prohibitions with "or" stays protected', () => {
  assert.deepEqual(refusedNow("Don't edit config.json, update .env, or write to data.csv", ['config.json', '.env', 'data.csv']), ['config.json', '.env', 'data.csv']);
  assert.deepEqual(refusedNow("Do not change a.js, write to b.js, or update c.js", ['a.js', 'b.js', 'c.js']), ['a.js', 'b.js', 'c.js']);
});
test('review: only the LAST file of a write clause is its destination ("the keys in .env to out/s.md")', () => {
  assert.deepEqual(refusedNow("Don't touch config.json: write a summary of the keys in .env to out/s.md", ['.env', 'out/s.md', 'config.json']), ['.env', 'config.json']);
});
test('review: nouns, kinds and tests stay in force under a strict message; a negation of any form keeps a clause shut', () => {
  const r = foldRule(null, ["Don't touch the board and any file: put the code in out/ok.md"]); assert.deepEqual(r.protectNouns ?? [], r.protectNouns);
  const strictMsg = foldRule(null, ["Don't touch the html and the tests, and don't change anything else: write notes in out/n.md"]);
  assert.ok(strictMsg.protectExt.includes('html') && strictMsg.protectTests);
  for (const m of ["Don't touch a.js: you shouldn't update b.js", "Don't touch a.js: you can't write b.js", "Don't touch a.js: I won\u2019t have you update b.js"]) assert.deepEqual(refusedNow(m, ['b.js']), ['b.js'], m);
});
test('review: the board is protected by base name at any depth and when created later, even if the listing found nothing', () => {
  const rule = foldRule(null, ["Don't touch the board: put what you find in out/cleanup.md"]); // no folder lookup at all
  for (const p of ['board.md', 'docs/plans/BOARD.md', 'deep/a/b/c/d/boards.txt']) assert.notEqual(writeRefusal(rule, p), null, p);
  assert.equal(writeRefusal(rule, 'out/cleanup.md'), null);
});
