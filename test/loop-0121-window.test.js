// 0.1.21 piece L2: run_command start folder (item 4) and the confine card naming the command and folder (item 3)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dropRedundantCd, createWorkspace } from '../src/server/workspace.js';

const world = async (t) => { const root = await mkdtemp(join(tmpdir(), 'bunny-cd-')); t.after(() => rm(root, { recursive: true, force: true })); await mkdir(join(root, 'app')); return root; };

test('a leading "cd X" is dropped only when cwd already ends in X and X\\X does not exist', async (t) => {
  const root = await world(t);
  const here = join(root, 'app');
  const a = await dropRedundantCd({ command: 'cd app && node --test', where: here });
  assert.equal(a.command, 'node --test'); assert.match(a.note, /already in .*app/i);
  assert.equal((await dropRedundantCd({ command: 'cd app; npm test', where: here })).command, 'npm test');
  assert.equal((await dropRedundantCd({ command: 'cd "app" && npm test', where: here })).command, 'npm test');
  // X\X exists: the model may mean the inner one, leave it alone
  await mkdir(join(here, 'app'));
  assert.equal((await dropRedundantCd({ command: 'cd app && npm test', where: here })).command, 'cd app && npm test');
  // a different folder, or no cwd (where is the root): untouched
  assert.equal((await dropRedundantCd({ command: 'cd src && npm test', where: here })).command, 'cd src && npm test');
  assert.equal((await dropRedundantCd({ command: 'cd app && npm test', where: root })).command, 'cd app && npm test');
  // a cd in the middle, or one with no command after it: untouched
  assert.equal((await dropRedundantCd({ command: 'npm i && cd app && npm test', where: here })).command, 'npm i && cd app && npm test');
  assert.equal((await dropRedundantCd({ command: 'cd app', where: here })).command, 'cd app');
});

test('a command that fails on cd says where it started and what to do', async (t) => {
  if (process.platform !== 'win32') return t.skip('PowerShell only');
  const root = await world(t);
  const ws = createWorkspace(root);
  const out = await ws.run('run_command', { command: 'cd nowhere; node -v', cwd: 'app' });
  assert.match(out, /started in .*app/i);
  assert.match(out, /cd does not carry over|relative to that folder|pass cwd/i);
});

test('the run_command card shows where it starts, the command that really runs, and the "Couldn\'t confine" card names the command and folder', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(src, /Starts in: \$\{startFolder/); // the command card
  assert.match(src, /workspace\.tidyCommand\(/);   // the card is built from the tidied command
  const couldnt = [...src.matchAll(/askPermission\("Couldn't confine this command", `([^`]*)`/g)].map((m) => m[1]);
  assert.equal(couldnt.length, 3);
  for (const text of couldnt) assert.match(text, /\$\{asked\}/, 'each "Couldn\'t confine" card carries the command and the folder');
  assert.match(src, /Command: \$\{cardText\(String\(what\.command/);
});

test('the redundant-cd tidy is applied once: a command already tidied by the card is launched exactly as shown', async (t) => {
  assert.equal((await dropRedundantCd({ command: 'cd app && cd app && npm test', where: join(await world(t), 'app') })).command, 'cd app && npm test');
  if (process.platform !== 'win32') return;
  const root = await world(t);
  const ws = createWorkspace(root);
  // already tidied (flag): run() must NOT drop another leading cd, so the second cd really runs (and fails inside app\app, saying where it started)
  const asShown = await ws.run('run_command', { command: 'cd app; Write-Output launched', cwd: 'app' }, { tidied: true });
  assert.match(asShown, /started in .*app/i);
  assert.match(asShown, /Cannot find path .*app.app/i); // the cd was launched as given
  // not tidied (a direct caller): the redundant cd is still dropped
  assert.match(await ws.run('run_command', { command: 'cd app; Write-Output launched', cwd: 'app' }), /launched/);
  const { readFile } = await import('node:fs/promises');
  assert.match(await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8'), /workspace\.run\(name, parsed, \{ tidied: name === 'run_command'/);
});
