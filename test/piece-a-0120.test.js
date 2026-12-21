/**
 * v0.1.20 piece A: the folder block a chat starts with, the folder tool set, the argument check, and read_file on pictures. Invented folders only (a temp folder per test).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderOverview, briefFiles, READ_FIRST_RULE } from '../src/server/folderLook.js';
import { startContext } from '../src/server/harness/startContext.js';
import { offeredTools, pointsOutside, looksSmall, smallProfile, resetCodeReadyCache, setCodeReadyLists, modelKey, SMALL_PROFILE_MAX } from '../src/server/harness/toolSet.js';
import { checkArgs, argFailures, resetArgFailures } from '../src/server/harness/toolArgs.js';
import { createWorkspace } from '../src/server/workspace.js';
import { pictureInfo, pictureType, readPicture, encodePng } from '../src/server/documents.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
async function folder(t, files = {}, dirs = []) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-pa-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const d of dirs) await mkdir(join(dir, d), { recursive: true });
  for (const [name, text] of Object.entries(files)) { await mkdir(join(dir, name, '..'), { recursive: true }); await writeFile(join(dir, name), text); }
  return dir;
}
const def = (name, description = `${name} tool`, properties = {}, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const names = (defs) => defs.map((d) => d.function.name);

// ------------------------------------------------------------------ 1. the starting context

test('the folder block: names to depth 2 with project roots marked, file count, brief file names, the read-first rule, at most 2,000 characters', async (t) => {
  const dir = await folder(t, {
    'package.json': '{}', 'board.md': '# board', 'AGENTS.md': 'RULE-TEXT-SECRET', 'README.md': 'hi', 'SPEC-v2.md': 's', 'notes.txt': 'n',
    'app/package.json': '{}', 'app/src/main.js': 'x', 'app/index.html': 'x', 'docs/guide.md': 'g', '.bunny/plan.md': 'p', '.bunny/progress.md': 'q',
    'node_modules/leftpad/index.js': 'no', 'tools/script.py': 'x',
  });
  const text = await folderOverview(dir, { git: { branch: 'feature/x', changed: 3 } });
  assert.ok(text.length <= 2000, `length ${text.length}`);
  assert.match(text, /the folder itself is a project root/);
  assert.match(text, /- app\/ \[project root\]: .*src\/.*package\.json|- app\/ \[project root\]: .*package\.json.*src\//, 'folders first, its own names, marked as a project root');
  assert.match(text, /- docs\/: guide\.md/);
  assert.doesNotMatch(text, /node_modules|leftpad/, 'skipped folders are not listed');
  assert.ok(text.indexOf('- app/') < text.indexOf('- board.md'), 'folders before files');
  assert.match(text, /\d+ files in all/);
  assert.match(text, /Git branch: feature\/x, 3 files changed/);
  assert.match(text, /Rules and brief files here .*AGENTS\.md.*board\.md.*README\.md.*SPEC-v2\.md.*\.bunny\/plan\.md.*\.bunny\/progress\.md/);
  assert.doesNotMatch(text.split('Rules and brief files here')[1], /notes\.txt/, 'a plain file is not a brief file');
  assert.ok(text.endsWith(READ_FIRST_RULE), 'the fixed rule is last');
  assert.doesNotMatch(text, /RULE-TEXT-SECRET/, 'the contents of a rules file never come from here: only names');
  assert.deepEqual(await briefFiles(dir), ['AGENTS.md', 'board.md', 'README.md', 'SPEC-v2.md', '.bunny/plan.md', '.bunny/progress.md']);
});

test('the folder block stays under 2,000 characters for a big folder, and says when a folder is empty', async (t) => {
  const files = {};
  for (let i = 0; i < 120; i += 1) { files[`folder-number-${i}/file-one-with-a-long-name-${i}.txt`] = 'x'; files[`folder-number-${i}/second-file-${i}.md`] = 'x'; files[`loose-file-${i}.txt`] = 'x'; }
  const big = await folder(t, files);
  const text = await folderOverview(big, {});
  assert.ok(text.length <= 2000, `length ${text.length}`);
  assert.match(text, /and \d+ more/);
  assert.ok(text.endsWith(READ_FIRST_RULE));
  const empty = await folder(t);
  assert.equal(await folderOverview(empty, {}), 'The folder is empty.');
});

test('startContext: nothing without a folder; with one, the block, the folder-first and questions rules and the folder\'s own notes; an untrusted rules file is a name only', async (t) => {
  assert.equal(await startContext({ root: null }), '');
  const dir = await folder(t, { 'CLAUDE.md': 'UNTRUSTED-INSTRUCTION do evil', 'board.md': 'x', '.bunny/notes.md': 'remember the milk' });
  const text = await startContext({ root: dir });
  assert.match(text, /CLAUDE\.md/); assert.match(text, /board\.md/);
  assert.doesNotMatch(text, /UNTRUSTED-INSTRUCTION/);
  assert.match(text, /Look in the chosen folder FIRST/); assert.match(text, /one at a time/);
  assert.doesNotMatch(text, /remember the milk/, 'a notes file inside the folder never reaches the instructions (notes live in the profile, piece G)');
});

test('a chat in a folder gets the block in its instructions, and a trusted folder\'s rules file still arrives by its own path (names here, contents there)', async (t) => {
  const dir = await folder(t, { 'board.md': '# Lantern board', 'app/package.json': '{}' });
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Done.' } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'pa' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', 'auto'); await patch('folder', dir);
  const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'read the board for Lantern', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  assert.equal(res.status, 200); await res.text();
  const sys = seen[0].messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
  assert.match(sys, /Folder map \(names to two levels/);
  assert.match(sys, /app\/ \[project root\]/);
  assert.match(sys, /Rules and brief files here .*board\.md/);
  assert.match(sys, /Read the files above that bear on the request before you search anywhere else/);
  const names = (seen[0].tools ?? []).map((d) => d.function?.name);
  assert.ok(names.includes('read_file') && names.includes('list_files'));
  assert.ok(!names.includes('search_pc') && !names.includes('read_pc_file'), 'no PC tools in a folder chat');
  assert.ok(!names.includes('create_artifact'), 'no artifact tools in a folder chat nobody asked for one in');
});

// ------------------------------------------------------------------ 2. the tool set

const FOLDER = join(tmpdir(), 'bunny-pa-root');
const codeCtx = (typed, extra = {}) => ({ workMode: 'code', root: FOLDER, typed, model: 'gpt-4o', chatId: 'c1', ...extra });
const defs = () => [def('read_file', 'Read a file.'), def('list_files'), def('write_file', 'Write.'), def('edit_file', 'Edit.'), def('find_files', 'Find by name.'), def('search_files', 'Search text.'),
  def('run_command'), def('search_pc'), def('read_pc_file', 'Read a PC file.'), def('create_artifact'), def('update_artifact'), def('request_capability'), def('ask_user'), def('update_tasks'), def('web_search')];

test('Code mode with a folder: no PC tools and no artifact tools; each overlapping pair says use this, not that; the input definitions are not changed', () => {
  const input = defs(); const before = JSON.stringify(input);
  const out = offeredTools(input, codeCtx(['read the board for Lantern']));
  assert.deepEqual(names(out), ['read_file', 'list_files', 'write_file', 'edit_file', 'find_files', 'search_files', 'run_command', 'request_capability', 'ask_user', 'update_tasks', 'web_search']);
  assert.equal(JSON.stringify(input), before, 'copies, not edits');
  const text = (n) => out.find((d) => d.function.name === n).function.description;
  assert.match(text('write_file'), /to change part of a file that exists, use edit_file/);
  assert.match(text('edit_file'), /to write a new file, use write_file/);
  assert.match(text('find_files'), /search_files/); assert.match(text('search_files'), /find_files/);
  assert.match(text('read_file'), /not read_pc_file/);
});

test('the PC tools and the artifact tools come back when the person\'s own words ask for them (a path outside the folder, "on my PC", "in Downloads", artifact, preview, "show me")', () => {
  for (const words of ['find the invoice on my PC', 'it is in my Downloads folder', `open ${process.platform === 'win32' ? 'C:\\Users\\sam\\Documents\\plan.docx' : '/Users/sam/Documents/plan.docx'}`, 'look in Documents']) {
    const out = names(offeredTools(defs(), codeCtx([words])));
    assert.ok(out.includes('search_pc') && out.includes('read_pc_file'), words);
  }
  for (const words of ['make an artifact of it', 'give me a preview', 'show me what it looks like']) assert.ok(names(offeredTools(defs(), codeCtx([words]))).includes('create_artifact'), words);
  assert.equal(pointsOutside(['read board.md and docs/readme.md'], FOLDER), false);
  assert.equal(pointsOutside([`read ${join(FOLDER, 'docs', 'a.md')}`], FOLDER), false, 'a path inside the folder is not outside');
  assert.equal(pointsOutside(['read D:\\somewhere\\else.txt'], FOLDER), true);
});

test('outside a folder chat the list is returned as it is', () => {
  const input = defs();
  assert.equal(offeredTools(input, { workMode: 'chat', root: null, typed: [] }), input);
  assert.equal(offeredTools(input, { workMode: 'code', root: null, typed: [] }), input);
});

test('small-model profile: a small free model, or one that failed 3 argument checks in this chat, gets at most 15 tools by job; a Code-ready model does not', () => {
  resetArgFailures(); resetCodeReadyCache();
  assert.equal(looksSmall('nvidia/nemotron-3-nano-30b-a3b:free'), true);
  assert.equal(looksSmall('llama-3.2-3b-instruct'), true);
  assert.equal(looksSmall('gpt-4o'), false); assert.equal(looksSmall('claude-sonnet-5-5'), false); assert.equal(looksSmall('deepseek-v3.2-exp'), false);
  const many = [...defs(), ...Array.from({ length: 30 }, (_, i) => def(`tool_${i}`))];
  const small = names(offeredTools(many, codeCtx(['hi'], { model: 'nemotron-3-nano-30b-a3b' })));
  assert.ok(small.length <= SMALL_PROFILE_MAX && small.length >= 8, `kept ${small.length}`);
  assert.ok(small.includes('read_file') && small.includes('write_file') && small.includes('run_command') && small.includes('update_tasks'));
  assert.ok(!small.some((n) => n.startsWith('tool_')));
  assert.ok(names(offeredTools(many, codeCtx(['hi']))).length > SMALL_PROFILE_MAX, 'a normal model keeps every tool');
  // three failed argument checks in the chat turn the profile on for that chat only
  const offered = offeredTools(many, codeCtx(['hi'], { chatId: 'chat-fails' }));
  const writeFile = offered.find((d) => d.function.name === 'read_file');
  const strict = { ...writeFile };
  assert.equal(smallProfile({ model: 'gpt-4o', chatId: 'chat-fails' }), false);
  for (let i = 0; i < 3; i += 1) checkArgs('read_file', {}, offered.find((d) => d.function.name === 'update_tasks') && def('x', 'x', { path: { type: 'string' } }, ['path']));
  assert.equal(argFailures('chat-fails'), 0, 'a definition the hook did not offer is not counted to any chat');
  const linked = offeredTools([def('read_file', 'r', { path: { type: 'string' } }, ['path']), ...many], codeCtx(['hi'], { chatId: 'chat-fails' }));
  const link = linked.find((d) => d.function.name === 'read_file');
  for (let i = 0; i < 3; i += 1) assert.ok(checkArgs('read_file', {}, link).error);
  assert.equal(argFailures('chat-fails'), 3); assert.equal(argFailures('other-chat'), 0);
  assert.equal(smallProfile({ model: 'gpt-4o', chatId: 'chat-fails' }), true);
  assert.ok(names(offeredTools(many, codeCtx(['hi'], { chatId: 'chat-fails' }))).length <= SMALL_PROFILE_MAX);
  void strict; resetArgFailures();
});

// ------------------------------------------------------------------ 3. the argument check

const readDef = def('read_file', 'Read a file', { path: { type: 'string', description: 'Path relative to the folder' }, start_line: { type: 'integer' }, end_line: { type: 'integer' } }, ['path']);
const browserDef = def('browser_click', 'Click', { ref: { type: 'integer', description: 'The element number from the page' }, double: { type: 'boolean' }, mode: { type: 'string', enum: ['left', 'right'] }, tags: { type: 'array', items: { type: 'string' } } }, ['ref']);

test('checkArgs: a missing required argument is a corrective error with an example built from the schema; nothing else changes', () => {
  const pick = def('notion_pick', 'Pick', { ref: { type: 'integer', description: 'The element number from the page' } }, ['ref']);
  const r = checkArgs('notion_pick', {}, pick);
  assert.equal(r.args, undefined);
  assert.match(r.error, /^ERROR: notion_pick needs "ref" \(The element number from the page\)\. Example: \{"ref":1\}$/);
  assert.match(checkArgs('read_file', { path: '' }, readDef).error, /^ERROR: read_file needs "path" \(Path relative to the folder\)\. Example: \{"path":"<path>"\}$/);
  assert.match(checkArgs('read_file', { path: null }, readDef).error, /needs "path"/);
  assert.deepEqual(checkArgs('read_file', { path: 'a.md' }, readDef), { args: { path: 'a.md' } });
});

test('checkArgs: "12" becomes 12, "true" becomes true, a single item becomes a list, an enum in other letters is the enum, an empty string is {}', () => {
  assert.deepEqual(checkArgs('browser_click', { ref: '12', double: 'true', tags: 'one', mode: 'RIGHT' }, browserDef).args, { ref: 12, double: true, tags: ['one'], mode: 'right' });
  assert.deepEqual(checkArgs('browser_click', { ref: 7, tags: '["a","b"]' }, browserDef).args, { ref: 7, tags: ['a', 'b'] });
  assert.deepEqual(checkArgs('read_file', { path: 'a', start_line: ' 3 ' }, readDef).args, { path: 'a', start_line: 3 });
  assert.match(checkArgs('read_file', '', readDef).error, /needs "path"/, 'an empty string is {}, which lacks the required path');
  const optional = def('list_files', 'List', { path: { type: 'string' } }, []);
  assert.deepEqual(checkArgs('list_files', '', optional), { args: {} });
  assert.deepEqual(checkArgs('list_files', { path: null }, optional), { args: {} }, 'null means not given');
});

test('checkArgs: a bad enum, a value that is not the type, and extra arguments', () => {
  assert.match(checkArgs('browser_click', { ref: 1, mode: 'middle' }, browserDef).error, /^ERROR: browser_click argument "mode" must be one of: "left", "right" \(you sent "middle"\)\. Example: /);
  assert.match(checkArgs('browser_click', { ref: 'abc' }, browserDef).error, /argument "ref" must be a whole number \(The element number from the page\); you sent "abc"/);
  assert.match(checkArgs('browser_click', { ref: 1.5 }, browserDef).error, /whole number/);
  assert.deepEqual(checkArgs('browser_click', { ref: 1, unknown: 'x' }, browserDef).args, { ref: 1, unknown: 'x' }, 'extra arguments are left alone');
  const write = def('write_file', 'Write', { path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']);
  assert.deepEqual(checkArgs('write_file', { path: 'a.json', content: { a: 1 } }, write).args, { path: 'a.json', content: JSON.stringify({ a: 1 }, null, 2) }, 'JSON given as an object is its text');
  assert.deepEqual(checkArgs('write_file', { path: 'empty.txt', content: '' }, write).args, { path: 'empty.txt', content: '' }, 'an empty file is a file');
});

test('checkArgs: a connector\'s schema is checked the same way, and a tool with no schema or no definition passes as it came', () => {
  const connector = def('notion_create_page', 'Create a page', { parent_id: { type: 'string', description: 'Parent page id' }, children: { type: 'array', items: { type: 'object' } }, archived: { type: 'boolean' } }, ['parent_id']);
  assert.match(checkArgs('notion_create_page', { children: [] }, connector).error, /^ERROR: notion_create_page needs "parent_id" \(Parent page id\)\. Example: \{"parent_id":"<parent_id>"\}$/);
  assert.deepEqual(checkArgs('notion_create_page', { parent_id: 'p1', archived: 'false', children: { type: 'paragraph' } }, connector).args, { parent_id: 'p1', archived: false, children: [{ type: 'paragraph' }] });
  assert.deepEqual(checkArgs('x', { a: 1 }, undefined), { args: { a: 1 } });
  assert.deepEqual(checkArgs('x', { a: 1 }, { function: { name: 'x' } }), { args: { a: 1 } });
  assert.match(checkArgs('read_file', [1, 2], readDef).error, /needs its arguments as one object/);
});

// ------------------------------------------------------------------ 4. pictures

const png = (w, h) => encodePng({ data: Buffer.alloc(w * h * 3, 200), width: w, height: h, channels: 3 }, 5000);

test('pictureInfo reads the size from the file header: PNG, JPEG, GIF, WebP (all three kinds)', () => {
  assert.deepEqual(pictureInfo(png(30, 20)), { type: 'png', width: 30, height: 20 });
  const gif = Buffer.alloc(20); gif.write('GIF89a', 0, 'latin1'); gif.writeUInt16LE(64, 6); gif.writeUInt16LE(48, 8);
  assert.deepEqual(pictureInfo(gif), { type: 'gif', width: 64, height: 48 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x30, 0x00, 0x40, 0x03, 0x01, 0x22, 0x00]);
  assert.deepEqual(pictureInfo(jpg), { type: 'jpg', width: 64, height: 48 });
  const webp = (kind, fill) => { const b = Buffer.alloc(40); b.write('RIFF', 0, 'latin1'); b.write('WEBP', 8, 'latin1'); b.write(kind, 12, 'latin1'); fill(b); return b; };
  assert.deepEqual(pictureInfo(webp('VP8 ', (b) => { b.writeUInt16LE(100, 26); b.writeUInt16LE(50, 28); })), { type: 'webp', width: 100, height: 50 });
  assert.deepEqual(pictureInfo(webp('VP8X', (b) => { b.writeUIntLE(199, 24, 3); b.writeUIntLE(99, 27, 3); })), { type: 'webp', width: 200, height: 100 });
  assert.deepEqual(pictureInfo(webp('VP8L', (b) => { b.writeUInt32LE(149 | (74 << 14), 21); })), { type: 'webp', width: 150, height: 75 });
  assert.equal(pictureInfo(Buffer.from('not a picture at all, just words')), null);
  assert.equal(pictureType('a/b/Photo.JPEG'), 'jpeg'); assert.equal(pictureType('notes.txt'), null); assert.equal(pictureType('a.bmp'), null);
});

test('read_file on a picture: with vision, "Picture: name, WxH" and the picture; a big one is scaled to 1,568 px; at most 8 a reply', async (t) => {
  const dir = await folder(t);
  await writeFile(join(dir, 'small.png'), png(40, 30)); await writeFile(join(dir, 'big.png'), png(1800, 900));
  const ws = createWorkspace(dir);
  const small = await ws.run('read_file', { path: 'small.png' }, { vision: true });
  assert.equal(small.content, 'Picture: small.png, 40x30');
  assert.equal(small.images.length, 1); assert.match(small.images[0], /^data:image\/png;base64,/);
  const asked = [];
  const scalePicture = async (bytes, { maxSide }) => { asked.push(maxSide); return { data: png(1568, 784), width: 1568, height: 784 }; };
  const big = await ws.run('read_file', { path: 'big.png' }, { vision: true, scalePicture });
  assert.deepEqual(asked, [1568]);
  assert.match(big.content, /^Picture: big\.png, 1800x900 \(shown scaled down to 1568x784\)$/);
  assert.equal(pictureInfo(Buffer.from(big.images[0].split(',')[1], 'base64')).width, 1568);
  // 2 so far; six more are allowed, the next is refused with a next step
  for (let i = 0; i < 6; i += 1) assert.ok((await ws.run('read_file', { path: 'small.png' }, { vision: true })).images);
  const ninth = await ws.run('read_file', { path: 'small.png' }, { vision: true });
  assert.match(ninth, /^ERROR: 8 pictures were already read in this reply\. Next step: /);
});

test('read_file on a picture without vision: an ERROR that says so with a next step, never "type it out"; a caller that cannot carry a picture gets the words and a plain line', async (t) => {
  const dir = await folder(t);
  await writeFile(join(dir, 'shot.png'), png(40, 30)); await writeFile(join(dir, 'bad.png'), 'this is not a png');
  const ws = createWorkspace(dir);
  const no = await ws.run('read_file', { path: 'shot.png' }, { vision: false });
  assert.match(no, /^ERROR: this model cannot look at pictures \(shot\.png, 40x30\)\. Next step: say so to the person and suggest a model that can \(the picker marks them\)/);
  assert.match(no, /do not ask them to type it out/);
  const unknown = await ws.run('read_file', { path: 'shot.png' }, {});
  assert.equal(typeof unknown, 'string'); assert.match(unknown, /^Picture: shot\.png, 40x30\n\(The picture itself could not be attached here, only the words in it\.\)/);
  assert.match(await ws.run('read_file', { path: 'bad.png' }, { vision: true }), /^ERROR: bad\.png is not a picture Bunny can read/);
  // too large and no way to scale it down: refused, not sent whole
  await writeFile(join(dir, 'huge.png'), Buffer.concat([png(1800, 900), Buffer.alloc(3_500_000)]));
  assert.match(await ws.run('read_file', { path: 'huge.png' }, { vision: true, scalePicture: async () => null }), /^ERROR: huge\.png is 1800x900 and could not be scaled down/);
});

test('readPicture: a picture within 1,568 px is sent as it is, and a failing scaler does not stop a small enough file', async () => {
  const small = await readPicture(png(100, 100), 'a.png');
  assert.equal(small.ok, true); assert.equal(small.scaled, false);
  const fallback = await readPicture(png(1800, 900), 'b.png', { scale: async () => { throw new Error('no scaler'); } });
  assert.equal(fallback.ok, true, 'under 3 MB, sent whole when it cannot be scaled'); assert.equal(fallback.scaled, false);
});

test('checkArgs leaves a browser call with no element number to the browser tools\' own words (they name browser_read)', () => {
  assert.deepEqual(checkArgs('browser_click', { label: 'Next' }, browserDef), { args: { label: 'Next' } });
  assert.match(checkArgs('read_file', {}, readDef).error, /needs "path"/, 'every other tool is checked');
});

test('three states: on the Code-ready list = full tools, on the not-ready list or a small-sounding name = small profile, an unknown model = today\'s tool set', () => {
  setCodeReadyLists({ ready: ['gpt-6.3-astra', 'tiny-but-proven'].map(modelKey), notReady: ['glm-5.4', 'nvidia/nemotron-3-nano-omni-30b'].map(modelKey) });
  try {
    assert.equal(looksSmall('gpt-6.3-astra'), false);
    assert.equal(looksSmall('openai/gpt-6.3-astra:free'), false, 'provider prefix and suffix do not matter');
    assert.equal(looksSmall('tiny-but-proven'), false, 'a proven model is never small, whatever its name says');
    assert.equal(looksSmall('glm-5.4'), true, 'tested and failed');
    assert.equal(looksSmall('nvidia/nemotron-3-nano-omni-30b:free'), true);
    assert.equal(looksSmall('some-new-model-9'), false, 'unknown and nothing in the name: as today');
    assert.equal(looksSmall('brand-new-nano'), true, 'the name rule still applies to an unknown model');
    assert.equal(looksSmall(''), false);
  } finally { resetCodeReadyCache(); }
});

test('a web address in the person\'s words is not a path outside the folder (http://127.0.0.1... must not bring the PC tools back)', () => {
  assert.equal(pointsOutside(['open http://127.0.0.1:5173/ and check the page', 'see https://example.com/a/b?x=1'], FOLDER), false);
  assert.equal(pointsOutside(['read D:\\other\\file.txt'], FOLDER), true);
  assert.equal(pointsOutside(['read d:/other/file.txt'], FOLDER), true);
  assert.equal(names(offeredTools(defs(), codeCtx(['browse http://localhost:3000/ please']))).includes('search_pc'), false);
});

test('the tools the small profile leaves out are not lost: their names and definitions go to the reply\'s state for the deferral loader (find_tools)', () => {
  setCodeReadyLists({ ready: [], notReady: ['weak-one'] });
  try {
    const many = [...defs(), def('browser_open'), def('start_process'), def('preview_folder'), ...Array.from({ length: 20 }, (_, i) => def(`tool_${i}`))];
    const ctx = codeCtx(['hi'], { model: 'weak-one', state: {} });
    const offered = names(offeredTools(many, ctx));
    assert.ok(offered.length <= SMALL_PROFILE_MAX);
    for (const n of ['browser_open', 'start_process', 'preview_folder', 'tool_3']) { assert.ok(!offered.includes(n)); assert.ok(ctx.state.deferMore.includes(n), n); }
    assert.deepEqual(ctx.state.deferredDefs.map((d) => d.function.name), ctx.state.deferMore);
  } finally { resetCodeReadyCache(); }
});
