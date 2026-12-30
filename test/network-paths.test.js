/** A model's path that names another machine, another drive or a place outside the folder is refused before anything is looked for on the disk. */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, parse, resolve, sep } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';
import { editKind } from '../src/server/allowKinds.js';

const other = parse(tmpdir()).root.toUpperCase().startsWith('Q') ? 'R' : 'Q';
// .invalid never resolves; every look outside the folder is also stubbed, so a failing test reaches nothing.
const AWAY = ['\\\\host.invalid\\share\\x.txt', '//host.invalid/share/x.txt', '\\\\?\\UNC\\host.invalid\\share\\x.txt', '\\\\.\\pipe\\bunny-none', `${other}:\\x.txt`, '..\\bunny-none.txt', '../../bunny-none.txt'];

test('no tool step looks at the disk for such a path', async (t) => {
  const root = await fsp.realpath(await fsp.mkdtemp(join(tmpdir(), 'bunny-net-')));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const seen = [];
  const inRoot = (p) => { const a = resolve(String(p)).toLowerCase(); return a === root.toLowerCase() || a.startsWith(root.toLowerCase() + sep); };
  const above = (p) => root.toLowerCase().startsWith(resolve(String(p)).toLowerCase());
  const watch = (on, names, gone) => {
    for (const name of names) {
      const real = on[name];
      mock.method(on, name, (p, ...rest) => {
        if (inRoot(p) || above(p)) return real.call(on, p, ...rest);
        seen.push(`${name} ${p}`);
        return gone();
      });
    }
  };
  const err = () => Object.assign(new Error('stubbed'), { code: 'ENOENT' });
  watch(fsp, ['stat', 'lstat', 'realpath', 'open', 'readFile', 'readdir'], () => Promise.reject(err()));
  watch(fs, ['statSync', 'lstatSync', 'realpathSync', 'openSync', 'readFileSync'], () => { throw err(); });
  syncBuiltinESMExports();
  t.after(() => { mock.restoreAll(); syncBuiltinESMExports(); });

  const ws = createWorkspace(root, { hidden: () => false });
  for (const path of AWAY) {
    assert.equal(await ws.holdsFile(path), false, path);
    assert.equal(await ws.canon(path), null, path);
    assert.equal(editKind(resolve(root, path), root).kind, null, path);
    await ws.refusal('write_file', { path, content: 'x' });
    for (const [name, args] of [['read_file', { path }], ['write_file', { path, content: 'x' }], ['edit_file', { path, old_string: 'a', new_string: 'b' }], ['list_files', { path }]]) {
      await assert.rejects(async () => ws.run(name, args), `${name} ${path}`);
    }
  }
  assert.deepEqual(seen, []);
});
