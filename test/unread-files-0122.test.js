// v0.1.22 fix 4: a note (never a refusal), once, at the first write of a file the request asks for: which files in a small folder were never opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterTool } from '../src/server/harness/afterTool.js';

async function folder(t, files, typed) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-unread-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [n, c] of Object.entries(files)) { await mkdir(join(dir, n, '..'), { recursive: true }); await writeFile(join(dir, n), c); }
  return { chatId: 'c-unread', root: dir, canReadFile: () => true, typed: [typed], state: { tasks: [] } };
}
const TEAMS = { 'status.md': '# s', 'launch.md': '# l', 'teams/backend.md': '# b', 'teams/payments.md': '# p', 'teams/legal.md': '# g', 'teams/ops.md': '# o', 'teams/docs.md': '# d', 'teams/mobile.md': '# m' };
const ASK = 'Are we good for Friday? Look at everything and tell me yes or no in out/readiness.md.';
const read = (ctx, path) => afterTool(ctx, 'read_file', { path }, `1: ${path}`);
const list = (ctx) => afterTool(ctx, 'list_files', { path: '.' }, 'status.md\nlaunch.md');
const write = (ctx, path = 'out/readiness.md', name = 'write_file') => afterTool(ctx, name, { path, content: 'no' }, `Wrote ${path} (1 lines)`);

test('"everything" in the request, one file read, then the answer file written: a note naming what was not opened', async (t) => {
  const ctx = await folder(t, TEAMS, ASK); read(ctx, 'status.md');
  const n = write(ctx);
  assert.match(n, /Not opened yet:/);
  assert.match(n, /launch\.md/); assert.match(n, /teams\/payments\.md/);
  assert.doesNotMatch(n, /status\.md/, 'the file already read is not named');
  assert.doesNotMatch(n, /readiness/, 'the file being written is not named');
  assert.match(n, /7 files/);
  assert.doesNotMatch(n, /must|have to|all of them|every file/i, 'no claim that all must be read');
});

test('more than 8 unread: 8 are named and the count is given', async (t) => {
  const many = {}; for (let i = 1; i <= 14; i += 1) many[`notes/n${String(i).padStart(2, '0')}.md`] = 'x';
  const ctx = await folder(t, many, 'Go through all the notes and put a summary in out/summary.md.');
  const n = write(ctx, 'out/summary.md');
  assert.equal((n.match(/notes\/n\d\d\.md/g) ?? []).length, 8);
  assert.match(n, /14 files/);
});

test('once: a second write gets no note', async (t) => {
  const ctx = await folder(t, TEAMS, ASK);
  assert.match(write(ctx), /Not opened yet/);
  assert.equal(write(ctx, 'out/other.md'), undefined);
  assert.equal(write(ctx), undefined);
});

test('the typed words do not cover the whole, and the folder was not listed: silent', async (t) => {
  const ctx = await folder(t, TEAMS, 'Write a short summary of status.md in out/s.md.'); read(ctx, 'status.md');
  assert.equal(write(ctx, 'out/s.md'), undefined);
});

test('an ordinary task in a big-enough folder ("write report.md from a.md"), even after a listing: silent', async (t) => {
  const ctx = await folder(t, TEAMS, 'Write report.md from status.md.'); list(ctx); read(ctx, 'status.md');
  assert.equal(write(ctx, 'report.md'), undefined);
  const ctx2 = await folder(t, TEAMS, 'Sort out the Maple board and put what you find in out/cleanup.md.'); list(ctx2); read(ctx2, 'status.md');
  assert.match(write(ctx2, 'out/cleanup.md') ?? '', /Not opened yet/, 'v0.1.23: a small folder with a file read and no named source gets the note (the listing alone is still no trigger: see unread-small-0123)');
});

test('a folder named in the request is no trigger and narrows nothing', async (t) => {
  const ctx = await folder(t, TEAMS, 'Summarise the teams folder in summary.md.'); read(ctx, 'teams/backend.md');
  assert.match(write(ctx, 'summary.md') ?? '', /Not opened yet: .*teams\/docs\.md/, 'v0.1.23: a small project (8 files or fewer): the folder named narrows nothing, every unopened file is listed');
  const big = await folder(t, { ...TEAMS, 'extra/a.md': '1', 'extra/b.md': '2' }, 'Summarise the teams folder in summary.md.'); read(big, 'teams/backend.md');
  const nb = write(big, 'summary.md') ?? ''; assert.match(nb, /teams\/docs\.md/); assert.doesNotMatch(nb, /extra\/|status\.md/, 'more than 8 files: a folder named in the request narrows the note to what is in it');
  const ctx2 = await folder(t, TEAMS, 'Look at everything, but not from teams/. Write summary.md.');
  const n = write(ctx2, 'summary.md');
  assert.match(n, /status\.md/); assert.doesNotMatch(n, /teams\//); assert.match(n, /2 files of 2/);
  const ctx3 = await folder(t, TEAMS, 'Go through everything in the teams folder and write summary.md.'); read(ctx3, 'teams/backend.md');
  assert.match(write(ctx3, 'summary.md'), /status\.md/, 'everything is the whole folder, nothing narrows it');
});

test('leave-out words: not from, not in, outside, instead of, rather than, besides, avoid, omit, do not include; the curly apostrophe', async (t) => {
  for (const typed of ['Look at everything not from teams/legal.md. Write out/r.md.', 'Everything outside teams/legal.md, write out/r.md.', 'Read all the files rather than teams/legal.md; write out/r.md.', 'Go through everything besides teams/legal.md and write out/r.md.', 'Look at everything, avoid teams/legal.md, and write out/r.md.', 'Everything, omit teams/legal.md, then write out/r.md.', 'Look at everything, do not include teams/legal.md, write out/r.md.', 'Look at everything, don\u2019t open teams/legal.md, write out/r.md.', 'Look at everything, don\u2019t read legal.md. Write out/r.md.', 'Everything instead of teams/legal.md; write out/r.md.']) {
    const n = write(await folder(t, TEAMS, typed), 'out/r.md');
    assert.doesNotMatch(n ?? '', /legal/, typed); assert.match(n ?? '', /7 files of 7/, typed);
  }
});

test('leave-out reader: a dot inside a file name does not end the sentence; a full stop after a sentence still does', async (t) => {
  const FILES = { ...TEAMS, 'teams/old.v2.md': '# o2' };
  // the name itself holds dots: "leave teams/old.v2.md alone" leaves that file out
  const dotted = write(await folder(t, FILES, 'Look at everything and leave teams/old.v2.md alone. Write out/r.md.'), 'out/r.md');
  assert.doesNotMatch(dotted ?? '', /old\.v2/); assert.match(dotted ?? '', /8 files of 8/);
  // "Read all files. Skip x": the leave-out starts after the full stop, and the sentence before it is not part of it
  const stops = write(await folder(t, TEAMS, 'Read all the files. Skip teams/legal.md. Write out/r.md.'), 'out/r.md');
  assert.doesNotMatch(stops ?? '', /legal/); assert.match(stops ?? '', /7 files of 7/);
  // a leave-out in an earlier sentence does not reach into the next one: only legal.md is left out, payments.md is still named
  const only = write(await folder(t, TEAMS, 'Ignore teams/legal.md. Then go through all the files and write out/r.md.'), 'out/r.md');
  assert.doesNotMatch(only ?? '', /legal/); assert.match(only ?? '', /teams\/payments\.md/);
  // a dot ending a sentence right after a file name ("skip teams/legal.md.") works as before
  const end = write(await folder(t, TEAMS, 'Go through everything but not teams/legal.md. Write out/r.md.'), 'out/r.md');
  assert.doesNotMatch(end ?? '', /legal/);
});

test('harnessCtx in app.js still carries model and providerId next to attached (a // comment once swallowed them)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  const line = src.split('\n').find((l) => /\battached: \[/.test(l));
  assert.ok(line, 'the attached line exists');
  assert.match(line, /typed: typedNow, typedIds, attached: .*, model, providerId,\s*$/);
  assert.doesNotMatch(line.slice(line.indexOf('attached:')), /\/\//, 'no comment on that line');
});

test('files read in an EARLIER message of the chat count as opened (the chat\'s read log, earlier attachments)', async (t) => {
  const ctx = await folder(t, TEAMS, 'Now write summary.md from all of it.');
  ctx.readLog = new Map(Object.keys(TEAMS).filter((f) => f !== 'teams/ops.md').map((f) => [join(ctx.root, f).toLowerCase(), 1])); // the read log: absolute path -> time
  const n = write(ctx, 'summary.md');
  assert.match(n, /teams\/ops\.md/); assert.match(n, /1 files of 8/);
  const ctx2 = await folder(t, TEAMS, 'Now write summary.md from all of it.');
  ctx2.readLog = new Map(Object.keys(TEAMS).map((f) => [join(ctx2.root, f).toLowerCase(), 1]));
  assert.equal(write(ctx2, 'summary.md'), undefined, 'turn 1 read everything: no note in turn 2');
  const ctx3 = await folder(t, TEAMS, 'Now write summary.md from all of it.');
  ctx3.attached = ['status.md', 'launch.md', 'backend.md', 'payments.md', 'legal.md', 'ops.md', 'docs.md', 'mobile.md']; // attached earlier
  assert.equal(write(ctx3, 'summary.md'), undefined);
});

test('the folder is walked once, at the write: commands and searches only record text', async (t) => {
  const ctx = await folder(t, TEAMS, ASK);
  const t0 = Date.now();
  for (let i = 0; i < 300; i += 1) { afterTool(ctx, 'run_command', { command: `git status ${i}` }, 'clean'); afterTool(ctx, 'search_files', { query: 'x' }, 'teams/payments.md:1: x'); }
  assert.ok(Date.now() - t0 < 1500, 'no folder walk per command or search');
  assert.match(write(ctx), /Not opened yet/);
  assert.doesNotMatch(write(ctx, 'out/b.md') ?? '', /./);
});

test('a huge folder is stopped at the cap, not read whole', async (t) => {
  const big = {}; for (let i = 0; i < 2500; i += 1) big[`f${i}.md`] = 'x';
  const ctx = await folder(t, big, ASK);
  const t0 = Date.now();
  assert.equal(write(ctx), undefined);
  assert.ok(Date.now() - t0 < 2000);
});

test('everything already read: silent', async (t) => {
  const ctx = await folder(t, TEAMS, ASK); for (const f of Object.keys(TEAMS)) read(ctx, f);
  assert.equal(write(ctx), undefined);
});

test('a big folder (over 30 text files), node_modules, .git, hidden and binary files: silent or ignored', async (t) => {
  const big = {}; for (let i = 0; i < 35; i += 1) big[`docs/d${i}.md`] = 'x';
  assert.equal(write(await folder(t, big, ASK)), undefined, 'big');
  const ctx = await folder(t, { 'a.md': 'x', 'node_modules/p/index.js': 'x', '.git/HEAD': 'x', '.hidden.md': 'x', 'logo.png': 'x', 'data.bin': 'x', 'dist/app.js': 'x' }, ASK); read(ctx, 'a.md');
  assert.equal(write(ctx), undefined, 'only a.md is a readable file of the chat, and it was read');
});

test('one named file to change in a code task: silent; edit_file never gets it', async (t) => {
  const ctx = await folder(t, { ...TEAMS, 'src/app.js': 'x' }, 'Fix the bug in src/app.js, look at everything it uses.');
  assert.equal(write(ctx, 'src/app.js'), undefined, 'a code file');
  assert.equal(afterTool(ctx, 'edit_file', { path: 'launch.md', old: 'a', new: 'b' }, 'Edited launch.md'), undefined);
});

test('a file the request does not name is not "the file asked for": silent', async (t) => {
  const ctx = await folder(t, TEAMS, ASK);
  assert.equal(write(ctx, 'scratch/tmp.md'), undefined);
  assert.match(write(ctx), /Not opened yet/, 'the first write of the named file still gets the note');
});

test('a refused write, and a folder that cannot be read: no note and no crash', async (t) => {
  const ctx = await folder(t, TEAMS, ASK);
  assert.equal(afterTool(ctx, 'write_file', { path: 'out/readiness.md', content: 'x' }, 'ERROR: that file is protected'), undefined);
  assert.equal(afterTool({ chatId: 'c', root: join(tmpdir(), 'bunny-no-such-folder-xyz'), typed: [ASK], state: { tasks: [] } }, 'write_file', { path: 'out/readiness.md' }, 'Wrote out/readiness.md'), undefined);
  assert.equal(afterTool({ chatId: 'c', root: null, typed: [ASK], state: { tasks: [] } }, 'write_file', { path: 'out/readiness.md' }, 'Wrote out/readiness.md'), undefined);
});

test('the note joins the rules note in one result', async (t) => {
  const ctx = await folder(t, TEAMS, 'Look at everything and write the rules for Bunny to follow in rules.md.');
  const n = write(ctx, 'rules.md');
  assert.match(n, /AGENTS\.md/); assert.match(n, /Not opened yet/);
});

// ---- the Chief's four changes (review of bd5c4484) ----
test('a file or folder the person left out is not in the note and not in the count', async (t) => {
  const ctx = await folder(t, TEAMS, 'Look at everything in the folder, but not teams/payments.md, and put the answer in out/readiness.md.'); read(ctx, 'status.md');
  const n = write(ctx);
  assert.doesNotMatch(n, /payments/); assert.match(n, /6 files of 7/);
  const ctx2 = await folder(t, TEAMS, 'Go through everything. Ignore the legal file and skip the ops notes. Answer in out/readiness.md.'); read(ctx2, 'status.md');
  const n2 = write(ctx2); assert.doesNotMatch(n2, /legal|ops/); assert.match(n2, /5 files of 6/);
  const ctx3 = await folder(t, TEAMS, 'Everything except launch.md; do not open teams/mobile.md. Write out/readiness.md.');
  const n3 = write(ctx3); assert.doesNotMatch(n3, /launch\.md|mobile/); assert.match(n3, /5 files of 5|6 files of 6/);
  const ctx4 = await folder(t, TEAMS, 'Look at everything but leave the teams folder alone. Write out/readiness.md.');
  const n4 = write(ctx4); assert.doesNotMatch(n4, /teams\//); assert.match(n4, /status\.md/);
});

test('a leave-out that cannot be matched to files ("skip the old ones"): no note at all', async (t) => {
  const ctx = await folder(t, TEAMS, 'Look at everything, skip the old ones, and write out/readiness.md.');
  assert.equal(write(ctx), undefined);
});

test('files a limit hides (secrets) are never named', async (t) => {
  const ctx = await folder(t, { ...TEAMS, '.env': 'k', 'secrets.txt': 'x', 'notes/credentials.json': '{}' }, ASK);
  assert.doesNotMatch(write(ctx) ?? '', /\.env|credentials/);
});

test('opened in other ways counts as opened: AGENTS.md, an attachment, a command that names the file, a content search', async (t) => {
  const ctx = await folder(t, { ...TEAMS, 'AGENTS.md': '# rules', 'brief.md': '# b', 'ref/spec.md': '# s', 'ref/extra.md': '# e' }, ASK);
  ctx.attached = ['brief.md'];
  read(ctx, 'status.md');
  afterTool(ctx, 'run_command', { command: 'type teams\\backend.md' }, 'ok'); // names one file; a reader, so a later note is not safe...
  ctx.state.b.readUnclear = false; // ...so only the naming is tested here
  afterTool(ctx, 'search_files', { query: 'refund' }, 'teams/payments.md:4: refunds over 500 fail');
  const n = write(ctx);
  assert.doesNotMatch(n, /AGENTS\.md|brief\.md|backend\.md|payments\.md|status\.md/);
  assert.match(n, /launch\.md/); assert.match(n, /ref\/spec\.md/);
});

test('a command that may have read files in a way that cannot be told (a wildcard, a loop, a script): no note', async (t) => {
  for (const command of ['cat teams/*.md', 'for f in teams/*.md; do head -1 $f; done', 'python summarize.py', 'Get-ChildItem teams | ForEach-Object { Get-Content $_ }']) {
    const ctx = await folder(t, TEAMS, ASK); read(ctx, 'status.md');
    afterTool(ctx, 'run_command', { command }, 'ok');
    assert.equal(write(ctx), undefined, command);
  }
});

test('a plain listing command does not make the note go away', async (t) => {
  const ctx = await folder(t, TEAMS, ASK); read(ctx, 'status.md');
  afterTool(ctx, 'run_command', { command: 'git status' }, 'clean');
  assert.match(write(ctx), /Not opened yet/);
});

test('files under out/ are counted like any other folder (no special case)', async (t) => {
  const ctx = await folder(t, { 'a.md': 'x', 'out/earlier.md': 'x' }, 'Look at everything and write notes/final.md.');
  const n = write(ctx, 'notes/final.md');
  assert.match(n, /out\/earlier\.md/);
});

test('"each" and "every" alone are not "everything"; with a thing in the folder they are', async (t) => {
  for (const typed of ['Every Friday I want a summary of status.md in out/s.md.', 'Each morning, write out/s.md from status.md.']) {
    const ctx = await folder(t, TEAMS, typed); read(ctx, 'status.md');
    assert.equal(write(ctx, 'out/s.md'), undefined, typed);
  }
  for (const typed of ['Read each file and write out/s.md.', 'Check every note and write out/s.md.', 'Look at the whole folder and write out/s.md.', 'Go through each of them, then write out/s.md.', 'Read all the documents and write out/s.md.']) {
    const ctx = await folder(t, TEAMS, typed); read(ctx, 'status.md');
    assert.match(write(ctx, 'out/s.md'), /Not opened yet/, typed);
  }
});
