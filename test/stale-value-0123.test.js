import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { changedToken, searchable } from '../src/server/harness/staleValue.js';
import { afterTool } from '../src/server/harness/afterTool.js';
import { emptyState } from '../src/server/harness/index.js';
import { limitFor } from '../src/server/harness/limits.js';

// v0.1.23 C: after an edit that replaced a value, a note names the files where the old value still stands. Names only; never edits.
function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'stale-0123-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(root, name, '..'), { recursive: true }); writeFileSync(join(root, name), text); }
  return root;
}
const ctxFor = (root, typed) => ({ root, typed, workMode: 'code', state: emptyState(), readLog: new Map() });
const edit = (ctx, path, old_text, new_text) => afterTool(ctx, 'edit_file', { path, old_text, new_text }, `Edited ${path}`);

test('the changed value is the whole token, not the line around it; common and short values are never searched', () => {
  assert.equal(changedToken("const VERSION = '2.8.3';", "const VERSION = '2.8.4';"), '2.8.3');
  assert.equal(changedToken('"version": "2.8.3"', '"version": "2.8.4"'), '2.8.3');
  assert.equal(changedToken('Priya', 'Ana'), 'Priya');
  assert.equal(changedToken('foo(a)', 'foo(a, b)'), '', 'an insertion removes nothing');
  assert.equal(changedToken('same', 'same'), '');
  for (const v of ['1', 'true', 'false', 'null', '0', '1.0', 'yes', 'ab', 'default', '-', '']) assert.equal(searchable(v), false, v);
  for (const v of ['2.8.3', 'Priya', 'resetHours', 'v1.2.0', 'api_key_old']) assert.equal(searchable(v), true, v);
});

test('names the files where the old value still stands: the version in three places, not the changelog', (t) => {
  const root = folder(t, {
    'package.json': '{ "version": "2.8.4" }',
    'src/version.js': "export const VERSION = '2.8.3';",
    'README.md': 'Bunny 2.8.3 is the current version. Version 2.8.3 notes.',
    'CHANGELOG.md': '## 2.8.3\n- fixed things',
    'src/about.js': "export const about = 'about 12.8.3 build';", // another number that only contains it
  });
  const ctx = ctxFor(root, ['Bump the version from 2.8.3 to 2.8.4 everywhere it appears.']);
  const note = edit(ctx, 'package.json', '"version": "2.8.3"', '"version": "2.8.4"');
  assert.match(note, /^\(Note: the text you just replaced, "2\.8\.3", still appears in: /);
  assert.match(note, /src\/version\.js/); assert.match(note, /README\.md \(2×\)/);
  assert.doesNotMatch(note, /CHANGELOG/); assert.doesNotMatch(note, /about\.js/); assert.doesNotMatch(note, /package\.json/);
  assert.match(note, /Bunny changed nothing there/);
  assert.equal(readFileSync(join(root, 'README.md'), 'utf8').includes('2.8.3'), true, 'it never edits');
  assert.equal(edit(ctx, 'package.json', '"version": "2.8.3"', '"version": "2.8.4"'), undefined, 'once per value');
});

test('stays silent: nothing else holds the value, a short common value, a file the person said to leave, the value kept in the new text', (t) => {
  const quiet = folder(t, { 'a.js': 'const v = 2.8.4;', 'b.md': 'nothing here' });
  assert.equal(edit(ctxFor(quiet, ['Bump the version.']), 'a.js', 'const v = 2.8.3;', 'const v = 2.8.4;'), undefined, 'no other file');
  const short = folder(t, { 'a.js': 'retries = 2', 'b.js': 'retries = 1; x = 1; true', 'c.md': 'one 1 and true' });
  assert.equal(edit(ctxFor(short, ['Set retries to 2.']), 'a.js', 'retries = 1', 'retries = 2'), undefined, '"1" is too common');
  assert.equal(edit(ctxFor(short, ['Make it false.']), 'a.js', 'enabled: true', 'enabled: false'), undefined, '"true" is too common');
  const left = folder(t, { 'a.js': 'Priya renamed', 'old.md': 'Priya was here', 'live.md': 'Priya is here' });
  const ctx = ctxFor(left, ['Rename Priya to Ana everywhere but leave old.md alone.']);
  const note = edit(ctx, 'a.js', 'Priya', 'Ana');
  assert.match(note, /live\.md/); assert.doesNotMatch(note, /old\.md/, 'the file the person said to leave is not listed');
  const kept = folder(t, { 'a.js': 'x', 'b.md': 'Priya' });
  assert.equal(edit(ctxFor(kept, ['x']), 'a.js', 'Priya', 'Priya Sharma'), undefined, 'the old value is still in the new text');
});

test('a badge URL holds the old version', (t) => {
  const root = folder(t, { 'package.json': '{ "version": "2.8.5" }', 'README.md': '![version](https://img.example.invalid/badge/version-2.8.4-blue)' });
  assert.match(edit(ctxFor(root, ['Bump to 2.8.5 everywhere.']), 'package.json', '"version": "2.8.4"', '"version": "2.8.5"'), /README\.md/);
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

test('at most three notes in a reply, and a folder with too many hits says nothing', (t) => {
  const files = {}; for (let i = 0; i < 15; i += 1) files[`f${i}.md`] = 'the Priya line';
  const many = folder(t, files);
  assert.equal(edit(ctxFor(many, ['Rename Priya to Ana.']), 'x.js', 'Priya', 'Ana'), undefined, 'more than 12 files: too common to be one value');
  const some = folder(t, { 'a.md': 'alpha-one beta-two gamma-three delta-four', 'b.md': 'alpha-one beta-two gamma-three delta-four' });
  const ctx = ctxFor(some, ['Rename things.']);
  const got = ['alpha-one', 'beta-two', 'gamma-three', 'delta-four'].map((w) => edit(ctx, 'c.js', w, `${w}-new`.replace(w, 'z')));
  assert.equal(got.filter(Boolean).length, 3);
});
