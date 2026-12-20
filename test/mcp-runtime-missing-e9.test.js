import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalMcp, runtimeMissing, LocalMcpError } from '../src/server/mcpLocal.js';

// E9 (live-test audit): a local connector whose program is not installed says what to install, before starting anything. Fake PATH folders only.
async function pathWith(names) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-e9-'));
  for (const n of names) await writeFile(join(dir, n), '');
  return dir;
}

test('npx and node missing: "Node.js is needed ... nodejs.org ... press Test"', async (t) => {
  const empty = await pathWith([]);
  t.after(() => rm(empty, { recursive: true, force: true }));
  const env = { PATH: empty };
  assert.equal(runtimeMissing('npx', { name: 'Notes', env, platform: 'win32' }), 'Node.js is needed to start Notes: install it from nodejs.org, then press Test.');
  assert.match(runtimeMissing('node', { env, platform: 'win32' }), /^Node\.js is needed: install it from nodejs\.org, then press Test\.$/);
});

test('the other runtimes name their own installer: uvx, python, docker', async (t) => {
  const empty = await pathWith([]);
  t.after(() => rm(empty, { recursive: true, force: true }));
  const env = { PATH: empty };
  assert.match(runtimeMissing('uvx', { env, platform: 'win32' }), /uv .* docs\.astral\.sh\/uv/);
  assert.match(runtimeMissing('python3', { env, platform: 'win32' }), /Python is needed.*python\.org/);
  assert.match(runtimeMissing('docker', { env, platform: 'win32' }), /Docker Desktop.*docker\.com/);
});

test('a program that is on PATH (npx.cmd on Windows, node.exe) is not reported', async (t) => {
  const dir = await pathWith(['npx.cmd', 'node.exe']);
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.equal(runtimeMissing('npx', { env: { PATH: dir }, platform: 'win32' }), null);
  assert.equal(runtimeMissing('node.exe', { env: { PATH: dir }, platform: 'win32' }), null);
});

test('an unknown program, or one given by its path, is left to the start', () => {
  assert.equal(runtimeMissing('my-own-server', { env: { PATH: '' }, platform: 'win32' }), null);
  assert.equal(runtimeMissing('C:\\tools\\npx.cmd', { env: { PATH: '' }, platform: 'win32' }), null);
});

test('starting a connector with npx while it is missing from PATH refuses before any program runs', async (t) => {
  const keep = process.env.PATH;
  const empty = await pathWith([]);
  t.after(async () => { process.env.PATH = keep; if (process.env.Path !== undefined) process.env.Path = keep; await rm(empty, { recursive: true, force: true }); });
  process.env.PATH = empty;
  if (process.env.Path !== undefined) process.env.Path = empty;
  const local = createLocalMcp();
  await assert.rejects(local.listTools({ id: 'x', name: 'Notes', type: 'local', command: 'npx', args: ['-y', 'some-server'] }), (err) => err instanceof LocalMcpError && err.code === 'mcp.runtimeMissing' && /Node\.js is needed to start Notes: install it from nodejs\.org, then press Test\./.test(err.message));
});
