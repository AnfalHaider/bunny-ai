/**
 * v0.1.20, from live tests 01 to 04 (invented folders): the folder is looked at first (10), a typed "do not change ..." is a write limit the server enforces (11), the label error says why (12),
 * read_file for the folder (13), a note kept in a folder chat is scoped (14), Manage opens Memory (15), questions one at a time (16).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderListing, FOLDER_FIRST_RULE, QUESTIONS_RULE } from '../src/server/folderLook.js';
import { parseWriteRule, writeRefusal, ruleChip } from '../src/server/writeLimit.js';
import { readResult, PC_TOOLS } from '../src/server/pcTools.js';
import { notesFile } from '../src/server/harness/memoryScope.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };

async function chat(t, { files = {}, folders = [], scripts, answers = {} }) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-first-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const f of folders) await mkdir(join(dir, f), { recursive: true });
  for (const [name, text] of Object.entries(files)) { await mkdir(join(dir, name, '..'), { recursive: true }); await writeFile(join(dir, name), text); }
  const seen = []; const queue = [...scripts];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? 'Finished. All the steps are done.';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base, dataDir } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'first' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', 'auto'); await patch('folder', dir);
  const events = [];
  const send = async (content) => {
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
    let buf = ''; const dec = new TextDecoder();
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const name = /^event: (.*)$/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1];
        let parsed = null; try { parsed = JSON.parse(data); } catch { /* not json */ }
        events.push({ name, data: parsed });
        if (name === 'question') await fetch(`${base}/api/sessions/${session.id}/question/${parsed.id}`, { method: 'POST', headers: j, body: JSON.stringify({ choices: [answers.choice ?? 'Only this folder'] }) });
      }
    }
  };
  return { send, seen, dir, base, events, dataDir };
}
const systemOf = (body) => body.messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');

test('10: the folder listing and the folder-first rule are in the instructions of a folder chat', async (t) => {
  const c = await chat(t, { files: { 'board.md': '# Lantern board\n- [ ] one', 'log.md': '# log' }, folders: ['out'], scripts: ['Done.'] });
  await c.send('Read the task board for the Lantern project and write a brief');
  const sys = systemOf(c.seen[0]);
  assert.match(sys, /Folder map \(names to two levels[^]*- board\.md/); // piece A: the starting context (was: the top level with sizes)
  assert.match(sys, /log\.md/);
  assert.match(sys, /Look in the chosen folder FIRST/);
  assert.match(sys, /Never take a project name to mean a public repository/);
  assert.match(sys, /edit that file \(append the line\); do not create a new file beside it/);
});

test('10: folderListing: folders first, sizes, skips node_modules and .git, caps the list, says when empty', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-list-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  assert.equal(await folderListing(dir), 'The folder is empty.');
  await mkdir(join(dir, 'node_modules')); await mkdir(join(dir, '.git')); await mkdir(join(dir, 'app')); await writeFile(join(dir, 'b.md'), 'x'.repeat(2048));
  for (let i = 0; i < 60; i += 1) await writeFile(join(dir, `f${String(i).padStart(2, '0')}.txt`), '');
  const l = await folderListing(dir);
  assert.match(l, /^app\/, b\.md \(2 KB\), f00\.txt/);
  assert.doesNotMatch(l, /node_modules|\.git\b/);
  assert.match(l, /and \d+ more$/);
});

test('13: the PC reader says to use read_file for a file in the folder; the rules say the same', async () => {
  const turn = { refs: new Map(), reads: 0, searches: 0 };
  const r = await readResult(turn, '7', { readAllowed: async () => ({ ok: false, reason: 'x' }) });
  assert.equal(r.ok, false);
  assert.match(r.message, /use read_file with its path/);
  assert.match(FOLDER_FIRST_RULE, /use read_file with its path, not read_pc_file/);
  assert.deepEqual(PC_TOOLS, ['search_pc', 'read_pc_file']);
});

test('16: the questions rule: read the named file first, never ask a point twice, write the spec after about five answers with open questions', () => {
  assert.match(QUESTIONS_RULE, /read it before you ask anything/);
  assert.match(QUESTIONS_RULE, /never ask a point again/);
  assert.match(QUESTIONS_RULE, /After about five answers/);
  assert.match(QUESTIONS_RULE, /Open questions/);
});

test('11: parseWriteRule: broad, named files, lifted, not a rule', () => {
  const qa = parseWriteRule(['You are the QA for this small app. Run its tests. Do not change any source code. Save your report in out/qa-report.md.']);
  assert.equal(qa.broad, true); assert.deepEqual(qa.outputs.files, ['out/qa-report.md']);
  assert.equal(parseWriteRule(["don't modify the code, write the notes in out"]).broad, true);
  assert.equal(parseWriteRule(['Do not write code. Save the spec in out/spec.md']).broad, true);
  assert.equal(parseWriteRule(['this folder is read-only for you, put the report in out']).broad, true);
  const named = parseWriteRule(['please do not touch package.json or src/price.js']);
  assert.equal(named.broad, false); assert.deepEqual(named.protect, ['package.json', 'src/price.js']);
  assert.equal(parseWriteRule(['Do not change any source code. Save in out', 'ok, you can edit the code now']), null, 'a later message lifts it');
  const colours = parseWriteRule(['Fix the bug in price.js', 'do not edit the colours']); // L6: a limit no write can be checked against is kept and said (the chip), not dropped in silence
  assert.equal(colours.broad, false); assert.deepEqual(colours.protect, []); assert.equal(colours.unapplied.length, 1);
  assert.equal(writeRefusal(colours, 'src/price.js', 'src/price.js'), null, 'it refuses nothing');
  assert.equal(parseWriteRule(['Fix the failing tests and save the notes in out']), null);
  assert.equal(parseWriteRule([]), null);
});

test('11: writeRefusal: only the named outputs; the message quotes the rule; .bunny is Bunny\'s own', () => {
  const rule = parseWriteRule(['Do not change any source code. Save your report in out/qa-report.md.']);
  assert.match(writeRefusal(rule, 'app/src/price.js'), /the person said "Do not change any source code".*Files may only be written in: out\/qa-report\.md/s);
  assert.equal(writeRefusal(rule, 'out/qa-report.md'), null);
  assert.equal(writeRefusal(rule, '.bunny/plan.md'), null);
  const folder = parseWriteRule(['Do not edit any files outside out. Save everything in the folder out']);
  assert.equal(writeRefusal(folder, 'out/a/b.csv'), null);
  assert.ok(writeRefusal(folder, 'src/a.js'));
  const named = parseWriteRule(['do not touch package.json']);
  assert.ok(writeRefusal(named, 'package.json')); assert.equal(writeRefusal(named, 'src/a.js'), null);
  assert.match(ruleChip(rule), /Limit from your message/);
  assert.equal(writeRefusal(null, 'x'), null);
});

test('11: in a chat, "Do not change any source code" refuses an edit of the source and allows the report; the person sees the rule once', async (t) => {
  const c = await chat(t, { files: { 'app/src/price.js': 'export const price = () => 1;\n' }, folders: ['out'], scripts: [
    { name: 'read_file', args: { path: 'app/src/price.js' } },
    { name: 'edit_file', args: { path: 'app/src/price.js', old_text: '1', new_text: '2' } },
    { name: 'write_file', args: { path: 'out/qa-report.md', content: '# QA' } },
    'Report saved. Left: the failing test needs a fix in price.js.' ] });
  await c.send('You are the QA. Run its tests. Do not change any source code. Save your report in out/qa-report.md.');
  assert.equal(readFileSync(join(c.dir, 'app/src/price.js'), 'utf8'), 'export const price = () => 1;\n', 'the source is untouched');
  assert.equal(await readFile(join(c.dir, 'out/qa-report.md'), 'utf8'), '# QA');
  assert.match(JSON.stringify(c.seen.at(-1).messages), /the person said \\"Do not change any source code\\"/, 'the model was told the rule');
  const chips = c.events.filter((e) => e.name === 'notice' && /Limit from your message/.test(e.data?.text ?? ''));
  assert.equal(chips.length, 1);
});

test('14: a note saved in a folder chat is kept for the folder only (the person chose), not in the global memory', async (t) => {
  const c = await chat(t, { scripts: [{ name: 'remember', args: { text: 'The owner prefers short answers and no emoji.', scope: 'global' } }, 'Saved.', 'Here is what I know.'], answers: { choice: 'Only this folder' } });
  await c.send('set up this repo and remember that I prefer short answers');
  assert.match(await readFile(notesFile({ root: c.dir, dataDir: c.dataDir }), 'utf8'), /short answers and no emoji/);
  const tool = JSON.stringify(c.seen.at(-1).messages);
  assert.match(tool, /Saved to this folder's notes.*chats in this folder only, not to every chat/);
  assert.equal(existsSync(join(c.dir, '.bunny', 'notes.md')), false, 'nothing is written into the folder itself');
  const mem = await (await fetch(`${c.base}/api/memory`)).json();
  assert.equal((Array.isArray(mem) ? mem : mem.items ?? []).some((m) => /short answers/.test(m.text)), false, 'nothing went to the global memory');
  // the note comes back in the folder's chats
  await c.send('what do you know about me here?');
  assert.match(systemOf(c.seen.at(-1)), /Notes kept for this folder only[\s\S]*short answers and no emoji/);
});

test('14: "Every chat" still saves globally, and "Don\'t save" saves nothing', async (t) => {
  const g = await chat(t, { scripts: [{ name: 'remember', args: { text: 'I like tea.', scope: 'global' } }, 'ok'], answers: { choice: 'Every chat' } });
  await g.send('remember that I like tea');
  assert.match(JSON.stringify(g.seen.at(-1).messages), /Every new chat will know it/);
  const n = await chat(t, { scripts: [{ name: 'remember', args: { text: 'I like coffee.', scope: 'global' } }, 'ok'], answers: { choice: "Don't save" } });
  await n.send('remember that I like coffee');
  assert.match(JSON.stringify(n.seen.at(-1).messages), /chose not to save it/);
  assert.equal(existsSync(join(n.dir, '.bunny', 'notes.md')), false);
});

test('15: Manage under Memory and instructions opens a page titled Memory; 12: no double question mark on a card title', () => {
  const settings = readFileSync(new URL('../src/ui/settings.html', import.meta.url), 'utf8');
  assert.match(settings, /section: 'automation', view: 'memory'/);
  const auto = readFileSync(new URL('../src/ui/automation.html', import.meta.url), 'utf8');
  assert.match(auto, /location\.hash === '#memory'[\s\S]*h1'\)\.textContent = 'Memory'/);
  const chatjs = readFileSync(new URL('../src/ui/chat.js', import.meta.url), 'utf8');
  assert.match(chatjs, /extra\.view === 'memory'[\s\S]*'Memory'/);
  assert.match(chatjs, /`Allow: \$\{String\(info\.title\)\.replace\(\/\[\?\\s\]\+\$\/, ''\)\}\?`/);
});

test('12: an "Access is denied" from icacls is explained as an ownership problem, not as a bug', async () => {
  const src = readFileSync(new URL('../src/server/confine.js', import.meta.url), 'utf8');
  assert.match(src, /only the owner of a folder can change its security label/);
  assert.match(src, /access is denied/i);
});
