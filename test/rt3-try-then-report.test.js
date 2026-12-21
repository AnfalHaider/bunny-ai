/**
 * RT3 (try then report): Bunny tries the public pages before it says a site needs a sign-in, and a "make a report" job that has only
 * part of the data saves the report and the raw data it did get, then asks for the rest. The LT-3 stop rules are unchanged.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asksForPastedData } from '../src/server/chat.js';
import { detectWall, TRY_FIRST_RULES } from '../src/server/screenSafety.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };

/** A chat against a scripted provider. `messages` are sent one after the other; each reply follows its own script (tool calls or text). */
async function chat(t, { mode = 'auto', workMode = 'code', folder = true, scripts }) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-rt3-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = [];
  let turn = 0;
  const queue = scripts.map((s) => [...s]);
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw);
      seen.push(body);
      const script = queue[Math.min(turn, queue.length - 1)];
      const step = script.shift() ?? 'Finished. All the steps are done.';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step }
        : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base, app } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'RT3' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', mode);
  if (folder) await patch('folder', dir);
  const send = async (content, { answer = false } = {}) => {
    const before = seen.length;
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode }) });
    // read the stream; a question card is answered when asked to
    let buf = '';
    const dec = new TextDecoder();
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        if (answer && /^event: question/m.test(frame)) {
          const card = JSON.parse(/^data: (.*)$/m.exec(frame)[1]);
          await fetch(`${base}/api/sessions/${session.id}/question/${card.id}`, { method: 'POST', headers: j, body: JSON.stringify({ text: 'go ahead' }) });
        }
      }
    }
    turn += 1;
    return seen.slice(before);
  };
  const saved = async () => (await (await fetch(`${base}/api/sessions/${session.id}`)).json());
  return { send, saved, seen, patch, app, dir };
}
const systemText = (body) => body.messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
const NUDGE = /Do not ask for the data yet/;

test('RT3: asking the person to paste or send data is recognised; an ordinary closing is not', () => {
  for (const t of ['I could not see the comments. Please paste them here.', 'Could you send me the comment text?', 'You can upload the export and I will go on.', 'Paste them and I will analyse them.']) assert.equal(asksForPastedData(t), true, t);
  for (const t of ['The report is saved in out/report.md.', 'Done: three posts analysed.', '']) assert.equal(asksForPastedData(t), false, t);
});

test('RT3: a public page with visible numbers is not a wall; a sign-in page is, and still stops the click', () => {
  const publicGrid = { url: 'https://www.tiktok.com/@brand', title: 'Brand (@brand) | TikTok', text: 'Brand\n1.2M Followers\nVideos\n45.1K\n12.3K\n9,804\nLog in' };
  assert.equal(detectWall(publicGrid), null, 'a public grid with views and a Log in link is readable');
  const wall = { url: 'https://www.instagram.com/brand/', title: 'Instagram', text: 'Log in to continue. Sign in to see photos and videos from brand.' };
  assert.equal(detectWall(wall)?.kind, 'login');
});

test('RT3: the rule text is in the Code-mode system text and says to open each page, save partial work and name what is missing', async (t) => {
  const c = await chat(t, { scripts: [['Hello. All the steps are done.']] });
  const [first] = await c.send('analyse the last 3 posts and save a report in out');
  const text = systemText(first);
  assert.ok(text.includes(TRY_FIRST_RULES), 'the shared rule text is in the system role');
  assert.match(text, /open each one/);
  assert.match(text, /What is missing and why/);
  assert.match(text, /Do not ask the person to paste or send data before you have tried the public pages/);
});

test('RT3: a reply that asks for pasted data with nothing saved is sent back once, and the report is then saved with the gaps named', async (t) => {
  const c = await chat(t, { scripts: [[
    'I could not read the comments without signing in. Please paste the comments here.',
    { name: 'write_file', args: { path: 'out/report.md', content: '# Report\n\n## What is missing and why\nTikTok showed views only; comment text needs a sign-in.\n' } },
    { name: 'write_file', args: { path: 'out/data.json', content: '{"views":[45100,12300,9804]}' } },
    'The report and the data are saved in out/. The comments are missing: please paste them. All the steps are done.',
  ]] });
  await mkdir(join(c.dir, 'out'), { recursive: true });
  const requests = await c.send('analyse the last 3 posts and save the report and data in out');
  const nudges = requests.filter((b) => NUDGE.test(String(b.messages.at(-1)?.content ?? '')));
  assert.equal(nudges.length, 1, 'exactly one nudge');
  assert.match(String(nudges[0].messages.at(-1).content), /What is missing and why/);
  assert.match(await readFile(join(c.dir, 'out', 'report.md'), 'utf8'), /What is missing and why/);
  assert.match(await readFile(join(c.dir, 'out', 'data.json'), 'utf8'), /45100/);
});

test('RT3: once something is saved, asking for the rest is left alone', async (t) => {
  const c = await chat(t, { scripts: [[
    { name: 'write_file', args: { path: 'out/report.md', content: '# Report\n\n## What is missing and why\nNo comments.\n' } },
    'Saved out/report.md. Please paste the comments so I can add them.',
  ]] });
  await mkdir(join(c.dir, 'out'), { recursive: true });
  const requests = await c.send('analyse the posts and save a report in out');
  assert.equal(requests.filter((b) => NUDGE.test(String(b.messages.at(-1)?.content ?? ''))).length, 0);
});

test('RT3: Chat mode with no folder is not nudged', async (t) => {
  const c = await chat(t, { workMode: 'chat', folder: false, scripts: [['Please paste the comments here.']] });
  const requests = await c.send('look at these posts');
  assert.equal(requests.filter((b) => NUDGE.test(String(b.messages.at(-1)?.content ?? ''))).length, 0);
});
