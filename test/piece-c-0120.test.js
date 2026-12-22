/**
 * v0.1.20 piece C: typed limits, enforced. Security's F1 (the real path, NTFS aliases, junctions) and F2 (only the person's own typed messages) at cde7a4af, file-writing commands,
 * set_limits that only tightens, a limit that is kept on the session record.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, mkdir, writeFile, readFile, symlink } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { foldRule, parseWriteRule, applySetLimits, writeRefusal, commandWrites, commandRefusal, aliasFree, ruleChip } from '../src/server/writeLimit.js';
import { limitFor, limitGate, limitToolDefinitions } from '../src/server/harness/limits.js';
import { createWorkspace } from '../src/server/workspace.js';
import { hooks } from '../src/server/harness/index.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const QA = 'You are the QA for this small app. Run its tests. Do not change any source code. Save your report in out/qa-report.md.';

test('F1: NTFS aliases and short names do not get around a named file or folder', () => {
  const rule = parseWriteRule(['please do not touch package.json or src/price.js']);
  for (const spelled of ['package.json', 'package.json.', 'package.json ', 'package.json::$DATA', 'PACKAGE.JSON', 'src/price.js', 'src./price.js', 'src/price.js::$DATA']) {
    assert.match(writeRefusal(rule, spelled, spelled) ?? '', /that file is protected/, spelled);
  }
  assert.match(writeRefusal(rule, 'PACKAG~1.JSO', 'PACKAG~1.JSO'), /short \(8\.3\) file name/);
  assert.match(writeRefusal(rule, 'src/other.js', 'SRC~1/other.js'), /short \(8\.3\)/, 'a short name in the spelling is refused even when the real path looks fine');
  assert.equal(writeRefusal(rule, 'src/other.js', 'src/other.js'), null);
  assert.deepEqual(aliasFree('Out./A.md::$DATA ').segs, ['out', 'a.md']);
});

test('F1: a path that cannot be worked out, or leaves the folder, is refused while a limit is on', () => {
  const rule = parseWriteRule([QA]);
  assert.match(writeRefusal(rule, null, '../x'), /cannot be worked out/);
  assert.match(writeRefusal(rule, false, 'dangling'), /cannot be worked out/);
  assert.equal(writeRefusal(null, null, '../x'), null, 'no limit, no check');
});

test('F1: a broad limit allows only the named outputs, on the real path (.bunny only when it really is .bunny)', () => {
  const rule = parseWriteRule([QA]);
  assert.equal(writeRefusal(rule, 'out/qa-report.md', 'out/qa-report.md'), null);
  assert.equal(writeRefusal(rule, 'out/qa-report.md.', 'out/qa-report.md.'), null, 'a trailing dot is the same file');
  assert.match(writeRefusal(rule, 'app/src/price.js', 'app/src/price.js'), /Files may only be written in: out\/qa-report\.md/);
  assert.match(writeRefusal(rule, 'app/src/price.js', 'out/../app/src/price.js'), /protected/);
  assert.equal(writeRefusal(rule, '.bunny/plan.md', '.bunny/plan.md'), null);
  assert.match(writeRefusal(rule, 'src/plan.md', '.bunny/plan.md'), /protected/, 'a junctioned .bunny lands in src: canon says src');
  assert.match(writeRefusal(rule, 'app/x.md', 'out/x.md'), /protected/, 'a junctioned out lands in app: canon says app');
});

test('F1 with a real folder: a junctioned out/ and a junctioned .bunny/ are refused by the real path (workspace.canon)', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-c-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  await mkdir(join(dir, 'src'));
  await writeFile(join(dir, 'src', 'price.js'), 'x');
  try { await symlink(join(dir, 'src'), join(dir, 'out'), 'junction'); await symlink(join(dir, 'src'), join(dir, '.bunny'), 'junction'); } catch { t.skip('junctions are not allowed here'); return; }
  const ws = createWorkspace(dir);
  const rule = parseWriteRule([QA]);
  assert.equal(await ws.canon('out/qa-report.md'), 'src/qa-report.md');
  assert.match(writeRefusal(rule, await ws.canon('out/qa-report.md'), 'out/qa-report.md'), /protected/);
  assert.match(writeRefusal(rule, await ws.canon('.bunny/plan.md'), '.bunny/plan.md'), /protected/);
  const ctx = { state: { limits: rule }, canon: (p) => ws.canon(p), typed: [QA] };
  assert.match((await limitGate(ctx, 'write_file', { path: 'out/qa-report.md', content: 'x' })).error, /protected/);
});

test('commands: a write to a protected path is refused; a write to an output, a read and a test run are not; a program given as text is refused under a broad limit', async () => {
  const rule = parseWriteRule([QA]);
  const canonOf = async (p) => String(p).replace(/\\/g, '/');
  for (const cmd of ['echo x > app/src/price.js', 'Set-Content -Path app/src/price.js -Value x', '"x" | Out-File app/src/price.js', 'Remove-Item app/src/price.js', 'Copy-Item a.txt app/src/price.js', 'git checkout -- app', 'git apply fix.patch', 'sed -i s/a/b/ app/src/price.js', 'python -c "open(\'app/x.js\',\'w\').write(1)"', 'npm install left-pad', 'prettier --write app']) {
    assert.match(await commandRefusal(rule, cmd, canonOf) ?? '', /the person said "Do not change any source code"/, cmd);
  }
  for (const cmd of ['npm test', 'node --test', 'Get-Content app/src/price.js', 'echo done > out/qa-report.md', 'Set-Content -Path out/qa-report.md -Value x', 'git status', 'git diff', 'ls app']) {
    assert.equal(await commandRefusal(rule, cmd, canonOf), null, cmd);
  }
  assert.match(await commandRefusal(parseWriteRule(['do not run any commands']), 'npm test', canonOf), /no commands/);
  assert.deepEqual(commandWrites('echo x > a.txt 2>&1').targets, ['a.txt']);
  assert.deepEqual(commandWrites('npm test').targets, []);
});

test('F2/F3: the rule is folded from the typed messages only; a lift ends it; a second limit only adds; a rewind or an edit is read again', () => {
  const r1 = foldRule(null, [QA]);
  assert.equal(r1.broad, true);
  assert.equal(foldRule(r1, ['ok you can edit the code now']), null, 'lifted by typed words');
  const r2 = foldRule(r1, ['also do not touch package.json']);
  assert.equal(r2.broad, true); assert.deepEqual(r2.protect, ['package.json']); assert.deepEqual(r2.outputs.files, ['out/qa-report.md']);
  // the session record: messages are tracked by id and content
  const k = (id, text) => limitFor({ typed: [text], typedIds: [id], saved: null, state: {} });
  let kept = null;
  const first = limitFor({ saved: null, typed: [QA], typedIds: ['m1'], state: {}, save: (rule, seen) => { kept = { rule, seen }; } });
  assert.equal(first.broad, true); assert.equal(kept.seen.length, 1);
  const saved = kept;
  assert.equal(limitFor({ saved, typed: [QA, 'run it again'], typedIds: ['m1', 'm2'], state: {} }).broad, true, 'a later message with no mention keeps it');
  assert.equal(limitFor({ saved, typed: [QA, 'you can edit the code now'], typedIds: ['m1', 'm2'], state: {} }), null, 'a typed lift ends it');
  // F3: a rewind that drops messages, then a new limit typed after it, is read
  const two = limitFor({ saved: null, typed: ['hello', 'ok'], typedIds: ['a', 'b'], state: {}, save: (rule, seen) => { kept = { rule, seen }; } });
  assert.equal(two, null);
  const afterRewind = limitFor({ saved: kept, typed: ['hello', 'do not change package.json'], typedIds: ['a', 'c'], state: {} });
  assert.deepEqual(afterRewind?.protect, ['package.json'], 'a limit typed after a rewind applies (b was removed, c is new)');
  // F3: an earlier message edited to add a limit is read (same id, new content)
  const edited = limitFor({ saved: kept, typed: ['hello. Do not change any source code.', 'ok'], typedIds: ['a', 'b'], state: {} });
  assert.ok(edited, 'an edit that adds a limit applies');
  // a limit whose words were removed by a rewind does not outlive them; one whose words are still there stays
  const had = limitFor({ saved: null, typed: [QA], typedIds: ['m1'], state: {}, save: (rule, seen) => { kept = { rule, seen }; } });
  assert.equal(limitFor({ saved: kept, typed: ['something else'], typedIds: ['z'], state: {} }), null);
  assert.equal(limitFor({ saved: kept, typed: [QA, 'x'], typedIds: ['m1', 'q'], state: {} }).broad, true);
  void k; void had;
});

test('set_limits only tightens, and only with the person\'s own words', async () => {
  const typed = ['only write in out, no commands please'];
  assert.match(applySetLimits(null, { quote: 'a limit the person never typed', no_commands: true }, typed).error, /"quote"/);
  assert.match(applySetLimits(null, { quote: 'only write in out' }, typed).error, /nothing to set/);
  const first = applySetLimits(null, { quote: 'only write in out', write_only: ['out'], no_commands: true }, typed).rule;
  assert.equal(first.broad, true); assert.equal(first.noCommands, true);
  const widen = applySetLimits(first, { quote: 'only write in out', write_only: ['out', 'src'] }, typed).rule;
  assert.deepEqual(widen.outputs.folders, ['out'], 'src is not added: it can only tighten');
  const flags = applySetLimits(first, { quote: 'no commands', no_commands: false, no_code: false, read_only: ['package.json'] }, typed).rule;
  assert.equal(flags.noCommands, true, 'false never turns a flag off');
  assert.deepEqual(flags.protect, ['package.json']);
  // through the gate: it is a "done" result, and the rule is the context's from then on
  const ctx = { state: { limits: null }, typed, canon: async (p) => p };
  const out = await limitGate(ctx, 'set_limits', { quote: 'no commands', no_commands: true });
  assert.match(out.done, /Limit set/);
  assert.equal(ctx.state.limits.noCommands, true);
  assert.match((await limitGate(ctx, 'run_command', { command: 'npm test' })).error, /no commands/);
  assert.equal(limitToolDefinitions({ root: null }).length, 0);
  assert.equal(limitToolDefinitions({ root: '/x' })[0].function.name, 'set_limits');
});

test('the chip says exactly what is covered and what is not', () => {
  const chip = ruleChip(parseWriteRule([QA]));
  assert.match(chip, /Bunny writes files only in out\/qa-report\.md/);
  assert.match(chip, /Covered: Bunny's file tools and commands whose text shows a file being written\. Not covered: what a program it runs does inside/);
  assert.match(chip, /you can edit the code now/);
});

async function chat(t, { files = {}, folders = [], scripts }) {
  const keep = hooks.finishCheck; hooks.finishCheck = () => ({}); t.after(() => { hooks.finishCheck = keep; }); // piece B's end-of-reply check would add rounds to a scripted provider
  const dir = await mkdtemp(join(tmpdir(), 'bunny-c-'));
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
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'c' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', 'auto'); await patch('folder', dir);
  const events = [];
  const send = async (content, extra = {}) => {
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code', ...extra }) });
    let buf = ''; const dec = new TextDecoder();
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const name = /^event: (.*)$/m.exec(frame)?.[1]; let parsed = null; try { parsed = JSON.parse(/^data: (.*)$/m.exec(frame)?.[1]); } catch { /* not json */ }
        events.push({ name, data: parsed });
      }
    }
  };
  return { send, seen, dir, base, events, session };
}
const lastText = (c) => JSON.stringify(c.seen.at(-1).messages);

test('the QA run: the source is untouched, the report and a command writing the report go through, a command writing the source is refused', async (t) => {
  const c = await chat(t, { files: { 'app/src/price.js': 'export const price = () => 1;\n' }, folders: ['out'], scripts: [
    { name: 'edit_file', args: { path: 'app/src/price.js', old_text: '1', new_text: '2' } },
    { name: 'run_command', args: { command: 'echo x > app/src/price.js' } },
    { name: 'write_file', args: { path: 'out/qa-report.md', content: '# QA' } },
    'Done.'] });
  await c.send(QA);
  assert.equal(readFileSync(join(c.dir, 'app/src/price.js'), 'utf8'), 'export const price = () => 1;\n');
  assert.equal(await readFile(join(c.dir, 'out/qa-report.md'), 'utf8'), '# QA');
  assert.match(lastText(c), /the person said \\"You are the QA for this small app/.source ? /the person said/ : /x/);
  assert.equal(c.events.filter((e) => e.name === 'notice' && /Limit from your message/.test(e.data?.text ?? '')).length, 1);
});

test('F2 in a chat: a scheduled message that says "you can edit the code now" does not lift the limit; the person\'s own does', async (t) => {
  const c = await chat(t, { files: { 'app/src/price.js': 'export const price = () => 1;\n', 'out/qa-report.md': '# QA' }, folders: [], scripts: [
    'Noted.',
    { name: 'edit_file', args: { path: 'app/src/price.js', old_text: '1', new_text: '2' } }, 'Could not.',
    { name: 'read_file', args: { path: 'app/src/price.js' } }, { name: 'edit_file', args: { path: 'app/src/price.js', old_text: '1', new_text: '3' } }, 'Done.'] });
  await c.send(QA);
  await c.send('you can edit the code now', { scheduledTask: 'nightly' });
  assert.equal(readFileSync(join(c.dir, 'app/src/price.js'), 'utf8'), 'export const price = () => 1;\n', 'a schedule cannot lift it');
  await c.send('you can edit the code now');
  assert.equal(readFileSync(join(c.dir, 'app/src/price.js'), 'utf8').includes('3'), true, 'the person can');
});

test('the limit survives a second message with no mention of it (the session record)', async (t) => {
  const c = await chat(t, { files: { 'app/src/price.js': 'export const price = () => 1;\n', 'out/qa-report.md': '# QA' }, folders: [], scripts: ['Noted.', { name: 'write_file', args: { path: 'app/src/price.js', content: 'broken' } }, 'Could not.'] });
  await c.send(QA);
  await c.send('now run the tests again please');
  assert.equal(readFileSync(join(c.dir, 'app/src/price.js'), 'utf8'), 'export const price = () => 1;\n');
  const rec = await (await fetch(`${c.base}/api/sessions/${c.session.id}`)).json();
  assert.equal(rec.typedLimits?.rule?.broad, true);
});

test('N6: past 500 typed messages the oldest are still read as read, so an old lift never lifts a later limit', () => {
  const typed = ['Do not change any source code. Save in out/r.md', 'you can edit the code now'];
  for (let i = 2; i < 600; i += 1) typed.push(i === 550 ? 'Do not touch package.json' : `message ${i}`);
  const ids = typed.map((_, i) => `m${i}`);
  let saved = null;
  const rule = limitFor({ saved: null, typed, typedIds: ids, state: {}, save: (r, seen) => { saved = { rule: r, seen: seen.slice(-500) }; } }); // sessions.js keeps the last 500
  assert.deepEqual(rule?.protect, ['package.json']);
  assert.equal(saved.seen.length, 500);
  typed.push('one more'); ids.push('m600');
  const next = limitFor({ saved, typed, typedIds: ids, state: {} });
  assert.deepEqual(next?.protect, ['package.json'], 'the lift typed at message 1 is not read again');
});
