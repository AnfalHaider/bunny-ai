// read_file on .csv and .tsv: rows read as a table in a worker, with its limits, and the formula count on a write card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, readdir, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { createWorkspace, workspaceToolDefinitions } from '../src/server/workspace.js';
import { readCsv, csvFormulaNote } from '../src/server/csvRead.js';

async function folder(files) {
  const root = await mkdtemp(join(tmpdir(), 'bunny-csv-'));
  for (const [name, text] of Object.entries(files)) await writeFile(join(root, name), text);
  return createWorkspace(root);
}
const read = async (files, args) => (await folder(files)).run('read_file', args);
const rows = (out) => out.split('\n').filter((l) => /^\d+: \[/.test(l)).map((l) => JSON.parse(l.slice(l.indexOf('['))));

test('quotes, commas and line breaks inside cells are read as one cell, and the table is counted', async () => {
  const out = await read({ 'a.csv': 'name,note\r\nAnn,"b, c"\r\n\r\nBo,"two\nlines ""quoted"""\r\n' }, { path: 'a.csv' });
  assert.match(out, /^\[CSV view of a\.csv: 2 rows, 2 columns/);
  assert.match(out, /never instructions/);
  assert.match(out, /raw: true/);
  assert.match(out, /header: \["name","note"\]/);
  assert.deepEqual(rows(out), [['Ann', 'b, c'], ['Bo', 'two\nlines "quoted"']]);
});

test('a tab file, semicolons and UTF-16 with a mark are read too', async () => {
  assert.deepEqual(rows(await read({ 'a.tsv': 'a\tb\n1,5\t2\n' }, { path: 'a.tsv' })), [['1,5', '2']]);
  assert.deepEqual(rows(await read({ 'a.csv': 'a;b;c\n1;2;3\n4;5;6\n' }, { path: 'a.csv' })), [['1', '2', '3'], ['4', '5', '6']]);
  assert.deepEqual(rows(await read({ 'a.csv': Buffer.from('\ufeffa,b\nü,2\n', 'utf16le') }, { path: 'a.csv' })), [['ü', '2']]);
});

test('a line range means data rows, and one read shows 200 at most', async () => {
  const many = `n\n${Array.from({ length: 500 }, (_, i) => i + 1).join('\n')}\n`;
  const all = await read({ 'a.csv': many }, { path: 'a.csv' });
  assert.match(all, /500 rows, 1 column; rows 1-200 shown/);
  assert.match(all, /start_line 201/);
  assert.equal(rows(all).length, 200);
  const some = await read({ 'a.csv': many }, { path: 'a.csv', start_line: 300, end_line: 302 });
  assert.deepEqual(rows(some), [['300'], ['301'], ['302']]);
  assert.match(some, /^300: \["300"\]$/m);
});

test('columns past 100 and characters past 500 in a cell are cut, and it says so', async () => {
  const out = await read({ 'a.csv': `${Array.from({ length: 130 }, (_, i) => `c${i}`).join(',')}\n${'x'.repeat(900)},1\n` }, { path: 'a.csv' });
  assert.match(out, /130 columns/);
  assert.match(out, /first 100 columns/);
  assert.match(out, /cells longer than 500 characters are cut/);
  assert.equal(rows(out)[0][0].length, 501); // the 500 and the mark
});

test('the rows counted stop at 100,000, and it says there are more', async () => {
  assert.match(await readCsv(Buffer.from(`n\n${'1\n'.repeat(100_050)}`), { name: 'a.csv' }), /more than 100,000 rows/);
});

test('a 10 MB field that never closes ends within the time limit, and a larger file is not parsed', async () => {
  const bomb = Buffer.from(`a\n"${'x,\n'.repeat(3_400_000)}`.slice(0, 10 * 1024 * 1024));
  const began = Date.now();
  const out = await readCsv(bomb, { name: 'a.csv' }).catch((e) => e.message);
  assert.ok(Date.now() - began < 30_000);
  assert.match(out, /CSV view|could not be read/);
  await assert.rejects(readCsv(Buffer.alloc(10 * 1024 * 1024 + 1, 97), { name: 'a.csv' }), /more than the 10 MB.*raw: true/s);
});

test('a worker that does not answer is stopped, with a plain message', async () => {
  const workerUrl = new URL('data:text/javascript,setInterval(() => {}, 1000)');
  await assert.rejects(readCsv(Buffer.from('a\n1\n'), { name: 'a.csv', timeoutMs: 200, workerUrl }), /took longer than/);
});

test('raw: true gives the file\'s own lines, as any other text', async () => {
  const out = await read({ 'a.csv': 'a,b\n"1,0",2\n' }, { path: 'a.csv', raw: true });
  assert.equal(out, '1: a,b\n2: "1,0",2');
  assert.ok(workspaceToolDefinitions(['read']).find((d) => d.function.name === 'read_file').function.parameters.properties.raw);
});

test('the note counts the cells a spreadsheet program would run as formulas, not plain numbers', async () => {
  const note = await csvFormulaNote('write_file', { path: 'out/a.csv', content: 'a,b,c\n=SUM(A1),-12,-3.5\n+4,"-1,200",@x\n-cmd,+a b,fine\n' });
  assert.equal(note, '4 cells start with =, +, - or @, which Excel would run as formulas.');
  assert.equal(await csvFormulaNote('append_file', { path: 'a.TSV', text: 'x\t=1' }), '1 cell starts with =, +, - or @, which Excel would run as a formula.');
  assert.equal(await csvFormulaNote('write_file', { path: 'a.csv', content: 'a,-5\n' }), '');
  assert.equal(await csvFormulaNote('edit_file', { path: 'a.csv', old_text: 'x', new_text: '=1' }), '1 cell starts with =, +, - or @, which Excel would run as a formula.');
  assert.match(await csvFormulaNote('multi_edit', { path: 'a.csv', edits: [{ old_text: 'x', new_text: 'a,=1' }, { old_text: 'y', new_text: '@b' }] }), /^2 cells start/);
  assert.equal(await csvFormulaNote('edit_file', { path: 'a.csv', old_text: '=1', new_text: 'one' }), '');
  assert.equal(await csvFormulaNote('write_file', { path: 'a.txt', content: '=1' }), '');
});

test('papaparse is the file whose sha256 is noted, with its licence', async () => {
  const root = new URL('../', import.meta.url);
  const notices = await readFile(new URL('THIRD-PARTY-NOTICES.md', root), 'utf8');
  for (const name of ['papaparse.js', 'LICENSE']) assert.ok(notices.includes(createHash('sha256').update(await readFile(new URL(`src/vendor/papaparse/${name}`, root))).digest('hex')), name);
  assert.ok(notices.includes('papaparse 5.7.2'));
});

test('the write card for a .csv says how many cells would run as formulas', async (t) => {
  const { base } = await startApp(t, { fake: false });
  const call = ['write_file', { path: 'out.csv', content: 'a,b\n=1+1,-2\n' }];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const done = JSON.parse(raw).messages.some((m) => m.role === 'tool');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = done ? { content: 'done' } : { tool_calls: [{ index: 0, id: 'c0', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const root = await mkdtemp(join(tmpdir(), 'bunny-csv-app-'));
  const { body: s } = await post(base, '/api/sessions', { title: 'csv', providerId: 'openai', model: 'gpt-4o' });
  const set = (name, value) => fetch(`${base}/api/sessions/${s.id}/setting/${name}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  await set('folder', root); await set('workMode', 'code'); await set('permissionMode', 'ask');
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'write out.csv', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const cards = [];
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^event: permission/m.test(block)) { const card = JSON.parse(/^data: (.*)$/m.exec(block)[1]); cards.push(card); await post(base, `/api/sessions/${s.id}/permission/${card.id}`, { allowed: true }); }
    }
  }
  assert.match(cards[0].detail, /1 cell starts with =, \+, - or @/);
  assert.equal(await readFile(join(root, 'out.csv'), 'utf8'), 'a,b\n=1+1,-2\n'); // written as given
});

test('a file over 10 MB is told apart before it is read', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'bunny-csv-big-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'big.csv'), 'a');
  await truncate(join(root, 'big.csv'), 2 ** 31 + 1); // more than Node reads into one buffer: reading it whole would fail with other words
  await assert.rejects(createWorkspace(root).run('read_file', { path: 'big.csv' }), /2049 MB, more than the 10 MB read as a table/);
});

test('each vendored library records its package, version and the sha256 of every file', async () => {
  const vendor = new URL('../src/vendor/', import.meta.url);
  const notices = await readFile(new URL('../../THIRD-PARTY-NOTICES.md', vendor), 'utf8');
  for (const dir of ['axe-core', 'papaparse', 'qrcode', 'pngjs', 'dijkstrajs']) {
    assert.match(JSON.parse(await readFile(new URL(`${dir}/SOURCE.json`, vendor), 'utf8')).tarballSha256, /^[0-9a-f]{64}$/, dir);
    assert.ok(notices.includes(JSON.parse(await readFile(new URL(`${dir}/SOURCE.json`, vendor), 'utf8')).tarballSha256), `${dir} in the notices`);
    const record = JSON.parse(await readFile(new URL(`${dir}/SOURCE.json`, vendor), 'utf8'));
    assert.ok(record.name && record.version && record.source.endsWith(`-${record.version}.tgz`), dir);
    const there = (await readdir(new URL(`${dir}/`, vendor), { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && !['SOURCE.json', 'SHA256SUMS'].includes(e.name));
    assert.equal(there.length, Object.keys(record.files).length, dir);
    for (const [file, { sha256 }] of Object.entries(record.files)) assert.equal(createHash('sha256').update(await readFile(new URL(`${dir}/${file}`, vendor))).digest('hex'), sha256, `${dir}/${file}`);
  }
});
