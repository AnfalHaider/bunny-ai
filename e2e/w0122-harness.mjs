// QA 2026-12-22 (0.1.20): short pass on the new harness. Invented profile (dataDir temp, BUNNY_FAKE_UPSTREAM=1), invented folder, scripted stand-in model, request guard ON, no real network.
//   node e2e/w0122-harness.mjs
// H1 folder-at-a-glance start   H2 "save in out/x.md" writes the file   H3 end check lists a missing item   H4 model name on the reply (API field + page)
// H5 an Allow for this chat is listed   H6 Plan mode clears it for good   H7 deleting the chat clears it
import { chromium } from 'playwright'; import { createServer } from 'node:http'; import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
process.env.BUNNY_FAKE_UPSTREAM = '1'; process.env.BUNNY_CONFINE_DEFAULT = 'off';
const root = process.cwd(); const imp = (p) => import(pathToFileURL(resolve(root, p)).href);
const { createApp } = await imp('src/server/app.js'); const { memorySecretStore } = await imp('src/providers/connections.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = []; const row = (id, expected, actual, ok) => { rows.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   expected: ${expected}\n   actual:   ${String(actual).slice(0, 700)}`); };
const j = { 'content-type': 'application/json' };
const seen = []; let queue = [];
const model = createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
  if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"scripted-model-x"}]}'); return; }
  let body = {}; try { body = JSON.parse(raw); } catch { /* none */ } seen.push(body);
  const step = queue.shift() ?? 'Finished. Left: Nothing.';
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
  res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`); }); });
await new Promise((r) => model.listen(0, '127.0.0.1', r));
const folder = mkdtempSync(join(tmpdir(), 'qa22-folder-')); mkdirSync(join(folder, 'app')); mkdirSync(join(folder, 'out')); mkdirSync(join(folder, 'docs'));
writeFileSync(join(folder, 'package.json'), '{"name":"invented"}'); writeFileSync(join(folder, 'board.md'), '# Board\nShip the invented thing.\n'); writeFileSync(join(folder, 'AGENTS.md'), '# Rules\nUse tabs.\n'); writeFileSync(join(folder, 'README.md'), '# Invented\n'); writeFileSync(join(folder, 'app', 'main.js'), 'x\n'); writeFileSync(join(folder, 'docs', 'plan.md'), 'p\n');
const app = await createApp({ secretStore: memorySecretStore(), localGuard: true, folderPickerOnly: false, dataDir: mkdtempSync(join(tmpdir(), 'qa22-data-')), fake: true });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`;
const api = async (path, method = 'GET', body) => { const r = await app.adminFetch(path, { method, headers: j, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let b = null; try { b = JSON.parse(t); } catch { b = t; } return { status: r.status, body: b }; };
const prov = await api('/api/providers/custom', 'POST', { name: 'Scripted', baseUrl: `http://127.0.0.1:${model.address().port}/v1` }); const providerId = prov.body?.id ?? prov.body?.providerId ?? 'custom'; await api('/api/settings', 'PUT', { modelFilter: 'all' });
console.log('provider', JSON.stringify(prov.body).slice(0, 160), '->', providerId);
const newChat = async (mode) => { const s = (await api('/api/sessions', 'POST', { title: 'qa' })).body; await api(`/api/sessions/${s.id}/setting/permissionMode`, 'PATCH', { value: mode }); await api(`/api/sessions/${s.id}/setting/folder`, 'PATCH', { value: folder }); return s.id; };
// send a message; read the stream; answer permission cards with `answerWith` (null = never answer)
const send = async (id, content, answerWith) => {
  const r = await app.adminFetch(`/api/sessions/${id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId, model: 'scripted-model-x', workMode: 'code' }) });
  const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = ''; const events = [];
  for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /event: (\S+)/.exec(blk)?.[1]; let data = null; try { data = JSON.parse(/data: (.*)/s.exec(blk)?.[1] ?? 'null'); } catch { /* skip */ } events.push({ ev, data }); if (ev === 'permission' && answerWith) await api(`/api/sessions/${id}/permission/${data.id}`, 'POST', answerWith); } }
  return events;
};
const text = (b) => JSON.stringify(b.messages ?? []);
try {
  // H1 + H2: Auto mode, a request that names out/x.md
  let id = await newChat('auto'); seen.length = 0; queue = [{ name: 'write_file', args: { path: 'out/x.md', content: '# X' } }, 'Saved out/x.md. Left: Nothing.'];
  await send(id, 'summarise the board and save it in out/x.md');
  const first = text(seen[0] ?? {});
  const names = ['board.md', 'AGENTS.md', 'README.md', 'package.json', 'app', 'docs'].filter((n) => first.includes(n));
  row('H1 folder-at-a-glance start', 'the first request to the model already names the folder entries, marks the project root, and says to read the files first', JSON.stringify({ names, projectRoot: /project root/i.test(first), readFirst: /Read the files above/i.test(first), fileCount: /\b\d+ files?\b/i.test(first) }), names.length === 6 && /project root/i.test(first) && /Read the files above/i.test(first));
  row('H2 "save in out/x.md" writes the file', 'out/x.md exists with the model\'s content', existsSync(join(folder, 'out', 'x.md')) ? readFileSync(join(folder, 'out', 'x.md'), 'utf8') : 'no file', existsSync(join(folder, 'out', 'x.md')));

  // H3: the reply claims done but writes no file; the end check names the missing file once, and the file is then written
  id = await newChat('auto'); seen.length = 0; queue = ['Done. I wrote the notes. Left: Nothing.', { name: 'write_file', args: { path: 'out/y.md', content: 'y' } }, 'Saved out/y.md. Left: Nothing.'];
  const ev3 = await send(id, 'write the notes and save them as out/y.md');
  const second = text(seen[1] ?? {});
  row('H3 end check lists the missing item', 'a second request carries what is not there (out/y.md); the file is then written; nothing is silently accepted', JSON.stringify({ requests: seen.length, namesMissing: /out\/y\.md/.test(second) && /not there|missing|not done/i.test(second), fileWritten: existsSync(join(folder, 'out', 'y.md')) }), seen.length >= 2 && /out\/y\.md/.test(second) && existsSync(join(folder, 'out', 'y.md')));

  // H4: the model name on the reply
  const sess = (await api(`/api/sessions/${id}`)).body; const last = [...(sess.messages ?? [])].reverse().find((m) => m.role === 'assistant');
  row('H4a reply record names the model', 'the stored reply carries the model id that answered', JSON.stringify({ model: last?.model, providerId: last?.providerId }), last?.model === 'scripted-model-x');

  const id3 = id;
  { const browser = await chromium.launch(); const pg = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(String(e).slice(0, 120)));
    await pg.goto(base + '/'); await pg.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'code'); }); await pg.goto(base + `/?s=${id3}`); await pg.waitForSelector('.msg', { timeout: 15000 }).catch(() => {}); await wait(1500);
    const body = (await pg.locator('body').innerText()).replace(/\s+/g, ' '); const hit = /scripted-model-x/i.exec(body); const ctxs = hit ? body.slice(Math.max(0, hit.index - 60), hit.index + 80) : '';
    row('H4b the page shows the model on the reply', 'the reply in the open chat names scripted-model-x', JSON.stringify({ shown: !!hit, around: ctxs, errs }), !!hit); await browser.close(); }
  // H5-H7: Allows
  id = await newChat('ask'); seen.length = 0; queue = [{ name: 'run_command', args: { command: 'echo qa22' } }, 'Ran it. Left: Nothing.'];
  const evA = await send(id, 'run echo qa22 in the folder', { allowed: true, kind: true });
  const cards = evA.filter((e) => e.ev === 'permission').length;
  let kinds = (await api(`/api/sessions/${id}/allow-kinds`)).body;
  row('H5 an Allow for this chat is listed', 'one permission card was answered and the chat lists an allowed kind', JSON.stringify({ cards, offeredKind: evA.filter((e) => e.ev === 'permission').map((e) => !!e.data.kind), kinds: kinds?.kinds?.map((k) => k.label) }), cards >= 1 && (kinds?.kinds?.length ?? 0) >= 1);
  await api(`/api/sessions/${id}/setting/permissionMode`, 'PATCH', { value: 'plan' }); const inPlan = (await api(`/api/sessions/${id}/allow-kinds`)).body;
  await api(`/api/sessions/${id}/setting/permissionMode`, 'PATCH', { value: 'ask' }); const back = (await api(`/api/sessions/${id}/allow-kinds`)).body;
  seen.length = 0; queue = [{ name: 'run_command', args: { command: 'echo qa22' } }, 'Ran it again. Left: Nothing.']; const evB = await send(id, 'run echo qa22 again', { allowed: false });
  const cardsAgain = evB.filter((e) => e.ev === 'permission').length;
  row('H6 Plan mode clears the Allows for good', 'after Plan the list is empty, stays empty back in Ask, and the same command asks again', JSON.stringify({ inPlan: inPlan?.kinds?.length, back: back?.kinds?.length, askedAgain: cardsAgain }), (inPlan?.kinds?.length ?? 1) === 0 && (back?.kinds?.length ?? 1) === 0 && cardsAgain >= 1);
  // H7: delete the chat
  id = await newChat('ask'); seen.length = 0; queue = [{ name: 'run_command', args: { command: 'echo qa22b' } }, 'Ran it. Left: Nothing.']; await send(id, 'run echo qa22b', { allowed: true, kind: true });
  const before = (await api(`/api/sessions/${id}/allow-kinds`)).body?.kinds?.length ?? 0; const del = await api(`/api/sessions/${id}`, 'DELETE'); const gone = (await api('/api/sessions')).body.some?.((s) => s.id === id);
  const after = (await api(`/api/sessions/${id}/allow-kinds`)).body?.kinds?.length ?? 0;
  row('H7 deleting the chat clears its Allows', 'the chat had an Allow before; after Delete the chat is gone and lists none', JSON.stringify({ before, deleteStatus: del.status, stillListed: gone, after }), before >= 1 && del.status < 300 && !gone && after === 0);
  writeFileSync(join(process.env.OUT ?? tmpdir(), 'w0122-last-id.txt'), 'ok');
} catch (e) { console.log('ERROR', e?.stack ?? e); } finally { app.server.close(); model.close(); }
console.log(`${rows.filter((r) => r.ok).length}/${rows.length} rows passed`); process.exit(0);
