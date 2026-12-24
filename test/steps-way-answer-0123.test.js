import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepKind, answeredBy, extractChecklist, gaps, finishCheck, planResult, taskUpdate } from '../src/server/harness/checklist.js';
import { emptyState } from '../src/server/harness/index.js';

// v0.1.23 B1: a step that only asks for a manner is never reported; a "tell me / list" step is judged on the reply only when that can be told; real work is as before.
const ctxFor = (typed, tasks = [], extra = {}) => { const state = emptyState(); state.checklist = extractChecklist(typed); state.tasks = tasks; return { workMode: 'code', permissionMode: 'ask', typed, state, root: null, ...extra }; };

test('a manner and nothing else is not a step: keep / stay / be, make it / them / everything, plus a quality word', () => {
  for (const t of ['Keep it neutral', 'Keep it short.', 'Be brief', 'Stay polite', 'Keep the tone friendly', 'Make it concise', 'Make everything consistent', 'Keep it short and clear', 'Be clear, honest and kind']) assert.equal(stepKind(t), 'way', t);
});

test('everything else stays a step (when in doubt it is a step): countable work, real jobs, our own test-prompt phrases', () => {
  for (const t of ['Make three pages for the shop', 'Make five tests for the parser', 'Make every page responsive', 'Make at most five changes', 'Make Friday the release day',
    'Make seven rows', 'Make one row per day', 'Make Saturday the first day', 'Make the build', 'Make a backup copy', 'Make sure the tests pass', 'Make it responsive', 'Make it faster', 'Be sure to run the tests',
    'Keep a note of it', 'Keep the old files', 'Keep what is there already', 'Stay in the repo folder', 'Write out/plan.md', 'Run the tests', 'Report in out/qa-report.md', 'Update the same file']) assert.notEqual(stepKind(t), 'way', t);
  const typed = ["Make next month's cleaning plan in out/plan.md, one entry per room, kitchen to garage. Keep it neutral."];
  const texts = extractChecklist(typed).map((i) => i.text);
  assert.ok(texts.some((x) => /one entry per room/.test(x)), 'the long step is kept whole: ' + JSON.stringify(texts));
  assert.ok(!texts.some((x) => /^Keep it neutral$/.test(x)), 'only the manner is dropped');
  const typed2 = ['Add the migration, the route and controller action, and a test for each rule'];
  assert.equal(extractChecklist(typed2).filter((i) => i.kind === 'step').length >= 1, true);
});

test("the Tech Lead's seventeen phrases that must stay steps", () => {
  for (const t of ['Make three pages for the shop', 'Make five tests for the parser', 'Make two versions of the logo', 'Make 3 variants of the logo', 'Make one page per product', 'Make one table per sprint',
    'Make one chart for each region', 'Make every page responsive', 'Make each button bigger', 'Make only the header blue', 'Make at most five changes', 'Make Friday the release day',
    'Make a table of the prices', 'Make a page per product', 'Make an index of every page', 'Make a folder per month', 'Make a copy of the old file']) assert.notEqual(stepKind(t), 'way', t);
});

test('a manner step is never reported "not done", even when the model wrote it itself and never ticked it', () => {
  const ctx = ctxFor(['Write the summary in out/s.md. Keep it short.'], [{ text: 'Write the summary in out/s.md', done: true, state: 'done' }, { text: 'Keep it short', done: false, state: 'todo' }]);
  assert.deepEqual(gaps(ctx).filter((g) => /Keep it short/.test(g)), []);
});

test('a "tell me / list" step: answered, left out, or cannot tell (no judgement)', () => {
  assert.equal(stepKind('tell me what changed'), 'answer');
  assert.equal(stepKind('List every failure found (where, which kind)'), 'answer');
  for (const t of ['Show me the diff', 'Give each task an owner', 'Name the file x', 'List files in repo/ to find the docs']) assert.equal(stepKind(t), null, t);
  const good = 'Changed: added the checkbox to settings.html and a test in test/settings.test.js.\n\nChecked: 14 tests pass.\n\nLeft: nothing.';
  assert.equal(answeredBy(good, 'tell me what changed'), true);
  assert.equal(answeredBy('Done.', 'tell me what changed'), false, 'too short');
  assert.equal(answeredBy('Changed: x\nChecked: y\nLeft: nothing', 'tell me what changed'), false, 'labels alone are not an answer');
  assert.equal(answeredBy('I could not work out what changed in the project, so there is nothing more to report here.', 'tell me what changed'), false, '"could not" is not an answer');
  assert.equal(answeredBy('Unable to say which files disagreed because nothing was opened for that part of the job.', 'tell me which files disagreed'), false);
  assert.equal(answeredBy('The release word is the owner\'s own and only the owner types it, nothing more to add here.', 'tell me who types the release word'), null, 'prose with nothing concrete: cannot tell');
  assert.equal(answeredBy(good, 'tell me what changed in test/settings.test.js'), true, 'a concrete item the step did not name (settings.html) is enough');
  assert.equal(answeredBy('It changed test/settings.test.js and that is all that there is to say about it, really.', 'tell me what changed in test/settings.test.js'), null, 'only what the step itself named: cannot tell');
  const list = '- login.js line 7: missing check\n- cart.js line 12: wrong total\n- app.js line 3: dead button';
  assert.equal(answeredBy(list, 'List every failure found (where, which kind)'), true);
  assert.equal(answeredBy('Found one problem: login.js line 7 is missing a check on the password, nothing else was wrong.', 'List every failure found (where, which kind)'), false, 'a list needs two or more items; no length way out');
  assert.equal(answeredBy('Found some problems in the code, all described elsewhere in the project folder, as asked.', 'List every failure found'), false, 'three comma parts with nothing concrete in them are not findings');
  assert.equal(answeredBy('Found some problems, all described elsewhere.', 'List every failure found'), false, 'one clause: not a list');
  assert.equal(answeredBy(undefined, 'tell me what changed'), null, 'no reply text given');
});

test('a file name in a "saved to / wrote / created" sentence is not an answer; list items must each hold something concrete', () => {
  const only = 'Everything is finished and the work is complete as asked. The summary was saved to out/summary.md for you.';
  assert.equal(answeredBy(only, 'tell me what changed'), null, 'the only concrete thing is where it was saved: cannot tell');
  assert.equal(answeredBy('Changed: added the checkbox to settings.html and a test.\nSaved to out/summary.md.', 'tell me what changed'), true, 'a concrete item outside the saved-to sentence');
  assert.equal(answeredBy('Wrote out/a.md and created out/b.md with the findings listed in them.', 'List every finding'), false, 'saved-to lines are not items');
  assert.equal(answeredBy('- the login is slow\n- the form looks odd\n- the button is small', 'List every problem'), false, 'bullets with nothing concrete in them are not findings');
  assert.equal(answeredBy('- login.js line 7 is slow\n- the form looks odd\n- cart.js line 3 is wrong', 'List every problem'), true, 'two bullets of three hold something concrete');
  assert.equal(answeredBy('slow, odd and small', 'List every problem'), false, 'a short line of plain words');
});

test('a file name in a "saved to / wrote / created" sentence is not an answer; list items must each hold something concrete', () => {
  const only = 'Everything is finished and the work is complete as asked. The summary was saved to out/summary.md for you.';
  assert.equal(answeredBy(only, 'tell me what changed'), null, 'the only concrete thing is where it was saved: it does not count, so nothing can be told');
  assert.equal(answeredBy('Changed: added the checkbox to settings.html and a test.\nSaved to out/summary.md.', 'tell me what changed'), true, 'a concrete item outside the saved-to sentence');
  assert.equal(answeredBy('Wrote out/a.md and created out/b.md with the findings listed in them, as asked.', 'List every finding'), false, 'saved-to lines are not items');
  assert.equal(answeredBy('- the login is slow\n- the form looks odd\n- the button is small', 'List every problem'), false, 'bullets with nothing concrete in them are not findings');
  assert.equal(answeredBy('- login.js line 7 is slow\n- the form looks odd\n- cart.js line 3 is wrong', 'List every problem'), true, 'two of three bullets hold something concrete');
  assert.equal(answeredBy('slow, odd and small', 'List every problem'), false, 'a short line of plain words');
});

test('a step with "if" is never judged: whether anything did not fit is a fact only the model knows', () => {
  assert.equal(answeredBy('Everything fits together, the two drafts agree on all the points.', 'Tell me at the end if anything did not fit together'), null);
});

test('through the end check: an answered "tell me" step is not reported, a left-out one is, with true words, an unclear one is not', () => {
  const typed = ['Fix the bug in src/a.js and tell me what changed.'];
  const tasks = [{ text: 'Fix the bug in src/a.js', done: true, state: 'done' }];
  const ctx = () => ctxFor(typed, tasks);
  const said = 'Changed: fixed the off-by-one in src/a.js so the total is right.\n\nChecked: ran the tests.\n\nLeft: nothing.';
  assert.deepEqual(gaps(ctx(), said).filter((g) => /tell me what changed/.test(g)), []);
  assert.match(gaps(ctx(), 'Done.').join(' '), /the reply does not answer "tell me what changed"/);
  assert.deepEqual(gaps(ctx()).filter((g) => /tell me/.test(g)), [], 'no reply given: silent');
  assert.equal(typeof finishCheck(ctx(), said), 'object');
});

test('the answer to update_tasks names the steps Bunny added; unchanged when it added none', () => {
  const four = [{ text: 'Run the tests', done: false }, { text: 'Save out/qa-report.md', done: false }, { text: 'tell me what changed', done: false }, { text: 'List every failure found (where, which kind)', done: false }];
  assert.match(planResult(four, 1), /^The person now sees your plan\. Bunny added 3 steps from the request that your list left out: "Save out\/qa-report\.md"; "tell me what changed"; "List every failure found/);
  assert.equal(planResult(four, 4), 'The person now sees your plan.');
  assert.match(planResult(four.slice(0, 2), 1), /Bunny added 1 step from the request/);
  assert.equal(planResult([], undefined), 'The person now sees your plan.');
  assert.doesNotMatch(planResult(four, 1), /Mark|done with update_tasks|of 4 done/, 'no request to tick, no count');
});

// review (LOW), decided: no code change. taskUpdate adds what the model left out only AFTER the model's own steps (merged = [...next, added...]), so planResult's "the last N" is exactly the added ones, whatever order the model sent them in.
test('taskUpdate puts the steps Bunny adds at the end, so planResult names the added ones and no others', () => {
  const typed = ['Run the tests. Save out/qa-report.md. List every failure found (where, which kind). Tell me what changed.'];
  for (const sent of [[{ text: 'Run the tests', state: 'todo' }], [{ text: 'Tell me what changed', state: 'todo' }, { text: 'Run the tests', state: 'doing' }], [{ text: 'Do something else first', state: 'todo' }, { text: 'Run the tests', state: 'todo' }]]) {
    const c = ctxFor(typed, []); const r = taskUpdate(c, { tasks: sent });
    const out = r.args.tasks; const added = out.length - sent.length;
    assert.ok(added > 0, 'something was added');
    assert.deepEqual(out.slice(0, sent.length).map((x) => x.text.toLowerCase()), sent.map((x) => x.text.toLowerCase()), 'the model\'s own steps stay first, in its order');
    const said = planResult(out, sent.length);
    for (const x of out.slice(-added)) assert.ok(said.includes(x.text.slice(0, 20)), `named: ${x.text}`);
    for (const x of out.slice(0, sent.length)) assert.ok(!said.includes(`"${x.text}"`), `not named as added: ${x.text}`);
  }
});

// review (MEDIUM): a short reply is judged like any other; nothing, or a bare "Done.", is still no answer
test('answeredBy: short true answers are answered (or cannot tell), never "left out"; empty and a bare Done are no answer', () => {
  assert.equal(answeredBy('It is in src/a.js, line 4.', 'tell me where the bug is'), true);
  assert.equal(answeredBy('The total is 1,545.10.', 'tell me the total'), true);
  assert.equal(answeredBy('Two tests fail: totals and refunds.', 'tell me which tests fail'), null, 'no digit, no file: cannot tell, so no nudge and no note');
  assert.equal(answeredBy('- src/a.js line 4\n- src/b.js line 9', 'List every problem'), true, 'a short two-bullet list');
  assert.equal(answeredBy('It is the owner\'s.', 'tell me who types the release word'), null, 'short prose with nothing concrete: cannot tell, not left out');
  assert.equal(answeredBy('', 'tell me what changed'), false);
  assert.equal(answeredBy('Done.', 'tell me what changed'), false);
  assert.equal(answeredBy('Ok, done!', 'tell me what changed'), false);
  assert.equal(answeredBy('Changed: x', 'tell me what changed'), false, 'a label with one letter is no answer');
  assert.equal(answeredBy('I could not find it.', 'tell me where the bug is'), false, 'a could-not sentence is still not an answer');
  assert.equal(answeredBy('slow, odd', 'List every problem'), false, 'a list step still needs two items that hold something');
});
