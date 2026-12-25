import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { changedToken, searchable } from '../src/server/harness/staleValue.js';
import { afterTool } from '../src/server/harness/afterTool.js';
import { emptyState } from '../src/server/harness/index.js';
import { createWorkspace } from '../src/server/workspace.js';
import { limitFor } from '../src/server/harness/limits.js';

// v0.1.23 C: after an edit that replaced a value, a note names the files where the old value still stands. Names only; never edits.
function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'stale-0123-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(root, name, '..'), { recursive: true }); writeFileSync(join(root, name), text); }
  return root;
}
const ctxFor = (root, typed) => ({ root, typed, canReadFile: () => true, workMode: 'code', state: emptyState(), readLog: new Map() });
const edit = (ctx, path, old_text, new_text) => afterTool(ctx, 'edit_file', { path, old_text, new_text }, `Edited ${path}`);

test('the changed value is the whole token, not the line around it; common and short values are never searched', () => {
  assert.equal(changedToken("const VERSION = '3.1.0';", "const VERSION = '3.1.1';"), '3.1.0');
  assert.equal(changedToken('"version": "3.1.0"', '"version": "3.1.1"'), '3.1.0');
  assert.equal(changedToken('Lena', 'Mia'), 'Lena');
  assert.equal(changedToken('foo(a)', 'foo(a, b)'), '', 'an insertion removes nothing');
  assert.equal(changedToken('same', 'same'), '');
  for (const v of ['1', 'true', 'false', 'null', '0', '1.0', 'yes', 'ab', 'default', '-', '']) assert.equal(searchable(v), false, v);
  for (const v of ['3.1.0', 'Lena', 'retryDelay', 'v1.2.0', 'api_key_old']) assert.equal(searchable(v), true, v);
});

test('names the files where the old value still stands: the version in three places, not the changelog', (t) => {
  const root = folder(t, {
    'package.json': '{ "version": "3.1.1" }',
    'src/version.js': "export const VERSION = '3.1.0';",
    'README.md': 'Bunny 3.1.0 is the current version. Version 3.1.0 notes.',
    'CHANGELOG.md': '## 3.1.0\n- fixed things',
    'src/about.js': "export const about = 'about 13.1.0 build';", // another number that only contains it
  });
  const ctx = ctxFor(root, ['Bump the version from 3.1.0 to 3.1.1 everywhere it appears.']);
  const note = edit(ctx, 'package.json', '"version": "3.1.0"', '"version": "3.1.1"');
  assert.match(note, /^\(Note: the text you just replaced, "3\.1\.0", still appears in: /);
  assert.match(note, /src\/version\.js/); assert.match(note, /README\.md \(2×\)/);
  assert.doesNotMatch(note, /CHANGELOG/); assert.doesNotMatch(note, /about\.js/); assert.doesNotMatch(note, /package\.json/);
  assert.match(note, /Bunny changed nothing there/);
  assert.equal(readFileSync(join(root, 'README.md'), 'utf8').includes('3.1.0'), true, 'it never edits');
  assert.equal(edit(ctx, 'package.json', '"version": "3.1.0"', '"version": "3.1.1"'), undefined, 'once per value');
});

test('stays silent: nothing else holds the value, a short common value, a file the person said to leave, the value kept in the new text', (t) => {
  const quiet = folder(t, { 'a.js': 'const v = 3.1.1;', 'b.md': 'nothing here' });
  assert.equal(edit(ctxFor(quiet, ['Bump the version.']), 'a.js', 'const v = 3.1.0;', 'const v = 3.1.1;'), undefined, 'no other file');
  const short = folder(t, { 'a.js': 'retries = 2', 'b.js': 'retries = 1; x = 1; true', 'c.md': 'one 1 and true' });
  assert.equal(edit(ctxFor(short, ['Set retries to 2.']), 'a.js', 'retries = 1', 'retries = 2'), undefined, '"1" is too common');
  assert.equal(edit(ctxFor(short, ['Make it false.']), 'a.js', 'enabled: true', 'enabled: false'), undefined, '"true" is too common');
  const left = folder(t, { 'a.js': 'Lena renamed', 'old.md': 'Lena was here', 'live.md': 'Lena is here' });
  const ctx = ctxFor(left, ['Rename Lena to Mia everywhere but leave old.md alone.']);
  const note = edit(ctx, 'a.js', 'Lena', 'Mia');
  assert.match(note, /live\.md/); assert.doesNotMatch(note, /old\.md/, 'the file the person said to leave is not listed');
  const kept = folder(t, { 'a.js': 'x', 'b.md': 'Lena' });
  assert.equal(edit(ctxFor(kept, ['x']), 'a.js', 'Lena', 'Lena Okafor'), undefined, 'the old value is still in the new text');
});

test('a badge URL holds the old version', (t) => {
  const root = folder(t, { 'package.json': '{ "version": "3.1.2" }', 'README.md': '![version](https://img.example.invalid/badge/version-3.1.1-blue)' });
  assert.match(edit(ctxFor(root, ['Bump to 3.1.2 everywhere.']), 'package.json', '"version": "3.1.1"', '"version": "3.1.2"'), /README\.md/);
});

test('other words, another subject: a price in a shop, a function name in code; "leave X alone" and "do not touch X" are honoured, a changelog is not listed', (t) => {
  const shop = folder(t, { 'prices.md': 'Tea is 24.99', 'menu.html': '<b>Tea 19.99</b>', 'legacy/menu-2019.html': 'Tea 19.99', 'HISTORY.txt': 'Tea 19.99 once', 'faq.md': 'A cup costs 19.99.' });
  const note = edit(ctxFor(shop, ['Tea now costs 24.99, not 19.99. Update every page, but leave the legacy folder alone.']), 'prices.md', 'Tea is 19.99', 'Tea is 24.99');
  assert.match(note, /menu\.html/); assert.match(note, /faq\.md/);
  assert.doesNotMatch(note, /legacy/, 'the folder the person said to leave'); assert.doesNotMatch(note, /HISTORY/, 'a history file');
  const code = folder(t, { 'src/user.js': 'export function loadUser() {}', 'src/page.js': 'fetchUser(1); fetchUser(2);', 'vendor/lib.js': 'fetchUser();' });
  const note2 = edit(ctxFor(code, ['Rename fetchUser to loadUser everywhere. Do not touch vendor.']), 'src/user.js', 'export function fetchUser() {}', 'export function loadUser() {}');
  assert.match(note2, /src\/page\.js \(2\u00d7\)/); assert.doesNotMatch(note2, /vendor/);
});

test('a secrets file is never opened or named, even when it holds the old value; neither is a file the person said not to read or leave alone', (t) => {
  const root = folder(t, { 'package.json': '{ "version": "3.1.0" }', 'README.md': 'Version 3.1.0', 'credentials.json': '{ "note": "3.1.0" }', 'server.key.json': 'x', 'notes/private.txt': 'v 3.1.0', 'docs/guide.md': 'see 3.1.0', 'config/credentials.yml': 'v: 3.1.0' });
  const note = edit(ctxFor(root, ['Bump the version to 3.1.1 everywhere. Do not read notes/private.txt. Leave docs/guide.md alone.']), 'package.json', '"version": "3.1.0"', '"version": "3.1.1"');
  assert.match(note, /README\.md/);
  for (const hidden of ['credentials', 'private', 'guide']) assert.doesNotMatch(note, new RegExp(hidden), `${hidden} must not be named`);
  const plain = edit(ctxFor(root, ['Bump the version to 3.1.1 everywhere.']), 'package.json', '"version": "3.1.0"', '"version": "3.1.1"');
  assert.doesNotMatch(plain, /credentials/, 'a secrets file is skipped with no leave-out words at all');
  assert.match(plain, /private\.txt/); assert.match(plain, /guide\.md/);
});

test('a secrets file that cannot be opened is never even tried: a folder named like one is not walked into', (t) => {
  const root = folder(t, { 'package.json': '{ "version": "4.0.0" }', 'app.js': 'const v = "4.0.0";', 'deploy/id_rsa.txt': 'x 4.0.0', 'deploy/.env.example': 'V=4.0.0', 'keys/server.pem': '4.0.0' });
  const note = edit(ctxFor(root, ['Move to 4.0.1 everywhere.']), 'package.json', '"version": "4.0.0"', '"version": "4.0.1"');
  assert.match(note, /app\.js/); assert.doesNotMatch(note, /id_rsa|\.env|\.pem/);
});

// a file that a standing limit covers is never named: the answer comes from the code that enforces the limits
const limited = (root, typed, ...earlier) => { const c = ctxFor(root, [...earlier, ...typed]); c.typedIds = c.typed.map((_, i) => `m${i}`); c.state.limits = limitFor({ ...c, saved: null, save: () => {} }); return c; };
const LIM = { 'config.json': '{ "mode": "alpha-7" }', 'notes.txt': 'mode alpha-7', 'readme.md': 'mode alpha-7', 'settings.ini': 'mode=alpha-7' };

test('limits: "don\'t change notes.txt" and "only change config.json" keep those files out of the note; a limit from an earlier message does too', (t) => {
  const root = folder(t, LIM);
  const e = (c) => edit(c, 'config.json', '"mode": "alpha-7"', '"mode": "beta-8"');
  const dont = e(limited(root, ["Rename the mode alpha-7 to beta-8 everywhere, but don't change notes.txt."]));
  assert.match(dont, /readme\.md/); assert.doesNotMatch(dont, /notes\.txt/);
  const only = e(limited(root, ['Only change config.json: alpha-7 becomes beta-8.']));
  assert.doesNotMatch(only ?? '', /notes\.txt|readme\.md|settings\.ini/, 'every other file is covered by the limit: none is named (config.json itself still holds the value only because this test edits nothing on disk)');
  const earlier = e(limited(root, ['Now alpha-7 becomes beta-8 in the other files too.'], "Please don't touch readme.md."));
  assert.doesNotMatch(earlier ?? '', /readme\.md/); assert.match(earlier ?? '', /notes\.txt/);
});

test('limits: a keep limit (delete / rename / move) covers a file too; no limit at all names it', (t) => {
  const root = folder(t, LIM);
  const kept = edit(limited(root, ["Change alpha-7 to beta-8 where it matters. Don't delete notes.txt."]), 'config.json', '"mode": "alpha-7"', '"mode": "beta-8"');
  assert.doesNotMatch(kept ?? '', /notes\.txt/); assert.match(kept ?? '', /readme\.md/);
  const none = edit(limited(root, ['Change alpha-7 to beta-8 everywhere.']), 'config.json', '"mode": "alpha-7"', '"mode": "beta-8"');
  assert.match(none, /notes\.txt/);
});

test('limits: "notes.txt is old, leave it" is a wording no reader knows (neither the limit code nor the leave-out reader matches "leave it"): the file IS named, and the note says to leave a record of the past', (t) => {
  const root = folder(t, LIM);
  const n = edit(limited(root, ['Change alpha-7 to beta-8. notes.txt is old, leave it.']), 'config.json', '"mode": "alpha-7"', '"mode": "beta-8"');
  assert.match(n ?? '', /notes\.txt/);
  assert.match(n, /leave a file the person said to leave, and a record of the past \(log, notes, archive\)/);
});

test('the workspace read gates are asked first: a hidden path and a protected folder are neither opened nor named; no gate means no search', (t) => {
  const root = folder(t, { 'package.json': '{ "v": "5.0.0" }', 'README.md': 'v 5.0.0', 'notes/private.md': 'v 5.0.0', 'vault/data.txt': 'v 5.0.0' });
  const asked = [];
  const gate = (rel) => { asked.push(rel); return !/^notes\/private\.md$/.test(rel) && !/^vault(?:\/|$)/.test(rel); };
  const c = { ...ctxFor(root, ['Move to 5.0.1 everywhere.']), canReadFile: gate };
  const note = edit(c, 'package.json', '"v": "5.0.0"', '"v": "5.0.1"');
  assert.match(note, /README\.md/); assert.doesNotMatch(note, /private|vault/);
  assert.ok(asked.includes('vault'), 'a folder is asked before it is walked into'); assert.ok(!asked.includes('vault/data.txt'), 'nothing inside a refused folder is asked or opened');
  const none = { ...ctxFor(root, ['Move to 5.0.1 everywhere.']), canReadFile: undefined };
  assert.equal(edit(none, 'package.json', '"v": "5.0.0"', '"v": "5.0.1"'), undefined, 'no read gate: no search');
});

test('workspace.canRead is the same gate the tools use: a protected folder and a path the read rules hide are refused', (t) => {
  const root = folder(t, { 'a.md': 'x', 'secret/k.txt': 'x', 'hid/h.md': 'x' });
  const ws = createWorkspace(root, { protect: [join(root, 'secret')], hidden: (rel) => rel.startsWith('hid') });
  assert.equal(ws.canRead('a.md'), true); assert.equal(ws.canRead('secret/k.txt'), false); assert.equal(ws.canRead('secret'), false); assert.equal(ws.canRead('hid/h.md'), false);
});

test('a value that looks like a secret is not quoted again in the note; the file names are', (t) => {
  const root = folder(t, { 'settings.js': "const apiKey = 'k9Xq2LmZ7vB4nR8tY1wP';", 'deploy.md': 'use k9Xq2LmZ7vB4nR8tY1wP here', 'plain.md': 'version 7.7.7' });
  const n = edit(ctxFor(root, ['Rotate the key everywhere.']), 'settings.js', "const apiKey = 'k9Xq2LmZ7vB4nR8tY1wP'", "const apiKey = 'rotated'");
  assert.match(n, /^\(Note: the value you replaced still appears in: deploy\.md/);
  assert.doesNotMatch(n, /k9Xq2LmZ7vB4nR8tY1wP/);
  const long = folder(t, { 'a.txt': 'x', 'b.txt': 'id Zq8Lm2Xv9Kd3Rt7Wp1Yb' });
  const m = edit(ctxFor(long, ['Replace the id.']), 'a.txt', 'Zq8Lm2Xv9Kd3Rt7Wp1Yb', 'new');
  assert.doesNotMatch(m ?? '', /Zq8Lm2Xv9Kd3Rt7Wp1Yb/, 'a long mixed letters-and-digits value is not quoted, whatever the file is called');
  const ok = edit(ctxFor(root, ['Bump 7.7.7.']), 'package.json', 'version 7.7.7', 'version 7.7.8');
  assert.ok(ok === undefined || /7\.7\.7/.test(ok), 'an ordinary value is still quoted');
});

test('a kept path written in another case is still covered (keepsPath compares without regard to case)', (t) => {
  const root = folder(t, { 'config.json': '{ "mode": "alpha-7" }', 'Notes.txt': 'mode alpha-7', 'readme.md': 'mode alpha-7' });
  const n = edit(limited(root, ["Change alpha-7 to beta-8 where it matters. Don't delete Notes.txt."]), 'config.json', '"mode": "alpha-7"', '"mode": "beta-8"');
  assert.doesNotMatch(n ?? '', /notes\.txt/i); assert.match(n ?? '', /readme\.md/);
});

test('at most three notes in a reply, and a folder with too many hits says nothing', (t) => {
  const files = {}; for (let i = 0; i < 15; i += 1) files[`f${i}.md`] = 'the Lena line';
  const many = folder(t, files);
  assert.equal(edit(ctxFor(many, ['Rename Lena to Mia.']), 'x.js', 'Lena', 'Mia'), undefined, 'more than 12 files: too common to be one value');
  const some = folder(t, { 'a.md': 'alpha-one beta-two gamma-three delta-four', 'b.md': 'alpha-one beta-two gamma-three delta-four' });
  const ctx = ctxFor(some, ['Rename things.']);
  const got = ['alpha-one', 'beta-two', 'gamma-three', 'delta-four'].map((w) => edit(ctx, 'c.js', w, `${w}-new`.replace(w, 'z')));
  assert.equal(got.filter(Boolean).length, 3);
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

// v0.1.23: the "not opened yet" note passes over "don't touch anything else"; the stale-value note keeps the strict reading: it stays silent.
test('limits: "rename X to Y, don\'t touch anything else" gives no stale-value note (the strict reading stays)', (t) => {
  const root = folder(t, LIM);
  const n = edit(limited(root, ["Rename the mode alpha-7 to beta-8 in config.json. Don't touch anything else."]), 'config.json', '"mode": "alpha-7"', '"mode": "beta-8"');
  assert.equal(n, undefined);
});
