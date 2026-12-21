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
import { asksForPastedData, saysItCouldNot } from '../src/server/chat.js';
import { detectWall, TRY_FIRST_RULES, WALL_ROUTE_RULE } from '../src/server/screenSafety.js';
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
const NUDGE = /Do not stop or ask yet/;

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
  assert.match(text, /do not give up on the first failure/i);
  assert.match(text, /another tool, another source, another method/);
  assert.match(text, /a link the page itself shows/);
  assert.doesNotMatch(text, /mobile or basic address, an embed or oEmbed address/, 'no advice that invites made-up addresses (v0.1.20 G)');
  assert.match(text, /at most 4 different attempts/);
  assert.match(text, /What is missing and why/);
  assert.match(text, /Ask only when every route has failed, and then list what you tried/);
  assert.match(text, /None of this lets you get past a CAPTCHA or sign-in page/);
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

const toolResults = (requests) => requests.flatMap((b) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content)));
const nudgesIn = (requests) => requests.filter((b) => NUDGE.test(String(b.messages.at(-1)?.content ?? '')));

test('RT3: a reply that says it could not do the work is recognised', () => {
  for (const t of ['I was unable to run the tests.', "I couldn't open the file.", 'The build failed to start.']) assert.equal(saysItCouldNot(t), true, t);
  for (const t of ['The tests pass.', 'Saved out/report.md.', '']) assert.equal(saysItCouldNot(t), false, t);
});

test('RT3 coding: a command fails, the reply gives up, is sent back once, tries another way and saves the result', async (t) => {
  const c = await chat(t, { scripts: [[
    { name: 'run_command', args: { command: 'node -e "process.exit(3)"' } },
    'I was unable to run the check.',
    { name: 'run_command', args: { command: 'node -e "console.log(42)"' } },
    { name: 'write_file', args: { path: 'result.txt', content: 'check: 42\n' } },
    'Saved result.txt. All the steps are done.',
  ]] });
  const requests = await c.send('run the check and save what it prints in result.txt');
  assert.equal(nudgesIn(requests).length, 1);
  assert.match(String(nudgesIn(requests)[0].messages.at(-1).content), /different approach/);
  assert.match(await readFile(join(c.dir, 'result.txt'), 'utf8'), /42/);
});

test('RT3 files: a file will not open, the reply gives up, is sent back once, and the partial deliverable is saved with what is missing', async (t) => {
  const c = await chat(t, { scripts: [[
    { name: 'read_file', args: { path: 'data/missing.csv' } },
    'I could not open data/missing.csv.',
    { name: 'write_file', args: { path: 'summary.md', content: '# Summary\n\n## What is missing and why\ndata/missing.csv does not exist; tried data/missing.csv and a search of the folder.\n' } },
    'Saved summary.md with the gap named. All the steps are done.',
  ]] });
  const requests = await c.send('summarise data/missing.csv in summary.md');
  assert.equal(nudgesIn(requests).length, 1);
  assert.match(await readFile(join(c.dir, 'summary.md'), 'utf8'), /What is missing and why/);
});

test('RT3 web: a page will not load, the reply gives up, is sent back once, tries another source and saves the report', async (t) => {
  const page = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><title>Public</title><body>Views: 45100</body></html>'); });
  await new Promise((r) => page.listen(0, '127.0.0.1', r));
  t.after(() => { page.closeAllConnections?.(); page.close(); });
  const c = await chat(t, { scripts: [[
    { name: 'read_url', args: { url: 'http://127.0.0.1:1/profile' } },
    'I could not read that page.',
    { name: 'read_url', args: { url: `http://127.0.0.1:${page.address().port}/post` } },
    { name: 'write_file', args: { path: 'report.md', content: '# Report\n\nViews: 45100\n\n## What is missing and why\nThe profile page did not load; used the post page.\n' } },
    'Saved report.md. All the steps are done.',
  ]] });
  const requests = await c.send('read the profile page and save a report');
  assert.equal(nudgesIn(requests).length, 1);
  assert.match(await readFile(join(c.dir, 'report.md'), 'utf8'), /45100/);
});

test('RT3 cap: after 12 failed steps in one reply the result tells Bunny to stop trying and save what it has', async (t) => {
  const failing = Array.from({ length: 13 }, (_, i) => ({ name: 'run_command', args: { command: `node -e "process.exit(${i + 3})"` } }));
  const c = await chat(t, { scripts: [[...failing, 'Saved nothing. All the steps are done.']] });
  const requests = await c.send('keep trying this command');
  const results = toolResults(requests);
  assert.ok(results.some((r) => /12 steps have failed in this reply/.test(r)), 'the stop note appears');
  assert.ok(!results.slice(0, 11).some((r) => /steps have failed in this reply/.test(r)), 'and not before the twelfth');
});

test('RT3: a clarifying question or a closing line is not a request for pasted data', () => {
  for (const t of ['Could you share the error message?', 'You can share this report with your team.', 'Can you send me the deadline?', 'You can upload this report to Drive.', 'Please provide the name of the brand.']) assert.equal(asksForPastedData(t), false, t);
  for (const t of ['Please paste the comments here.', 'Could you send me the comment text?', 'Please upload the export.', 'Can you share the numbers from the page?']) assert.equal(asksForPastedData(t), true, t);
});

test('RT3 wall: the rule and the nudge both say a wall page is not retried at another address or tool; other sources are fine', async (t) => {
  assert.ok(TRY_FIRST_RULES.includes(WALL_ROUTE_RULE), 'the rule is in the system text');
  assert.match(TRY_FIRST_RULES, /If a site showed a CAPTCHA, a bot check or a sign-in page, do not try that site's other addresses \(mobile, basic, embed or oEmbed\) for the same content: that is getting past it\. Use other sources \(search results, other sites\) or tell the person\. Other addresses stay fine after an error, an empty page or a page that won't load\./);
  const page = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><title>Instagram</title><body>Log in to continue. Sign in to see photos and videos.</body></html>'); });
  await new Promise((r) => page.listen(0, '127.0.0.1', r));
  t.after(() => { page.closeAllConnections?.(); page.close(); });
  const c = await chat(t, { scripts: [[
    { name: 'read_url', args: { url: `http://127.0.0.1:${page.address().port}/brand` } },
    'The page wants a sign-in. Please paste the comments here.',
    { name: 'write_file', args: { path: 'report.md', content: '# Report\n\n## What is missing and why\nThe page showed a sign-in; tried it once and stopped there.\n' } },
    'Saved report.md. All the steps are done.',
  ]] });
  const requests = await c.send('read the brand page and save a report');
  const nudges = nudgesIn(requests);
  assert.equal(nudges.length, 1);
  assert.ok(String(nudges[0].messages.at(-1).content).includes(WALL_ROUTE_RULE), 'the nudge carries the same sentence');
  const reads = requests.flatMap((b) => b.messages.filter((m) => m.role === 'assistant').flatMap((m) => m.tool_calls ?? [])).filter((x) => x.function?.name === 'read_url');
  assert.equal(new Set(reads.map((x) => x.id)).size, 1, 'the wall page was read once and not tried again at another address');
});
