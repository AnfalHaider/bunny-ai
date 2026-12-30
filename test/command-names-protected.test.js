// A command that names a protected path through an environment variable or ~ is refused like one that spells it out. Stops careless commands only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

const PROTECTED = /where Bunny keeps its own secrets/;

async function world(t) {
  const at = await mkdtemp(join(tmpdir(), 'bunny-cmd-'));
  const saved = {};
  const vars = { LOCALAPPDATA: join(at, 'local'), APPDATA: join(at, 'roaming'), USERPROFILE: join(at, 'me'), HOME: join(at, 'me'), HOMEDRIVE: at.slice(0, 2), HOMEPATH: join(at, 'me').slice(2) };
  for (const [k, v] of Object.entries(vars)) { saved[k] = process.env[k]; process.env[k] = v; }
  t.after(async () => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; await rm(at, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  for (const d of ['work', 'local/Kept', 'roaming/Kept', 'me/Kept']) await mkdir(join(at, d), { recursive: true });
  return createWorkspace(join(at, 'work'), { protect: ['local/Kept', 'roaming/Kept', 'me/Kept'].map((d) => join(at, d)) });
}

for (const [form, command] of [
  ['%X%', 'dir "%LOCALAPPDATA%\\Kept"'],
  ['%APPDATA%', 'dir %APPDATA%\\Kept'],
  ['%USERPROFILE%', 'dir %USERPROFILE%\\Kept'],
  ['%HOMEDRIVE%%HOMEPATH%', 'dir %HOMEDRIVE%%HOMEPATH%\\Kept'],
  ['$env:X', 'ls $env:LOCALAPPDATA/Kept'],
  ['${env:X}', 'ls "${env:APPDATA}\\Kept"'],
  ['$HOME', 'ls $HOME/Kept'],
  ['~', 'ls ~/Kept'],
]) {
  test(`command text: ${form}`, async (t) => {
    const workspace = await world(t);
    await assert.rejects(workspace.run('run_command', { command }), PROTECTED);
  });
}

test('a background program\'s command gets the same check, before any card', async (t) => {
  const workspace = await world(t);
  assert.throws(() => workspace.refuseCommand('node serve.js %APPDATA%\\Kept'), PROTECTED);
  assert.doesNotThrow(() => workspace.refuseCommand('npm run dev'));
  const { readFile } = await import('node:fs/promises');
  assert.match(await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8'), /if \(name === 'start_process'\) workspace\?\.refuseCommand\(parsed\.command\);/);
});
