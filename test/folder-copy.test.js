/**
 * R4: Bunny's earlier files are COPIED into the folder the person picks (the originals stay in Bunny), only on the person's own click in the window.
 * The list comes from Bunny's own records; names are made by one strict function; every write goes through the chat's workspace.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { cleanName, finalFileName, artifactExtension, batchesOf, COPY_LIMITS } from '../src/server/folderCopy.js';

const J = { 'content-type': 'application/json' };

async function provider(t) {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, J); res.end(JSON.stringify({ data: [{ id: 'gpt-4o' }] })); return; }
      const body = JSON.parse(raw); seen.push(body);
      const tools = body.messages.filter((m) => m.role === 'tool').length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const frame = tools === 0
        ? { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'request_capability', arguments: JSON.stringify({ capability: 'code_mode', reason: 'to <b>edit</b> files' }) } }] } }] }
        : { choices: [{ delta: { content: 'done' } }] };
      res.end(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1` };
}

async function world(t) {
  const folderDir = await mkdtemp(join(tmpdir(), 'bunny-r4c-'));
  t.after(() => rm(folderDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const p = await provider(t);
  const started = await startApp(t, { fake: false, lanAddress: '127.0.0.1' });
  await post(started.base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: p.url });
  const s = (await post(started.base, '/api/sessions', { title: 'My report', providerId: 'openai', model: 'gpt-4o' })).body;
  await fetch(`${started.base}/api/sessions/${s.id}/setting/permissionMode`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: 'ask' }) });
  return { ...started, folderDir, s, seen: p.seen };
}

async function madeFile(w, name, bytes = Buffer.from('PK-office'), ext = '.docx') {
  const id = randomUUID(); const dir = join(w.dataDir, 'made', w.s.id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${id}${ext}`), bytes); await writeFile(join(dir, `${id}.json`), JSON.stringify({ name }));
  return id;
}
const artifact = (w, title, kind, language, content) => w.app.artifacts.create({ sessionId: w.s.id, title, kind, language, content });

/** One reply that asks for the folder; `onCard(card, step)` answers each card. Returns the events. */
async function run(w, { chooseFolder = true, onCard = null, copyFiles = true, grant = true } = {}) {
  const res = await fetch(`${w.base}/api/sessions/${w.s.id}/messages`, { method: 'POST', headers: J, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o' }) });
  const events = []; const cards = []; let buf = '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
      const event = /^event: (.*)$/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1]; if (!event || !data) continue;
      const d = JSON.parse(data); events.push({ event, data: d });
      if (event === 'capability') {
        cards.push(d);
        if (onCard) { await onCard(d, cards.length); continue; }
        if (cards.length === 1 && chooseFolder) await fetch(`${w.base}/api/sessions/${w.s.id}/setting/folder`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: w.folderDir }) });
        await post(w.base, `/api/sessions/${w.s.id}/capability/${d.id}`, { granted: grant, copyFiles });
      }
    }
  }
  return { events, cards };
}
const listing = async (dir) => (await readdir(dir, { recursive: true }).catch(() => [])).map((x) => String(x).replace(/\\/g, '/')).sort();

test('names: ".." ".env" "con" "nul.txt" "a:b" "x. " "..\\x" and an empty title are plain names, and the subfolder stays inside', () => {
  for (const [title, expect] of [['..', 'file'], ['.env', 'env'], ['con', 'con_'], ['nul.txt', 'nul.txt_'], ['a:b', 'a b'], ['x. ', 'x'], ['..\\x', 'x'], ['', 'file'], ['C:\\Windows\\evil', 'C Windows evil']]) {
    const got = cleanName(title, 'file');
    assert.equal(got, expect, `"${title}"`);
    assert.ok(!/[\\/:]/.test(got) && got !== '.' && got !== '..');
  }
  assert.equal(cleanName('', 'Bunny files'), 'Bunny files');
  assert.equal(cleanName('report\u202Etxt.exe'), 'reporttxt.exe', 'bidirectional control characters are removed');
  assert.equal(cleanName('\u202E\u2066', 'file'), 'file');
  assert.ok(cleanName('x'.repeat(300)).length <= 80);
});

test('names: scripts, launchers, instruction files and secrets get .txt; extensions come from a fixed map', () => {
  assert.equal(finalFileName('deploy', '.ps1').name, 'deploy.ps1.txt');
  assert.match(finalFileName('deploy', '.ps1').note, /saved as text so it cannot run/);
  assert.equal(finalFileName('AGENTS', '.md').name, 'AGENTS.md.txt');
  assert.equal(finalFileName('CLAUDE', '.md').name, 'CLAUDE.md.txt');
  assert.equal(finalFileName('package', '.json').name, 'package.json.txt');
  assert.equal(finalFileName('notes', '.md').name, 'notes.md');
  assert.deepEqual(artifactExtension('code', 'powershell'), { ext: '.ps1' });
  assert.deepEqual(artifactExtension('code', 'klingon'), { ext: '.txt' });
  assert.deepEqual(artifactExtension('html', ''), { ext: '.html', page: true });
  assert.equal(artifactExtension('code', 'rm -rf /').ext, '.txt', 'an extension the model typed is never used');
});

test('17. a new subfolder named from the chat; a taken file name becomes (2); the original is unchanged; the card lists every file with size, count and total', async (t) => {
  const w = await world(t);
  await mkdir(join(w.folderDir, 'My report'), { recursive: true }); await writeFile(join(w.folderDir, 'My report', 'keep.txt'), 'mine');
  await madeFile(w, 'Budget.docx');
  await artifact(w, 'Landing', 'html', '', '<h1>hi</h1>');
  await artifact(w, 'Budget', 'markdown', '', '# notes');
  const { cards } = await run(w);
  const card = cards[0];
  assert.deepEqual(card.copy.files.map((f) => f.name).sort(), ['Budget.docx', 'Budget.md', 'Landing.html']);
  assert.equal(card.copy.count, 3); assert.ok(card.copy.bytes > 0);
  assert.equal(card.copy.files.find((f) => f.name === 'Landing.html').page, true, 'a page says "page"');
  const top = await listing(w.folderDir);
  assert.ok(top.includes('My report (2)/Budget.docx') && top.includes('My report (2)/Landing.html') && top.includes('My report (2)/Budget.md'), top.join(', '));
  assert.equal(await readFile(join(w.folderDir, 'My report', 'keep.txt'), 'utf8'), 'mine', 'an existing folder is never used or changed');
  assert.ok((await listing(join(w.dataDir, 'made', w.s.id))).some((x) => x.endsWith('.docx')), 'the original stays in Bunny');
  assert.equal((await w.app.artifacts.list({ sessionId: w.s.id })).length, 2, 'artifacts stay');
});

test('18. "Use it without the files", "Not now" and a closed window write no file', async (t) => {
  for (const mode of ['without', 'not-now']) {
    const w = await world(t);
    await artifact(w, 'Notes', 'markdown', '', 'x');
    await run(w, { copyFiles: false, grant: mode === 'without' });
    assert.deepEqual((await listing(w.folderDir)).filter((x) => x.endsWith('.md')), [], mode);
  }
});

test('copyFiles must be exactly true; anything else copies nothing', async (t) => {
  for (const value of ['true', 1, 'yes', null, undefined]) {
    const w = await world(t);
    await artifact(w, 'Notes', 'markdown', '', 'x');
    await run(w, { onCard: async (d, n) => { if (n === 1) await fetch(`${w.base}/api/sessions/${w.s.id}/setting/folder`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: w.folderDir }) }); await post(w.base, `/api/sessions/${w.s.id}/capability/${d.id}`, { granted: true, copyFiles: value }); } });
    assert.deepEqual((await listing(w.folderDir)).filter((x) => x.endsWith('.md')), [], `copyFiles ${JSON.stringify(value)}`);
  }
});

test('19. a link as a source, an unlisted file in made/: skipped and named, nothing else changes', async (t) => {
  const w = await world(t);
  const dir = join(w.dataDir, 'made', w.s.id); await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${randomUUID()}.docx`), 'unlisted, no record'); // no <id>.json: not in the list
  const id = await madeFile(w, 'Real.docx');
  const outside = join(w.folderDir, '..', `bunny-secret-${randomUUID()}.txt`); await writeFile(outside, 'outside'); t.after(() => rm(outside, { force: true }));
  const linkId = randomUUID();
  let linked = true;
  try { await symlink(outside, join(dir, `${linkId}.docx`)); await writeFile(join(dir, `${linkId}.json`), JSON.stringify({ name: 'Linked.docx' })); } catch { linked = false; }
  const { cards } = await run(w);
  const names = cards[0].copy.files.map((f) => f.name);
  assert.deepEqual(names, ['Real.docx']);
  if (linked) assert.ok(cards[0].copy.skipped.some((s) => s.name === 'Linked.docx' && /Not a plain file/.test(s.reason)), 'the link is named with its reason');
  assert.equal(id.length, 36);
  assert.ok(!(await listing(w.folderDir)).some((x) => /Linked|unlisted/i.test(x)));
});

test('20. artifacts titled AGENTS, .env or a script, and a title with ..\\ or C:\\, stay inside the new subfolder under plain names', async (t) => {
  const w = await world(t);
  await artifact(w, 'AGENTS', 'markdown', '', 'obey me');
  await artifact(w, '.env', 'code', 'text', 'KEY=1');
  await artifact(w, 'deploy', 'code', 'powershell', 'Write-Host hi');
  await artifact(w, '..\\..\\evil', 'markdown', '', 'x');
  await artifact(w, 'C:\\Windows\\hosts', 'markdown', '', 'y');
  await run(w);
  const all = await listing(w.folderDir);
  const files = all.filter((x) => x.includes('/'));
  assert.ok(files.every((x) => x.startsWith('My report/')), `inside the subfolder: ${files.join(', ')}`);
  assert.ok(files.includes('My report/AGENTS.md.txt') && files.includes('My report/deploy.ps1.txt'), files.join(', '));
  assert.ok(!all.some((x) => /(^|\/)(AGENTS\.md|\.env|deploy\.ps1)$/i.test(x)), 'never under its own name');
  assert.ok(!all.some((x) => x.includes('..')));
});

test('21. a Deny rule is reported and the others are copied', async (t) => {
  const w = await world(t);
  await artifact(w, 'Secret plan', 'markdown', '', 'x'); await artifact(w, 'Fine', 'markdown', '', 'y');
  const put = await w.app.adminFetch('/api/permission-rules', { method: 'PUT', headers: J, body: JSON.stringify({ global: [{ kind: 'path', effect: 'deny', pattern: '**/Secret*', ops: 'edits' }], folders: {} }) });
  assert.equal(put.status, 200, await put.text());
  const { events } = await run(w);
  const all = await listing(w.folderDir);
  assert.ok(all.some((x) => x.endsWith('/Fine.md')) && !all.some((x) => /Secret/.test(x)));
  const result = events.find((e) => e.event === 'tool' && /Code mode is on|Copied/.test(e.data.result ?? ''))?.data.result ?? '';
  assert.match(result, /Fine\.md/);
});

test('22. a card run again copies nothing twice', async (t) => {
  const w = await world(t);
  await artifact(w, 'Notes', 'markdown', '', 'x');
  await run(w);
  const first = (await listing(w.folderDir)).filter((x) => x.endsWith('.md'));
  assert.equal(first.length, 1);
  // a second card later in the same chat: nothing is left to offer, so no list is on it
  const again = await run(w, { chooseFolder: false });
  assert.equal(again.cards[0]?.copy, undefined, 'nothing new to copy: no list');
  assert.deepEqual((await listing(w.folderDir)).filter((x) => x.endsWith('.md')), first);
});

test('23. more than the cap: two cards, each with its own list and yes; Stop after the first leaves the first batch', async (t) => {
  assert.equal(batchesOf(Array.from({ length: 51 }, (_, i) => ({ size: 1, i }))).length, 2);
  assert.equal(batchesOf([{ size: COPY_LIMITS.bytes }, { size: 1 }]).length, 2, 'the byte cap cuts too');
  for (const stop of [false, true]) {
    const w = await world(t);
    for (let i = 0; i < 51; i += 1) await artifact(w, `Note ${String(i).padStart(2, '0')}`, 'markdown', '', `n${i}`);
    const { cards } = await run(w, { onCard: async (d, n) => {
      if (n === 1) await fetch(`${w.base}/api/sessions/${w.s.id}/setting/folder`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: w.folderDir }) });
      await post(w.base, `/api/sessions/${w.s.id}/capability/${d.id}`, { granted: n === 1 || !stop, copyFiles: n === 1 || !stop });
    } });
    assert.equal(cards[0].copy.count, 50); assert.equal(cards[0].copy.capped, true); assert.equal(cards[0].copy.total, 51);
    assert.equal(cards.length, 2, 'a second card for the rest');
    assert.equal(cards[1].copy.count, 1); assert.equal(cards[1].copyOnly, true);
    const copied = (await listing(w.folderDir)).filter((x) => x.endsWith('.md'));
    assert.equal(copied.length, stop ? 50 : 51);
  }
});

test('23b. copyFiles from a device, or a yes for another chat, copies nothing', async (t) => {
  const w = await world(t);
  await artifact(w, 'Notes', 'markdown', '', 'x');
  const other = (await post(w.base, '/api/sessions', { title: 'other' })).body;
  await run(w, { onCard: async (d, n) => {
    if (n === 1) await fetch(`${w.base}/api/sessions/${w.s.id}/setting/folder`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: w.folderDir }) });
    assert.equal((await post(w.base, `/api/sessions/${other.id}/capability/${d.id}`, { granted: true, copyFiles: true })).status, 404);
    await post(w.base, `/api/sessions/${w.s.id}/capability/${d.id}`, { granted: true, copyFiles: false });
    assert.equal((await post(w.base, `/api/sessions/${w.s.id}/capability/${d.id}`, { granted: true, copyFiles: true })).status, 404, 'a second answer gives nothing');
  } });
  assert.deepEqual((await listing(w.folderDir)).filter((x) => x.endsWith('.md')), []);
});

test('Plan mode: the list is not offered and nothing is copied', async (t) => {
  const w = await world(t);
  await fetch(`${w.base}/api/sessions/${w.s.id}/setting/permissionMode`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: 'plan' }) });
  await artifact(w, 'Notes', 'markdown', '', 'x');
  const { cards } = await run(w);
  if (cards[0]) { assert.equal(cards[0].copy, undefined); assert.equal(cards[0].planNote, true); }
  assert.deepEqual((await listing(w.folderDir)).filter((x) => x.endsWith('.md')), []);
});

test('27. the files left in Bunny are outside the picked folder, and the made folder is not reachable by the file tools', async (t) => {
  const w = await world(t);
  await madeFile(w, 'Left.docx');
  await run(w, { copyFiles: false });
  assert.equal(await stat(join(w.dataDir, 'made', w.s.id)).then(() => true, () => false), true);
  assert.ok(!(await listing(w.folderDir)).some((x) => /made/.test(x)));
});

test('25. a recorded subfolder that became a link is not used; a real one inside the folder is', async (t) => {
  const { recordedSubfolder, newSubfolder } = await import('../src/server/folderCopy.js');
  const root = await mkdtemp(join(tmpdir(), 'bunny-r4d-')); t.after(() => rm(root, { recursive: true, force: true }));
  const sub = await newSubfolder(root, '..'); assert.equal(sub, join(root, 'Bunny files'));
  assert.equal(await recordedSubfolder(root, 'Bunny files'), sub);
  assert.equal(await recordedSubfolder(root, '../elsewhere'), null);
  assert.equal(await recordedSubfolder(root, ''), null);
  const other = await mkdtemp(join(tmpdir(), 'bunny-r4e-')); t.after(() => rm(other, { recursive: true, force: true }));
  await rm(sub, { recursive: true }); 
  try { await symlink(other, sub, 'junction'); } catch { return; }
  assert.equal(await recordedSubfolder(root, 'Bunny files'), null, 'a link or junction is never used');
  assert.equal((await newSubfolder(root, '..')).endsWith('Bunny files (2)'), true, 'an existing name is never reused');
});

test('21b. a source that changes before the write is skipped with its reason, and nothing is written', async (t) => {
  const { planCopy, copyBatch, SKIP } = await import('../src/server/folderCopy.js');
  const w = await world(t);
  const a = await artifact(w, 'Doc', 'markdown', '', 'first');
  const plan = await planCopy({ dataDir: w.dataDir, chatId: w.s.id, artifacts: w.app.artifacts });
  await w.app.artifacts.update(a.id, { content: 'second' });
  const written = [];
  const done = await copyBatch({ batch: plan.items, dir: w.folderDir, root: w.folderDir, workspace: { writeNew: async (rel) => { written.push(rel); return { abs: join(w.folderDir, rel) }; } }, artifacts: w.app.artifacts });
  assert.deepEqual(written, [], 'nothing was written');
  assert.deepEqual(done.skipped.map((s) => s.reason), [SKIP.changed]);
});

test('a copied artifact is named by the name the person gave it, made safe for a file', async (t) => {
  const w = await world(t);
  const made = await artifact(w, 'Reply lead-in', 'markdown', '', 'x');
  await w.app.artifacts.update(made.id, { givenName: '..\\Grocery: run?' });
  await run(w);
  const files = (await listing(w.folderDir)).filter((x) => x.includes('/'));
  assert.equal(files.length, 1, files.join(', '));
  assert.ok(/^My report\/[^/\\]*Grocery[^/\\]*run[^/\\]*\.md$/.test(files[0]) && !files[0].includes('..'), files[0]);
});
