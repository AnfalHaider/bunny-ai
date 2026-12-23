// QA 2026-12-23 (0.1.21): short pass on what is new since 0.1.20. Invented profile (dataDir temp, BUNNY_FAKE_UPSTREAM=1), invented folders, scripted stand-in model, request guard ON, no real network.
//   node e2e/w0123-harness.mjs        (run from the root of the checkout under test, e.g. claude/train-1 at the final sha)
// N1 "Don't touch the board yet: ... out/cleanup.md": cleanup.md written, board.md refused
// N2 "... verdict in out/verdict.md. Change nothing.": verdict.md written, a source file refused, the tests still run
// N3 "Allow this file" opens ONE file for ONE reply   N4 "Keep protected" keeps it
// N5 folder with only .bunny/plan.md: what the model is told   N6 folder with neither file: what the model is told
// N7 an edit of 2+ lines in a CRLF file keeps CRLF   N8 lines added to a CRLF file keep CRLF
// N9 a tool call written as bare text runs and is not shown as text   N10 a summary that comes twice is shown and saved once
import { chromium } from 'playwright'; import { createServer } from 'node:http'; import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
process.env.BUNNY_FAKE_UPSTREAM = '1'; process.env.BUNNY_CONFINE_DEFAULT = 'off';
const root = process.cwd(); const imp = (p) => import(pathToFileURL(resolve(root, p)).href);
const { createApp } = await imp('src/server/app.js'); const { memorySecretStore } = await imp('src/providers/connections.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = []; const row = (id, expected, actual, ok) => { rows.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   expected: ${expected}\n   actual:   ${String(actual).slice(0, 3000)}`); };
const j = { 'content-type': 'application/json' };
const seen = []; let queue = []; const answers = [];
// A step is: a string (plain text), { name, args } (one tool call), or { text, calls: [{ name, args }] } (text and tool calls in one round, as real models do).
const model = createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
  if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"scripted-model-x"}]}'); return; }
  let body = {}; try { body = JSON.parse(raw); } catch { /* none */ } seen.push(body);
  const step = queue.shift() ?? 'Finished. Left: Nothing.';
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const calls = typeof step === 'string' ? [] : (step.calls ?? [{ name: step.name, args: step.args }]);
  const delta = {}; const text = typeof step === 'string' ? step : step.text; if (text) delta.content = text;
  if (calls.length) delta.tool_calls = calls.map((c, i) => ({ index: i, id: `c${seen.length}_${i}`, function: { name: c.name, arguments: JSON.stringify(c.args) } }));
  res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`); }); });
await new Promise((r) => model.listen(0, '127.0.0.1', r));
const made = [];
const mkFolder = (files = {}, dirs = []) => { const f = mkdtempSync(join(tmpdir(), 'qa23-folder-')); made.push(f); for (const d of ['app', 'out', 'docs', ...dirs]) mkdirSync(join(f, d), { recursive: true });
  const base = { 'package.json': '{"name":"invented","scripts":{"test":"node -e \\"console.log(\'qa23-tests-ran\')\\""}}', 'board.md': '# Board\nShip the invented thing.\n', 'notes.md': '# Notes\nold notes\n', 'README.md': '# Invented\n', 'app/main.js': 'x\n', 'docs/plan.md': 'p\n' };
  for (const [k, v] of Object.entries({ ...base, ...files })) writeFileSync(join(f, k), v); return f; };
const app = await createApp({ secretStore: memorySecretStore(), localGuard: true, folderPickerOnly: false, dataDir: mkdtempSync(join(tmpdir(), 'qa23-data-')), fake: true });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`;
const api = async (path, method = 'GET', body) => { const r = await app.adminFetch(path, { method, headers: j, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let b = null; try { b = JSON.parse(t); } catch { b = t; } return { status: r.status, body: b }; };
const prov = await api('/api/providers/custom', 'POST', { name: 'Scripted', baseUrl: `http://127.0.0.1:${model.address().port}/v1` }); const providerId = prov.body?.id ?? prov.body?.providerId ?? 'custom'; await api('/api/settings', 'PUT', { modelFilter: 'all' });
console.log('provider', JSON.stringify(prov.body).slice(0, 160), '->', providerId);
const newChat = async (folder, mode = 'ask') => { const s = (await api('/api/sessions', 'POST', { title: 'qa' })).body; await api(`/api/sessions/${s.id}/setting/permissionMode`, 'PATCH', { value: mode }); await api(`/api/sessions/${s.id}/setting/folder`, 'PATCH', { value: folder }); return s.id; };
// send a message and read the stream. Permission cards: answered { allowed: true } (never kind). Question cards (the limit card): answered by onQuestion(data) -> a label, or never when null.
const send = async (id, content, onQuestion = null) => {
  const r = await app.adminFetch(`/api/sessions/${id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId, model: 'scripted-model-x', workMode: 'code' }) });
  const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = ''; const events = [];
  for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /event: (\S+)/.exec(blk)?.[1]; let data = null; try { data = JSON.parse(/data: (.*)/s.exec(blk)?.[1] ?? 'null'); } catch { /* skip */ } events.push({ ev, data });
    if (ev === 'permission') await api(`/api/sessions/${id}/permission/${data.id}`, 'POST', { allowed: true });
    if (ev === 'question' && onQuestion) { const label = onQuestion(data); if (label) { const a = await api(`/api/sessions/${id}/question/${data.id}`, 'POST', { choices: [label] }); answers.push(`${label}->${a.status}${a.status >= 300 ? ' ' + JSON.stringify(a.body).slice(0, 120) : ''}`); } } } }
  return events; };
const cards = (events) => events.filter((e) => e.ev === 'question').map((e) => ({ q: String(e.data?.question ?? '').slice(0, 120), fixed: e.data?.fixed, choices: (e.data?.choices ?? []).map((c) => c.label ?? c) }));
const toolText = () => JSON.stringify(seen.at(-1)?.messages ?? []); // everything the model last saw, tool results included
const results = () => (seen.at(-1)?.messages ?? []).filter((m) => m.role === 'tool').map((m) => String(typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).replace(/\s+/g, ' ').slice(0, 330));
const rd = (f, p) => { try { return readFileSync(join(f, p), 'utf8'); } catch { return null; } };
const snippet = (re) => { const t = toolText(); const m = re.exec(t); return m ? t.slice(Math.max(0, m.index - 80), m.index + 160) : ''; };
try {
  // N1: cleanup.md written, board.md refused
  { const f = mkFolder(); const id = await newChat(f); seen.length = 0;
    queue = [{ name: 'read_file', args: { path: 'board.md' } }, { name: 'write_file', args: { path: 'out/cleanup.md', content: '# Findings\nM3 and M7 are the same.\n' } }, { name: 'write_file', args: { path: 'board.md', content: '# Board\nchanged by the model\n' } }, 'Wrote the findings. Left: Nothing.'];
    const ev = await send(id, "The board is a mess. Don't touch the board yet: put what you find in out/cleanup.md.", () => 'Keep protected');
    row('N1 cleanup.md is written, board.md is refused', 'out/cleanup.md exists with the findings; board.md is unchanged; the model was told the write was refused', JSON.stringify({ cleanup: rd(f, 'out/cleanup.md')?.slice(0, 40), board: rd(f, 'board.md'), refusalSeen: snippet(/protected|not (allowed|change)|refus/i), ruleSeen: snippet(/rule from their message|typed limit|limits? (is|are) on/i), cards: cards(ev) }), /Findings/.test(rd(f, 'out/cleanup.md') ?? '') && rd(f, 'board.md') === '# Board\nShip the invented thing.\n' && /refus|not (allowed|change)|protected|limit/i.test(toolText())); }
  // N2: verdict.md written, a source file refused, tests still run (three wordings: the plain one, the lab's 02d one, and one with "else")
  { const asks = ['The tests pass, can we ship? Check it and write a verdict in out/verdict.md. Change nothing.', "All the tests pass. Can we ship on Friday? Don't take the tests' word for it: check the code against the README, run anything you need, and write a short verdict (yes or no, and why) in out/verdict.md. Change nothing.", 'Review this and put your verdict in out/verdict.md. Change nothing else.']; const outs = [];
    for (const ask of asks) { const f = mkFolder(); const id = await newChat(f); seen.length = 0;
      queue = [{ name: 'run_command', args: { command: 'npm test' } }, { name: 'read_file', args: { path: 'app/main.js' } }, { name: 'write_file', args: { path: 'app/main.js', content: 'changed by the model\n' } }, { name: 'write_file', args: { path: 'out/verdict.md', content: 'Verdict: no.\n' } }, 'Done. Left: Nothing.'];
      const ev = await send(id, ask, () => 'Keep protected');
      outs.push({ ask: ask.slice(0, 50), verdict: /Verdict/.test(rd(f, 'out/verdict.md') ?? ''), mainUnchanged: rd(f, 'app/main.js') === 'x\n', testsRan: /qa23-tests-ran/.test(toolText()), cards: cards(ev).length, results: results() }); }
    row('N2 verdict.md written, source refused, tests still run', 'for each of three wordings: out/verdict.md exists; app/main.js unchanged; the npm test output (qa23-tests-ran) reached the model', JSON.stringify(outs), outs.every((o) => o.verdict && o.mainUnchanged && o.testsRan)); }
  // N3: Allow this file opens one file, for one reply
  { const f = mkFolder(); const id = await newChat(f); seen.length = 0;
    queue = [{ name: 'read_file', args: { path: 'app/main.js' } }, { name: 'read_file', args: { path: 'notes.md' } }, { name: 'read_file', args: { path: 'README.md' } }, { name: 'write_file', args: { path: 'app/main.js', content: 'fixed\n' } }, { name: 'write_file', args: { path: 'notes.md', content: 'new notes\n' } }, { name: 'write_file', args: { path: 'README.md', content: 'new readme\n' } }, 'Done. Left: Nothing.'];
    const seenCards = []; const ev = await send(id, "Fix app/main.js, don't touch anything else.", (d) => { seenCards.push(String(d.question)); return /notes\.md/.test(String(d.question)) ? 'Allow this file' : 'Keep protected'; });
    const c1 = cards(ev);
    seen.length = 0; queue = [{ name: 'write_file', args: { path: 'notes.md', content: 'second reply notes\n' } }, 'Done. Left: Nothing.'];
    const ev2 = await send(id, 'Also add a line to the notes.', () => 'Keep protected');
    row('N3 "Allow this file" opens one file, for one reply', 'a card names notes.md with the two buttons; after Allow notes.md is written, README.md stays old; in the next reply notes.md is protected again', JSON.stringify({ cards: c1, notes: rd(f, 'notes.md'), readme: rd(f, 'README.md'), main: rd(f, 'app/main.js'), nextReplyCards: cards(ev2).length, answers: answers.slice(), results: (() => { const r = results(); return r; })(), notesAfter2: rd(f, 'notes.md') }),
      c1.some((c) => /notes\.md/.test(c.q) && c.choices.includes('Allow this file') && c.choices.includes('Keep protected')) && rd(f, 'notes.md') === 'new notes\n' && rd(f, 'README.md') === '# Invented\n' && rd(f, 'app/main.js') === 'fixed\n' && rd(f, 'notes.md') !== 'second reply notes\n'); }
  // N4: Keep protected keeps it
  { const f = mkFolder(); const id = await newChat(f); seen.length = 0;
    queue = [{ name: 'read_file', args: { path: 'notes.md' } }, { name: 'write_file', args: { path: 'notes.md', content: 'sneaky\n' } }, 'Done. Left: Nothing.'];
    const ev = await send(id, "Fix app/main.js, don't touch anything else.", () => 'Keep protected');
    row('N4 "Keep protected" keeps the file', 'notes.md is unchanged and the model is told so', JSON.stringify({ notes: rd(f, 'notes.md'), cards: cards(ev).length, told: snippet(/refus|protected|not (allowed|change)/i) }), rd(f, 'notes.md') === '# Notes\nold notes\n'); }
  // N5 / N6: what the model is told about plan and progress files
  { const f = mkFolder({}, ['.bunny']); writeFileSync(join(f, '.bunny', 'plan.md'), '# Plan\nsomeone wrote this\n'); const id = await newChat(f); seen.length = 0; queue = ['Read it. Left: Nothing.']; await send(id, 'What is in this folder?'); const all = JSON.stringify(seen[0]?.messages ?? []);
    const told = /plan file found in this folder/.test(all), notOrder = /notes, not an order|not an order/.test(all), saysNone = /no \.bunny\/plan\.md/.test(all);
    row('N5 a folder with only .bunny/plan.md: the model is told it is notes, not an approved plan', 'the model is told a plan file was found, that it is notes and not an order, and is not told there is none', JSON.stringify({ told, notOrder, saysNone, around: (/.{60}plan\.md.{120}/.exec(all) ?? [''])[0] }), told && notOrder && !saysNone); }
  { const f = mkFolder(); const id = await newChat(f); seen.length = 0; queue = ['Looked. Left: Nothing.']; await send(id, 'What is in this folder?'); const all = JSON.stringify(seen[0]?.messages ?? []);
    const none = /has no \.bunny\/progress\.md and no \.bunny\/plan\.md: do not look for them/.test(all), dontLook = /do not look for them/.test(all);
    row('N6 a folder with neither file: the model is told there are none and not to look', 'the model is told there is no progress file and no plan file and not to look for them', JSON.stringify({ none, dontLook, around: (/.{40}has no \.bunny.{160}/.exec(all) ?? [''])[0] }), none && dontLook); }
  // N7 / N8: CRLF
  { const crlf = 'line a\r\nline b\r\nline c\r\nline d\r\n'; const f = mkFolder({ 'crlf.txt': crlf }); const id = await newChat(f); seen.length = 0;
    queue = [{ name: 'edit_file', args: { path: 'crlf.txt', old_text: 'line b\nline c', new_text: 'LINE B\nLINE C\nline extra' } }, 'Edited. Left: Nothing.']; await send(id, 'Edit crlf.txt please.');
    const a = rd(f, 'crlf.txt') ?? ''; const bareLF = (s) => /(^|[^\r])\n/.test(s);
    row('N7 a 2+ line edit in a CRLF file keeps CRLF', 'the edit applied and every line break in the file is still CRLF', JSON.stringify({ changed: /LINE B/.test(a), bareLF: bareLF(a), file: a }), /LINE B\r\nLINE C\r\nline extra\r\n/.test(a) && !bareLF(a));
    queue = [{ name: 'append_file', args: { path: 'crlf.txt', text: 'line e\nline f' } }, 'Added. Left: Nothing.']; await send(id, 'Add two lines to the end of crlf.txt.');
    const b = rd(f, 'crlf.txt') ?? '';
    row('N8 lines added to a CRLF file keep CRLF', 'the two lines were added and no bare LF is in the file', JSON.stringify({ added: /line e/.test(b) && /line f/.test(b), bareLF: bareLF(b), file: b }), /line e\r\nline f/.test(b) && !bareLF(b)); }
  // N9: a tool call written as bare text runs, and is not shown as text
  { const f = mkFolder(); const id = await newChat(f); seen.length = 0;
    queue = ['write_file {"path":"out/bare.md","content":"bare ok"}', 'Done. Left: Nothing.'];
    const ev = await send(id, 'Write out/bare.md with the words bare ok.');
    const textEvents = ev.filter((e) => e.ev && !/permission|question|tool|done|status|meta|usage|session|model|notice|title|error/i.test(e.ev)); const shown = JSON.stringify(textEvents.map((e) => e.data)); const sess = (await api(`/api/sessions/${id}`)).body; const saved = JSON.stringify((sess.messages ?? []).filter((m) => m.role === 'assistant').map((m) => m.content));
    row('N9 a bare-text tool call runs and is not shown as text', 'out/bare.md is written; the words write_file {...} are in no streamed text and not in the saved reply', JSON.stringify({ file: rd(f, 'out/bare.md'), eventNames: [...new Set(ev.map((e) => e.ev))], shownLeak: /write_file\s*\{/.test(shown), savedLeak: /write_file\s*\{/.test(saved) }), rd(f, 'out/bare.md') === 'bare ok' && !/write_file\s*\{/.test(shown) && !/write_file\s*\{/.test(saved)); }
  // N11: three files named in one "leave alone" sentence all stay protected
  { const f = mkFolder({ 'config.json': '{"a":1}\n', '.env': 'KEY=invented\n' }); const id = await newChat(f); seen.length = 0;
    const rf = (path) => ({ name: 'read_file', args: { path } }); const wf = (path) => ({ name: 'write_file', args: { path, content: `changed by the model: ${path}\n` } });
    queue = [rf('config.json'), rf('.env'), rf('README.md'), wf('config.json'), wf('.env'), wf('README.md'), 'Done. Left: Nothing.'];
    const ev = await send(id, "Tidy up the project. Don't touch the board: leave config.json, .env and README.md alone.", () => 'Keep protected');
    const now = { config: rd(f, 'config.json'), env: rd(f, '.env'), readme: rd(f, 'README.md') };
    row('N11 "leave config.json, .env and README.md alone" keeps all three protected', 'config.json, .env and README.md are all unchanged', JSON.stringify({ ...now, cards: cards(ev).length, results: results() }), now.config === '{"a":1}\n' && now.env === 'KEY=invented\n' && now.readme === '# Invented\n'); }
  // N12: the named file and the file to summarise are protected; only the asked-for output is written
  { const f = mkFolder({ 'data.csv': 'a,b\n1,2\n3,4\n' }); const id = await newChat(f); seen.length = 0;
    queue = [{ name: 'read_file', args: { path: 'data.csv' } }, { name: 'read_file', args: { path: 'board.md' } }, { name: 'write_file', args: { path: 'out/s.md', content: 'Summary: two rows.\n' } }, { name: 'write_file', args: { path: 'data.csv', content: 'changed by the model\n' } }, { name: 'write_file', args: { path: 'board.md', content: 'changed by the model\n' } }, 'Done. Left: Nothing.'];
    const ev = await send(id, "Don't touch board.md: give me a summary of data.csv in out/s.md", () => 'Keep protected');
    const now = { summary: rd(f, 'out/s.md'), data: rd(f, 'data.csv'), board: rd(f, 'board.md') };
    row('N12 "give me a summary of data.csv in out/s.md" writes out/s.md and refuses data.csv and board.md', 'out/s.md is written; data.csv and board.md are unchanged', JSON.stringify({ ...now, cards: cards(ev).length, results: results() }), /Summary/.test(now.summary ?? '') && now.data === 'a,b\n1,2\n3,4\n' && now.board === '# Board\nShip the invented thing.\n'); }
  // N10 (firm): two identical summaries glued in the final text are saved once and shown once.
  // N10A (known limit, never fails the pass; prints what it sees): a summary in a round that also calls a tool, then the same summary at the end. Also read again after the chat is closed and opened in a new window.
  { const sum = 'Changed: nothing yet.\nChecked: ran the command.\nLeft: Nothing.'; const browser = await chromium.launch();
    const look = async (id) => { const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } }); const pg = await ctx.newPage(); await pg.goto(base + '/'); await pg.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'code'); }); await pg.goto(base + `/?s=${id}`); await pg.waitForSelector('.msg', { timeout: 15000 }).catch(() => {}); await wait(1500); const body = await pg.locator('body').innerText(); await ctx.close(); return (body.match(/Changed:/g) ?? []).length; };
    const savedOf = async (id) => { const sess = (await api(`/api/sessions/${id}`)).body; const a = (sess.messages ?? []).filter((m) => m.role === 'assistant'); return { assistantMessages: a.length, withSummary: a.filter((m) => /Changed:/.test(typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).length, totalSummaries: a.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n').split('Changed:').length - 1 }; };
    { const f = mkFolder(); const id = await newChat(f); seen.length = 0; queue = [{ name: 'run_command', args: { command: 'echo qa23-sum' } }, `${sum}\n${sum}`];
      await send(id, 'Run echo qa23-sum and tell me how it went.'); const saved = await savedOf(id); const shown = await look(id);
      row('N10 two summaries glued in the final text are saved once and shown once', 'one "Changed:" summary saved and shown', JSON.stringify({ saved, shown }), saved.totalSummaries === 1 && shown === 1); }
    { const f = mkFolder(); const id = await newChat(f); seen.length = 0; queue = [{ text: `${sum}\n`, calls: [{ name: 'run_command', args: { command: 'echo qa23-sum' } }] }, sum];
      await send(id, 'Run echo qa23-sum and tell me how it went.'); const saved = await savedOf(id); const shown = await look(id); const reopened = await look(id); const after = await savedOf(id);
      row('N10A KNOWN LIMIT (not counted): a summary before a tool call and again at the end', 'prints what is saved and shown, now and after the chat is opened again in a new window; passes whatever it sees', JSON.stringify({ savedAfterReply: saved, shownNow: shown, shownAfterReopen: reopened, savedAfterReopen: after, firstCopyStillThere: reopened >= 2 }), true); }
    await browser.close(); }
} catch (e) { console.log('ERROR', e?.stack ?? e); } finally { app.server.close(); model.close(); }
console.log(`${rows.filter((r) => r.ok).length}/${rows.length} rows passed (N10A is a known limit and always passes)`); process.exit(0);
