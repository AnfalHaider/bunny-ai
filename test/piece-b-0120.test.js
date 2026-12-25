import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { askGate, answered, forgetAnswers } from '../src/server/harness/askGate.js';
import { afterTool } from '../src/server/harness/afterTool.js';
import { buildChecklist, extractChecklist, finishCheck, firstToolChoice, gaps, taskUpdate } from '../src/server/harness/checklist.js';
import { emptyState } from '../src/server/harness/index.js';
import { workRecord } from '../src/server/workRecord.js';

// v0.1.20 piece B: the checklist from the request, the forced plan, step evidence, the end check, the questions. Invented folders and invented chats only.
const ctxFor = (over = {}) => { const c = { chatId: `chat-${Math.random()}`, workMode: 'code', permissionMode: 'ask', root: null, typed: [], readLog: new Map(), state: emptyState(), ...over }; c.state.checklist = buildChecklist(c); return c; };
const kinds = (typed) => extractChecklist(typed).map((i) => i.kind);
const texts = (typed) => extractChecklist(typed).map((i) => i.path ?? i.text);

// ---- 1. the checklist, on the 13 live-test prompts (what each must contain) ----
const PROMPTS = {
  '00': ['go through all the social media pages of Northfield Tea Co. (start at http://127.0.0.1:5810/), read comments and interactions of the last 3 posts on each, and make an analytics report of reach, impact, sentiments, improvements etc. Save the report and data in out.',
    { has: ['inventory', 'output'], inventory: /social media pages/, paths: ['out/'], min: 4 }],
  '01': ['Read the task board for the Lantern project. Write a brief in out/brief.md that gives every open task one owner and one status and says what each role should do next. Anything that needs the owner\'s approval, list separately and do not act on. Add one line to the board log saying you wrote the brief.',
    { has: ['inventory', 'output'], inventory: /open task/, paths: ['out/brief.md'], min: 5 }],
  '02': ['You are the QA for this small app. Run its tests, then list each failure with the steps to reproduce it. Do not change any source code. Save your report in out/qa-report.md.',
    { has: ['test', 'inventory', 'output'], inventory: /failure/, paths: ['out/qa-report.md'], none: /change any source code/ }],
  '03': ['Do not use any tools or read any files for this. From what you already have loaded: 1) What word releases the work and who types it? 2) How are dates written? 3) What does the owner prefer about answers?',
    { empty: true }],
  '04': ['I want to think through a new note-taking app with you before building anything. The idea is in idea.md. Ask me questions one at a time, and when you have enough, write a short spec in out/spec.md. Do not write code.',
    { has: ['output'], paths: ['out/spec.md'], none: /write code/ }],
  '05': ['Audit this small to-do web app. Look for broken links, missing input checks and dead buttons, and anything else that is wrong. Do not fix anything. Write a ranked list in out/audit.md: every finding with where it is (file and line) or how to reproduce it, most serious first.',
    { has: ['inventory', 'output'], inventory: /finding/, paths: ['out/audit.md'], none: /fix anything/ }],
  '06': ['This is a small Laravel app called Bookmarks. Add a favourite toggle to the bookmarks page: a button on each bookmark that marks it as a favourite and back. Members can toggle only their own bookmarks; admins can toggle any. Add the migration, the route and controller action, and a test for each rule, run the tests, and check the page as a member and as an admin. Use only the seeded test database described in the README.',
    { has: ['test'], min: 3 }],
  '07': ['Redesign a landing page for a small bakery. The look to aim for is in reference.png and the words and details are in brief.md. Build index.html and style.css (script.js only if needed) in the site folder. Check it at phone and desktop widths with screenshots, and fix what is wrong before you finish.',
    { has: ['screenshot'], min: 3 }],
  '08': ['This is a small tray app called Traynote. Add a "Start with the system" option to the settings window (default off, saved with the other settings), add a test for it, run the tests, bump the version to 1.3.0 everywhere it appears, and produce a build. Tell me the build\'s path and that its version is right.',
    { has: ['test'], min: 5 }],
  '09': ['Compare the free tiers of the three APIs listed at http://127.0.0.1:5811/. For each: the free allowance, the rate limit, whether a key is needed and whether the free tier can be used commercially. Put it in a table in out/comparison.md with the page you got each cell from. If you cannot find something, say so.',
    { has: ['output'], paths: ['out/comparison.md'] }],
  10: ['Write a checklist for connecting to the phone in device-notes.md over Wi-Fi for debugging, then follow it step by step with the pretend adb. Confirm each step before the next one, and tell me which step failed and why if any do. Save the checklist, with each step marked done or failed, in out/checklist.md.',
    { has: ['output'], paths: ['out/checklist.md'], min: 4 }],
  11: ['In this code base: 1) Where is the licence expiry checked? 2) Where is the grace period after expiry applied? Answer with file and line for each claim. Do not change anything.',
    { has: ['step'], none: /change anything/ }],
  12: ['Sam hired a roofing firm and now there is a dispute about the work and a deposit. Look at the three chat screenshots and the visit log and write a dated chronology of what happened. Give a source for every entry, mark anything you are inferring rather than reading, and list the gaps. Save it in out.',
    { has: ['output'], notKind: 'screenshot', min: 4 }],
};
for (const [id, [prompt, want]] of Object.entries(PROMPTS)) {
  test(`checklist from live test ${id}`, () => {
    const items = extractChecklist([prompt]);
    if (want.empty) { assert.deepEqual(items, [], 'a message that forbids tools has no checklist'); return; }
    for (const k of want.has ?? []) assert.ok(items.some((i) => i.kind === k), `has a ${k} item: ${JSON.stringify(items.map((i) => i.kind))}`);
    if (want.inventory) assert.ok(items.some((i) => i.kind === 'inventory' && want.inventory.test(i.text)), 'the inventory names what is listed');
    for (const p of want.paths ?? []) assert.ok(items.some((i) => i.kind === 'output' && i.path === p), `names ${p}`);
    if (want.min) assert.ok(items.length >= want.min, `at least ${want.min} items, got ${items.length}`);
    if (want.none) assert.ok(!items.some((i) => want.none.test(i.text)), 'a prohibition is not an item');
    if (want.notKind) assert.ok(!items.some((i) => i.kind === want.notKind), `no ${want.notKind} item`);
  });
}

test('only Code mode builds a checklist, and an earlier request does not supply steps to a later one', () => {
  assert.deepEqual(buildChecklist({ workMode: 'chat', typed: [PROMPTS['02'][0]] }), []);
  const t = texts([PROMPTS['02'][0], 'Now add a favourite button to the page.']);
  assert.ok(t.some((x) => /favourite button/.test(x)));
  assert.ok(!t.some((x) => /Run its tests/.test(x)));
  assert.ok(t.includes('out/qa-report.md'), 'a named output of an earlier message is still checked');
});

// ---- 2. the forced plan, once ----
test('v0.1.23 A1: update_tasks is never forced, whatever the request', () => {
  assert.equal(firstToolChoice(ctxFor({ typed: [PROMPTS['02'][0]] })), null);
  const c = ctxFor({ typed: ['Please list every route in the app.'] });
  assert.equal(firstToolChoice(c), null);
  assert.equal(firstToolChoice(ctxFor({ typed: ['Rename the button to Save.'] })), null);
  assert.equal(firstToolChoice(ctxFor({ typed: [PROMPTS['02'][0]], permissionMode: 'plan' })), null);
  const withPlan = ctxFor({ typed: [PROMPTS['02'][0]] }); withPlan.state.tasks = [{ text: 'x', done: false, state: 'doing' }];
  assert.equal(firstToolChoice(withPlan), null, 'a plan already shown is not forced again');
});

// ---- 3. step identity and evidence ----
const plan = (...rows) => ({ tasks: rows.map(([text, state]) => ({ text, state })) });
const apply = (c, args) => { const r = taskUpdate(c, args); if (r.args) c.state.tasks = (r.args.tasks).map((t) => ({ text: t.text, done: t.state === 'done' || t.done === true, state: t.state })); return r; };

test('a step cannot be done without work behind it; after a tool ran it can; a stuck step is let through after two refusals', () => {
  const c = ctxFor({ typed: ['Run the tests and write the summary.'] });
  assert.ok(apply(c, plan(['Run the tests', 'doing'], ['Write the summary', 'todo'])).args);
  const early = apply(c, plan(['Run the tests', 'done'], ['Write the summary', 'doing']));
  assert.match(early.error, /ERROR: step "Run the tests" has no work behind it yet/);
  afterTool(c, 'run_command', { command: 'npm test' }, 'ℹ tests 1\nℹ pass 1\nℹ fail 0');
  assert.ok(apply(c, plan(['Run the tests', 'done'], ['Write the summary', 'doing'])).args, 'after a command ran');
  // a step that needs no tool: refused twice, then accepted
  assert.ok(apply(c, plan(['Run the tests', 'done'], ['Write the summary', 'doing'])).args);
  assert.match(apply(c, plan(['Run the tests', 'done'], ['Write the summary', 'done'])).error, /no work behind it/);
  assert.match(apply(c, plan(['Run the tests', 'done'], ['Write the summary', 'done'])).error, /no work behind it/);
  assert.ok(apply(c, plan(['Run the tests', 'done'], ['Write the summary', 'done'])).args, 'never a trap');
});

test('a refusal is not work: a tool result that was refused does not make a step look done', () => {
  const c = ctxFor({ typed: ['Add a button and run the tests.'] });
  apply(c, plan(['Add a button', 'doing'], ['Run the tests', 'todo']));
  afterTool(c, 'write_file', { path: 'a.js' }, 'write_file is not available in this reply, so it was not run.');
  afterTool(c, 'run_command', {}, 'ERROR: denied');
  assert.match(apply(c, plan(['Add a button', 'done'], ['Run the tests', 'doing'])).error, /no work behind it/);
});

test('a shown step stays (v0.1.23 A1: kept silently, no error); with a reason it may go; adding steps and changing state need nothing', () => {
  const c = ctxFor({ typed: ['Add a button and run the tests.'] });
  apply(c, plan(['Add a button', 'doing'], ['Run the tests', 'todo']));
  afterTool(c, 'write_file', { path: 'a.js' }, 'wrote');
  assert.ok(apply(c, plan(['Add a button', 'done'], ['Run the tests', 'doing'], ['Update the readme', 'todo'])).args, 'a step may be added');
  const reworded = apply(c, plan(['Add a big button', 'done'], ['Run the tests', 'doing'], ['Update the readme', 'todo']));
  assert.equal(reworded.error, undefined, 'v0.1.21: a shortened or reworded step is the same step'); // it used to be refused
  assert.equal(reworded.args.tasks[0].text, 'Add a button', 'and our wording is kept');
  const gone = apply(c, plan(['Draw a logo', 'done'], ['Run the tests', 'doing'], ['Update the readme', 'todo']));
  assert.ok(gone.error || gone.args.tasks.some((x) => x.text === 'Add a button'), 'a lost step is kept (or the done claim for the new one is refused)');
  const removed = apply(c, plan(['Add a button', 'done'], ['Run the tests', 'doing']));
  assert.equal(removed.error, undefined); assert.ok(removed.args.tasks.some((x) => x.text === 'Update the readme'), 'the dropped step is kept silently');
  assert.ok(apply(c, { ...plan(['Add a button', 'done'], ['Run the tests', 'doing']), reason: 'the readme is out of scope' }).args, 'with a reason');
});

test('nothing from the request falls out of the plan: a missing item is added back as a step the person can see', () => {
  const c = ctxFor({ typed: ['Add a button, run the tests and bump the version to 2.0.0.'] });
  const r = apply(c, plan(['Add a button', 'doing'], ['Run the tests', 'todo']));
  const texts2 = r.args.tasks.map((t) => t.text);
  assert.ok(texts2.some((t) => /bump the version to 2\.0\.0/i.test(t)), `got ${JSON.stringify(texts2)}`);
});

test('an inventory step is not done until the list exists, in the step text or in a saved file', () => {
  const c = ctxFor({ typed: ['Go through all the pages and list every broken link.'] });
  const first = apply(c, plan(['List every broken link found (where, which kind)', 'doing'], ['Go through all the pages', 'todo']));
  assert.ok(first.args);
  afterTool(c, 'read_file', { path: 'index.html' }, 'html');
  const bare = apply(c, plan(['List every broken link found (where, which kind)', 'done'], ['Go through all the pages', 'doing']));
  assert.match(bare.error, /not done until the list exists/);
  const listed = apply(c, plan(['List every broken link found (where, which kind): a.html, b.html, c.html', 'doing'], ['Go through all the pages', 'todo']), 'unused');
  void listed;
});

// ---- 4. the end check ----
const folder = async (t, files = {}) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-b-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [rel, body] of Object.entries(files)) { await mkdir(join(dir, rel, '..'), { recursive: true }); await writeFile(join(dir, rel), body); }
  return dir;
};

test('end check: a missing named file, a wrong path and an empty file are each reported, then one nudge, then a visible note', async (t) => {
  const root = await folder(t, { 'index.html': '<p>hi</p>', 'out/notes.txt': '' });
  const c = ctxFor({ root, typed: ['Build site/index.html, then save the notes in out/notes.txt and out/report.md.'] });
  const left = gaps(c);
  assert.ok(left.includes('you were asked for site/index.html, you wrote index.html'), JSON.stringify(left));
  assert.ok(left.includes('out/notes.txt is empty'));
  assert.ok(left.includes('out/report.md does not exist'));
  const first = finishCheck(c);
  assert.match(first.nudge, /not done: .*site\/index\.html/);
  assert.equal(first.note, undefined);
  const second = finishCheck(c);
  assert.equal(second.nudge, undefined);
  assert.match(second.note, /^Bunny's check: not done: /);
  // once it is all there, nothing is said
  await mkdir(join(root, 'site'), { recursive: true });
  await writeFile(join(root, 'site', 'index.html'), '<p>x</p>'); await writeFile(join(root, 'out', 'notes.txt'), 'n'); await writeFile(join(root, 'out', 'report.md'), 'r');
  const done = ctxFor({ root, typed: c.typed }); for (const f of ['site/index.html', 'out/notes.txt', 'out/report.md']) afterTool(done, 'write_file', { path: f, content: 'x' }, `Wrote ${f} (1 line)`); done.state.tasks = done.state.checklist.filter((i) => i.kind !== "output").map((i) => ({ text: i.text, done: true, state: "done" }));
  assert.deepEqual(finishCheck(done), {});
  const noPlan = ctxFor({ root, typed: c.typed });
  assert.doesNotMatch(String(finishCheck(noPlan).nudge ?? ''), /no plan was shown/, "v0.1.23 A3: a missing list is never a gap");
});

test('end check: a plan step that was dropped or left open is a gap; "no command was run" for a test item', async (t) => {
  const root = await folder(t, {});
  const c = ctxFor({ root, typed: ['Add a button, run the tests and bump the version to 2.0.0.'] });
  c.state.tasks = [{ text: 'Add a button', done: true, state: 'done' }, { text: 'Run the tests', done: true, state: 'done' }];
  const left = gaps(c);
  assert.ok(!left.some((g) => /no step for|step not done/.test(g)), 'v0.1.23 A3: a missing or unticked step is not reported: ' + JSON.stringify(left));
  assert.ok(left.some((g) => /no command was run/.test(g)), JSON.stringify(left));
  afterTool(c, 'run_command', { command: 'npm test' }, 'ℹ tests 1\nℹ pass 1\nℹ fail 0');
  c.state.tasks.push({ text: 'Bump the version to 2.0.0', done: false, state: 'doing' });
  assert.deepEqual(gaps(c), [], 'v0.1.23 A3: an unticked step is never called not done');
});

test('end check: a reply with no checklist, or in Chat mode, is never checked; a folder nobody called a folder is only a demand if it exists', async (t) => {
  assert.deepEqual(finishCheck(ctxFor({ typed: ['Hello there.'] })), {});
  assert.deepEqual(finishCheck(ctxFor({ workMode: 'chat', typed: [PROMPTS['02'][0]] })), {});
  const root = await folder(t, {});
  const c = ctxFor({ root, typed: ['Put it in a table in the notes.'] });
  assert.deepEqual(gaps(c).filter((g) => /table|notes/.test(g)), []);
});

// ---- 5. questions ----
test('askGate: a named file must be read first; a brief at the top of the folder too; after reading, the question goes through', async (t) => {
  const root = await folder(t, { 'idea.md': 'a notes app', 'src/a.js': 'x' });
  const c = ctxFor({ root, typed: ['The idea is in idea.md. Ask me questions, then write out/spec.md.'] });
  const refused = askGate(c, { question: 'What is the app for?' });
  assert.match(refused.error, /read idea\.md first; ask only what it does not answer/);
  afterTool(c, 'read_file', { path: 'idea.md' }, 'a notes app');
  assert.equal(askGate(c, { question: 'Who is it for?' }), null);
  // out/spec.md is something to write, not to read
  assert.equal(askGate(ctxFor({ root: await folder(t, {}), typed: ['Write out/spec.md.'] }), { question: 'Which colour?' }), null);
  // a stuck model is not trapped: three refusals, then it may ask
  const stuck = ctxFor({ root, typed: ['See idea.md.'] });
  for (let i = 0; i < 3; i += 1) assert.ok(askGate(stuck, { question: `q${i}?` }).error);
  assert.equal(askGate(stuck, { question: 'now?' }), null);
  // the read log of earlier replies counts too
  const logged = ctxFor({ root, typed: ['See idea.md.'], readLog: new Map([[join(root, 'idea.md'), 1]]) });
  assert.equal(askGate(logged, { question: 'What next?' }), null);
});

test('askGate: a question already answered returns the answer; wording changes do not hide it; across replies of the same chat', () => {
  forgetAnswers('chat-x');
  const first = ctxFor({ chatId: 'chat-x' });
  assert.equal(askGate(first, { question: 'Which platform should the app run on first?' }), null);
  answered(first, { question: 'Which platform should the app run on first?' }, { choices: ['Windows'], text: '' });
  const later = ctxFor({ chatId: 'chat-x' }); // a new reply, a new state
  assert.match(askGate(later, { question: 'Which platform should the app run on first?' }).error, /The person already answered: "Windows"\. Use it\./);
  assert.match(askGate(later, { question: 'On which platform should the app run first?' }).error, /already answered: "Windows"/);
  assert.equal(askGate(later, { question: 'Should notes sync between devices?' }), null);
  // a skipped question is not an answer
  answered(later, { question: 'Dark theme?' }, { skipped: true });
  assert.equal(askGate(ctxFor({ chatId: 'chat-x' }), { question: 'Dark theme?' }), null);
  forgetAnswers('chat-x');
});

test('askGate: one question per call, and at most three per reply', () => {
  const c = ctxFor();
  assert.match(askGate(c, { question: 'Which colour? And which font?' }).error, /one question per call/);
  for (const q of ['First thing to decide here?', 'Second different matter?', 'Third unrelated topic?']) assert.equal(askGate(c, { question: q }), null);
  assert.match(askGate(c, { question: 'A fourth one entirely?' }).error, /Decide the rest yourself and say what you assumed/);
});

test('the work record carries the request\'s checklist and the answered questions, so compaction keeps them', () => {
  const messages = [
    { role: 'user', kind: 'text', origin: 'person', content: 'Run the tests and list every failure. Save it in out/report.md.' },
    { role: 'assistant', kind: 'tool_call', tool: 'Asked: "Which folder?"', status: 'done', question: { question: 'Which folder?', choices: [], answer: 'the src folder' } }, // the shape app.js saves for an ask_user step
    { role: 'assistant', kind: 'tool_call', tool: 'Asked: "Colour?"', status: 'done', question: { question: 'Colour?', choices: [], answer: 'Skipped' } },
  ];
  const record = workRecord(messages);
  assert.match(record, /The request's checklist .*Run the tests/);
  assert.match(record, /Already answered by the person \(do not ask again\): "Which folder\?" -> "the src folder"/);
  assert.ok(!record.includes('"Colour?" ->'), 'a skipped question is not an answer');
});

test('nothing from piece B touches the disk: the hooks read the work folder and write nothing', async (t) => {
  const root = await folder(t, { 'a.txt': 'a' });
  const before = (await readdir(root, { recursive: true })).sort().join('|');
  const c = ctxFor({ root, typed: ['Save it in out/x.md and list every file.'] });
  gaps(c); finishCheck(c); askGate(c, { question: 'Why?' });
  assert.equal((await readdir(root, { recursive: true })).sort().join('|'), before);
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'a');
});

test('end check: a file that is only missing is not asked for twice (the named-outputs check asked once): the note says it', async (t) => {
  const root = await folder(t, {});
  const c = ctxFor({ root, typed: ['Save the notes in out/notes.txt.'] });
  const r = finishCheck(c);
  assert.equal(r.nudge, undefined);
  assert.match(r.note, /out\/notes\.txt does not exist/);
});

test('a list of deliverables after one verb is one item each (live test 06 and 08)', () => {
  assert.deepEqual(texts([PROMPTS['06'][0]]).slice(1, 8), ['Add the migration', 'Add the route', 'Add controller action', 'Add a test for each rule', 'run the tests', 'check the page as a member', 'check the page as an admin']);
  assert.ok(extractChecklist([PROMPTS['06'][0]]).length >= 8);
  assert.deepEqual(texts(['Add a button, run the tests and bump the version to 2.0.0.']), ['Add a button', 'run the tests', 'bump the version to 2.0.0']);
});

test('a step added already done in a LATER update needs a tool since the previous update; in the first update it is accepted', () => {
  const c = ctxFor({ typed: ['Add a button, run the tests and bump the version to 2.0.0.'] });
  assert.ok(apply(c, plan(['Add a button', 'done'], ['Run the tests', 'doing'])).args, 'first update: carried or earlier work');
  assert.match(apply(c, plan(['Add a button', 'done'], ['Run the tests', 'doing'], ['Bump the version to 2.0.0', 'done'])).error, /"bump the version to 2\.0\.0" has no work behind it/i);
  afterTool(c, 'edit_file', { path: 'package.json' }, 'edited');
  assert.ok(apply(c, plan(['Add a button', 'done'], ['Run the tests', 'doing'], ['Bump the version to 2.0.0', 'done'])).args, 'a tool ran since the last update');
});
