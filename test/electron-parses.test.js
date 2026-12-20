import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

// A file that does not parse stops the app from starting, and most of electron/ (main.js, preload.cjs) cannot be imported by a unit test, so a stray ")" there
// passed every test (it shipped once on lt-c). Every source file the app runs is syntax-checked here with `node --check`, which parses without running it.
const root = fileURLToPath(new URL('../', import.meta.url));
const run = promisify(execFile);
const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.(c|m)?js$/.test(e.name) ? [join(dir, e.name)] : []));

/** The files that did not parse, with the first line of what node said. */
export async function unparsable(files, { parallel = 8 } = {}) {
  const bad = []; let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const file = files[next++];
      try { await run(process.execPath, ['--check', file], { windowsHide: true }); } catch (err) { bad.push(`${relative(root, file)}: ${String(err.stderr ?? err.message).split('\n').find((l) => /Error/.test(l)) ?? 'does not parse'}`); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, files.length) }, worker));
  return bad.sort();
}

test('every electron/ file (main, preload, helpers) and every src/ file parses', async () => {
  const files = [...sources(join(root, 'electron')), ...sources(join(root, 'src'))];
  assert.ok(files.some((f) => f.endsWith('main.js') && f.includes('electron')) && files.some((f) => f.endsWith('preload.cjs')), 'the files that unit tests cannot import are in the list');
  assert.deepEqual(await unparsable(files), []);
});

test('the check does catch a file that does not parse (the lt-c main.js had one ")" too many)', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'bunny-parse-'));
  try {
    const good = join(dir, 'good.js'); const bad = join(dir, 'bad.js');
    writeFileSync(good, "ipcMain.handle('x', (e) => place(e, 'a', async (p) => ({ ok: p }), 'name'));\n");
    writeFileSync(bad, "ipcMain.handle('x', (e) => place(e, 'a', async (p) => ({ ok: p })), 'name'));\n");
    const found = await unparsable([good, bad]);
    assert.equal(found.length, 1);
    assert.match(found[0], /bad\.js: .*SyntaxError/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
