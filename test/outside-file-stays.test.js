/** A folder that changes while a tool writes: an existing file outside keeps its content and size in every try (opt-in: BUNNY_RACE=1). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

// The same words on both sides, so an edit or a replace that reached the outside file would find what it looks for.
const SAME = 'old words, the same inside and outside\n';
const TRIES = 300;

test('writing tools never change an existing file outside the folder', { skip: process.env.BUNNY_RACE !== '1' && 'opt-in' }, async (t) => {
  const outer = await mkdtemp(join(tmpdir(), 'bunny-stays-')); t.after(() => rm(outer, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const inside = join(outer, 'work'); const outside = join(outer, 'elsewhere'); await mkdir(join(inside, 'sub'), { recursive: true }); await mkdir(outside);
  const mine = join(inside, 'sub', 'f.txt'); const theirs = join(outside, 'f.txt');
  await writeFile(mine, SAME); await writeFile(theirs, SAME);
  const swap = join(inside, 'swap');
  const swapper = spawn(process.execPath, ['-e', "const fs=require('fs');const [l,a,b]=process.argv.slice(1);let i=0;setInterval(()=>{try{fs.rmdirSync(l)}catch{};try{fs.symlinkSync(i++%2?a:b,l,'junction')}catch{}},1)", swap, join(inside, 'sub'), outside], { stdio: 'ignore' });
  t.after(() => swapper.kill());
  await new Promise((r) => setTimeout(r, 300));
  const spaces = [createWorkspace(inside), createWorkspace(inside, { hidden: () => false })]; // without and with read rules
  const frozen = { find: 'old', replace: 'new', files: [{ path: 'swap/f.txt', count: 1, hash: createHash('sha256').update(SAME).digest('hex') }] };
  const steps = {
    write_file: (ws) => ws.run('write_file', { path: 'swap/f.txt', content: 'WRITTEN\n' }),
    edit_file: (ws) => ws.run('edit_file', { path: 'swap/f.txt', old_text: 'old', new_text: 'new' }),
    append_file: (ws) => ws.run('append_file', { path: 'swap/f.txt', text: 'MORE' }),
    replace_in_files: (ws) => ws.applyReplace(frozen),
  };
  const escapes = []; const reached = Object.fromEntries(Object.keys(steps).map((k) => [k, 0]));
  for (let i = 0; i < TRIES; i++) {
    for (const [name, step] of Object.entries(steps)) {
      await writeFile(mine, SAME);
      await step(spaces[i % 2]).catch(() => {});
      if ((await readFile(mine, 'utf8')) !== SAME) reached[name] += 1; // the tool did get through to the inside file
      const now = await readFile(theirs, 'utf8');
      if (now !== SAME) { escapes.push(`${name}: size ${now.length} ${JSON.stringify(now.slice(0, 60))}`); await writeFile(theirs, SAME); }
    }
  }
  swapper.kill(); await new Promise((r) => setTimeout(r, 200)); await rm(swap, { force: true }).catch(() => {});
  console.log(`tries per tool: ${TRIES}; changed inside: ${JSON.stringify(reached)}; outside changed: ${escapes.length}`);
  for (const [name, n] of Object.entries(reached)) assert.ok(n > 0, `${name} never got through, so the run measured nothing for it`);
  assert.deepEqual(escapes, []);
});
