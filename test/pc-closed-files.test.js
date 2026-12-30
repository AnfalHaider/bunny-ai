// A file a read-deny rule of the person's covers is not shown, read or opened by Search this PC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { createExclusions } from '../src/server/pcExclusions.js';
import { pcReadDenied } from '../src/server/permissionRules.js';

const rule = (pattern, effect = 'deny') => ({ kind: 'path', ops: 'reads', effect, pattern });

test('rules for all folders cover a file wherever it is; a folder\'s own rules cover what is under it', () => {
  const global = { global: [rule('private/**'), rule('*.secretdoc'), rule('asked/**', 'ask')], folders: {} };
  assert.equal(pcReadDenied(global, 'C:\\Users\\me\\Documents\\private\\a.txt'), true);
  assert.equal(pcReadDenied(global, 'C:\\Users\\me\\a.secretdoc'), true);
  assert.equal(pcReadDenied(global, 'C:\\Users\\me\\Documents\\public\\a.txt'), false);
  assert.equal(pcReadDenied(global, 'C:\\Users\\me\\asked\\a.txt'), false, 'only Deny closes a file');
  const own = { global: [], folders: { 'C:\\Users\\me\\Work': [rule('drafts/**')] } };
  assert.equal(pcReadDenied(own, 'c:\\users\\me\\work\\drafts\\a.txt'), true);
  assert.equal(pcReadDenied(own, 'C:\\Users\\me\\Other\\drafts\\a.txt'), false);
  assert.equal(pcReadDenied({ global: [{ kind: 'path', ops: 'edits', effect: 'deny', pattern: '**' }] }, 'C:\\a.txt'), false);
  assert.equal(pcReadDenied(undefined, 'C:\\a.txt'), false);
});

test('a closed file is refused for showing and for reading; its twin is not', async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bunny-closed-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [closed, open] = ['private', 'public'].map((dir) => {
    const file = join(root, dir, 'note.txt');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, 'x');
    return file;
  });
  const stored = { global: [rule('private/**')], folders: {} };
  const env = { SystemDrive: parse(root).root.replace(/[\\/]+$/, '') };
  const exclusions = createExclusions({ env, driveType: async () => 'local', closed: (p) => pcReadDenied(stored, p) });
  assert.equal((await exclusions.allowedPath(closed)).ok, false);
  assert.equal((await exclusions.readAllowed(closed)).ok, false);
  assert.equal((await exclusions.readAllowed(open)).ok, true);
});

test('the closed check is made at the time of asking, on the real path, and a folder written with a closing slash closes too', async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bunny-closed-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'private', 'note.txt');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'x');
  symlinkSync(dirname(file), join(root, 'way-in'), 'junction');
  const stored = { global: [], folders: {} };
  const env = { SystemDrive: parse(root).root.replace(/[\\/]+$/, '') };
  const exclusions = createExclusions({ env, driveType: async () => 'local', closed: (p) => pcReadDenied(stored, p) });
  const byJunction = join(root, 'way-in', 'note.txt');
  assert.equal((await exclusions.allowedPath(byJunction)).ok, true);
  stored.global.push(rule('private/')); // added after the first look
  assert.equal((await exclusions.allowedPath(file)).ok, false);
  assert.equal((await exclusions.allowedPath(byJunction)).ok, false);
});
