// The harness's folder walks and reads ask the workspace's ONE read check (protected paths, the person's read rules) before a name is collected, a folder is entered or a file is opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createWorkspace } from '../src/server/workspace.js';
import { afterTool } from '../src/server/harness/afterTool.js';
import { gaps, buildChecklist } from '../src/server/harness/checklist.js';

function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'readgate-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [n, c] of Object.entries(files)) { mkdirSync(join(root, n, '..'), { recursive: true }); writeFileSync(join(root, n), c); }
  return root;
}
const gate = (root, hide = [], protect = []) => createWorkspace(root, { protect: protect.map((p) => join(root, p)), hidden: (rel) => hide.some((h) => rel === h || rel.startsWith(`${h}/`)) }).canRead;
const FILES = { 'status.md': 's', 'launch.md': 'l', 'teams/backend.md': 'b', 'teams/legal.md': 'g', 'vault/plan.md': 'v', 'private/notes.md': 'p', 'open.md': 'o' };
const ASK = 'Look at everything and tell me yes or no in out/readiness.md.';
const unread = (root, canReadFile) => afterTool({ chatId: 'c-gate', root, canReadFile, typed: [ASK], state: { tasks: [] } }, 'write_file', { path: 'out/readiness.md', content: 'no' }, 'Wrote out/readiness.md (1 lines)');

test('unread-files note: a hidden file, a hidden folder and a protected folder are never named; no gate, no note; no rules: everything as before', (t) => {
  const root = folder(t, FILES);
  const n = unread(root, gate(root, ['teams/legal.md', 'private'], ['vault']));
  assert.match(n, /launch\.md/); assert.match(n, /teams\/backend\.md/);
  assert.doesNotMatch(n, /legal|private|vault|plan\.md|notes\.md/, 'no hidden or protected name reaches the model');
  assert.equal(unread(root, undefined), undefined, 'no gate: no note');
  const all = unread(root, gate(root));
  for (const f of ['launch.md', 'legal.md', 'vault/plan.md', 'private/notes.md']) assert.match(all, new RegExp(f.replace('.', '\\.')), f);
  assert.match(all, /7 files of 7/);
});

const wrote = (ctx, path, content) => afterTool(ctx, 'write_file', { path, content }, `Wrote ${path} (3 lines)`);
const CJS = "const a = require('x');\n";
test('project facts: a package.json the rules hide, one in a hidden folder and one in a protected folder is not read; no gate: no note; no rules: the note as before', (t) => {
  const root = folder(t, { 'package.json': JSON.stringify({ type: 'module', scripts: { test: 'node --test' } }), 'app/package.json': JSON.stringify({ type: 'module', scripts: { test: 'secret-runner' } }), 'vault/package.json': JSON.stringify({ type: 'module', scripts: { test: 'vault-runner' } }) });
  const mk = (canReadFile, extra = {}) => ({ chatId: 'c-facts-gate', root, canReadFile, typed: ['Write tests.'], state: { tasks: [] }, ...extra });
  assert.match(wrote(mk(gate(root)), 'x.js', CJS), /ES module/, 'no rules: as before');
  assert.equal(wrote(mk(gate(root, ['package.json'])), 'x.js', CJS), undefined, 'the root package.json is hidden');
  assert.equal(wrote(mk(gate(root, ['app'])), 'app/x.js', CJS)?.includes('secret-runner') ?? false, false, 'a hidden folder: its package.json and its test command do not reach the model');
  assert.equal(wrote(mk(gate(root, [], ['vault'])), 'vault/x.js', CJS)?.includes('vault-runner') ?? false, false, 'a protected folder');
  assert.equal(wrote(mk(undefined), 'x.js', CJS), undefined, 'no gate: no note');
});

test('end check, step with no path ("the log"): a hidden twin is not looked at; no gate: the step is neither ticked nor "not done"; no rules: ticked as before', (t) => {
  const root = folder(t, { 'log.md': 'a', 'archive/log.md': 'b' });
  const run = (canReadFile) => {
    const ctx = { chatId: `c-${Math.random()}`, workMode: 'code', permissionMode: 'smart', root, canReadFile, typed: ['Add one line to the log.'], state: { checklist: [], tasks: [], asked: [], sources: [], limits: null } };
    ctx.state.checklist = buildChecklist(ctx);
    ctx.state.tasks = [{ text: 'Add one line to the log', done: false, state: 'doing' }];
    afterTool(ctx, 'append_file', { path: 'log.md', text: 'x' }, 'Added 1 line to log.md (at the end). It now has 5 lines.');
    return ctx;
  };
  assert.equal(run(gate(root)).state.tasks[0].done, false, 'two files fit the name: not ticked (as before)');
  assert.equal(run(gate(root, ['archive'])).state.tasks[0].done, true, 'the hidden twin is not counted');
  const none = run(undefined);
  assert.equal(none.state.tasks[0].done, false, 'no gate: not ticked');
  assert.deepEqual(gaps(none).filter((g) => /step not done/.test(g)), [], 'and not "not done" either');
});

test('canRead uses the REAL path: a junction out of the folder, a junction to a protected folder, the chat folder itself being a link; a linked parent still works', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'readgate-real-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const mk = (rel, files) => { for (const [n, c] of Object.entries(files)) { mkdirSync(join(base, rel, n, '..'), { recursive: true }); writeFileSync(join(base, rel, n), c); } return join(base, rel); };
  const outside = mk('outside', { 'x.md': 'x' }); const vault = mk('vault', { 'k.md': 'k' }); const proj = mk('proj', { 'ok.md': 'o', 'sub/in.md': 'i' });
  try { symlinkSync(outside, join(proj, 'to-outside'), 'junction'); symlinkSync(vault, join(proj, 'to-vault'), 'junction'); symlinkSync(proj, join(base, 'proj-link'), 'junction'); symlinkSync(vault, join(base, 'vault-link'), 'junction'); } catch (err) { t.skip(`junctions are not available (${err.code})`); return; }
  const ws = createWorkspace(proj, { protect: [vault] });
  assert.equal(ws.canRead('ok.md'), true); assert.equal(ws.canRead('sub'), true); assert.equal(ws.canRead('sub/in.md'), true);
  assert.equal(ws.canRead('to-outside'), false, 'a junction that points outside the folder'); assert.equal(ws.canRead('to-outside/x.md'), false);
  assert.equal(ws.canRead('to-vault'), false, 'a junction that points to a protected folder'); assert.equal(ws.canRead('to-vault/k.md'), false);
  assert.equal(ws.canRead('missing.md'), false, 'a path that cannot be resolved'); assert.equal(ws.canRead('../outside/x.md'), false);
  const viaLink = createWorkspace(join(base, 'proj-link'), { protect: [vault] }); // the chat folder itself is a link to a normal folder: it keeps working
  assert.equal(viaLink.canRead('ok.md'), true); assert.equal(viaLink.canRead('to-vault'), false);
  const linkToVault = createWorkspace(join(base, 'vault-link'), { protect: [vault] }); // the chat folder is a link INTO a protected folder: nothing in it is readable
  assert.equal(linkToVault.canRead('k.md'), false);
  const parentLinked = createWorkspace(join(base, 'proj-link', 'sub'), { protect: [vault] }); // a normal folder with a linked parent
  assert.equal(parentLinked.canRead('in.md'), true);
});
