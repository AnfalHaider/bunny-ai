import { createServer } from 'node:http';
import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// One reply at a time in a chat: Enter during a reply sends nothing yet; the message waits in line. Invented profile.
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

async function ready(page, request, steps, prepare = async () => {}) {
  await resetProfile(request);
  model = await heldProvider(steps);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  await page.goto('/');
  await prepare(page);
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel [role="option"]').first().click();
}
const twice = (page, text) => page.evaluate((value) => {
  const box = document.getElementById('input');
  box.value = value;
  for (let i = 0; i < 2; i += 1) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}, text);

async function busyThenFree(page, sent, started, answer) {
  await page.locator('#input').fill('first');
  await page.locator('#input').press('Enter');
  await started();
  await page.locator('#input').fill('second');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#wait-line')).toContainText('Waiting in line: second');
  await expect(page.locator('#input')).toHaveValue('');
  await page.waitForTimeout(1000);
  expect(sent()).toBe(1);
  await page.locator('#stop').click();
  await expect(page.locator('#stop')).toBeHidden();
  await expect(page.locator('#input')).toHaveValue('second'); // Stop puts it back, unsent
  await page.locator('#input').press('Enter');
  await expect(page.locator('#messages')).toContainText(answer);
  expect(sent()).toBe(2);
}

test('Enter during a reply sends nothing yet; Stop puts the text back', async ({ page, request }) => {
  await ready(page, request, [{ say: 'Half an answer' }, { final: 'The second answer.' }]);
  await busyThenFree(page, () => model.requests.length, () => expect(page.locator('#messages')).toContainText('Half an answer'), 'The second answer.');
});

test('the same in a private chat', async ({ page, request }) => {
  await ready(page, request, []);
  let asked = 0; // the test server answers a private chat itself, so the first request is held here
  await page.route('**/api/complete', (route) => { asked += 1; return asked === 1 ? undefined : route.continue(); });
  await page.locator('#incognito').click();
  await busyThenFree(page, () => asked, () => expect(page.locator('#stop')).toBeVisible(), 'You said: second');
});

test('two quick Enters send one message', async ({ page, request }) => {
  await ready(page, request, [{ say: 'Half an answer' }]);
  await twice(page, 'only once');
  await expect(page.locator('#messages')).toContainText('Half an answer');
  await page.waitForTimeout(1000);
  expect(model.requests.length).toBe(1);
  await expect(page.locator('#messages .msg.user')).toHaveCount(1);
});

test('a second window on a chat that is still answering keeps the typed message and says why, and no other model is asked', async ({ page, context, request }) => {
  await ready(page, request, [{ say: 'Half an answer' }]);
  await page.locator('#input').fill('first');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#messages')).toContainText('Half an answer');
  const second = await context.newPage();
  await second.goto('/');
  await second.locator('#picker-button').click();
  await second.locator('.picker-panel [role="option"]').first().click();
  await second.getByText('first', { exact: true }).first().click(); // open the same chat from the list
  await expect(second.locator('#messages')).toContainText('first');
  await second.locator('#input').fill('from the other window');
  await second.locator('#input').press('Enter');
  await expect(second.locator('#error')).toHaveText('Not sent: Bunny is still answering in this chat. Your message is back in the box.');
  await expect(second.locator('#input')).toHaveValue('from the other window');
  await expect(second.locator('#messages')).not.toContainText('from the other window');
  await second.waitForTimeout(1000);
  expect(model.requests.length).toBe(1);
});

test('a send right after Stop that arrives before the old reply has closed is sent again, not lost', async ({ page, request }) => {
  await ready(page, request, [{ say: 'Half an answer' }, { final: 'The second answer.' }]);
  await page.locator('#input').fill('first');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#messages')).toContainText('Half an answer');
  await page.locator('#stop').click();
  await expect(page.locator('#stop')).toBeHidden();
  let refused = 0; // the server's refusal, given twice, the way it answers while the old reply is still closing
  await page.route('**/messages', (route) => (refused++ < 2 ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'chat.busy', message: 'Bunny is still answering in this chat.' }) }) : route.continue()));
  await page.locator('#input').fill('second');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#messages')).toContainText('The second answer.');
  await expect(page.locator('#input')).toHaveValue('');
});

test('while a refused send is waiting to go again, a new message waits in line and goes after it', async ({ page, request }) => {
  await ready(page, request, [{ say: 'Half an answer' }, { final: 'The second answer.' }]);
  await page.locator('#input').fill('first');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#messages')).toContainText('Half an answer');
  await page.locator('#stop').click();
  await expect(page.locator('#stop')).toBeHidden();
  let refused = 0;
  await page.route('**/messages', (route) => (refused++ < 6 ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'chat.busy', message: 'Bunny is still answering in this chat.' }) }) : route.continue()));
  await page.locator('#input').fill('second');
  await page.locator('#input').press('Enter');
  await page.waitForTimeout(600);
  await page.locator('#input').fill('third');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#wait-line')).toContainText('third');
  await expect(page.locator('#messages')).toContainText('The second answer.');
  await expect(page.locator('#messages .msg.user')).toContainText(['first', 'second', 'third']);
  await expect(page.locator('#wait-line')).toHaveCount(0);
});

test('a refused message comes back to the box beside what was typed while it was on its way, with its file', async ({ page, request }) => {
  await ready(page, request, []);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let posted = false;
  await page.route('**/messages', async (route) => {
    posted = true;
    await held;
    await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'chat.busy', message: 'Bunny is still answering in this chat.' }) });
  });
  await page.locator('#file-input').setInputFiles({ name: 'sent.txt', mimeType: 'text/plain', buffer: Buffer.from('one') });
  await page.locator('#input').fill('refused words');
  await page.locator('#input').press('Enter');
  await expect.poll(() => posted).toBe(true);
  await page.locator('#input').fill('typed meanwhile');
  await page.locator('#file-input').setInputFiles({ name: 'later.txt', mimeType: 'text/plain', buffer: Buffer.from('two') });
  release();
  await expect(page.locator('#input')).toHaveValue('refused words\ntyped meanwhile');
  await expect(page.locator('#pending-files')).toContainText('sent.txt');
  await expect(page.locator('#pending-files')).toContainText('later.txt');
  await expect(page.locator('#error')).toHaveText('Not sent: Bunny is still answering in this chat. Your message is back in the box.');
});

// Design's steps, in order, at phone width (one tab, real keys): a second message 2 s into the first reply; both replies make an artifact, whose panel opens over the chat.
// Every POST to /messages is written down with its time, its body, its answer and the calls that led to it, so a failing run says who sent twice.
async function artifactModel() {
  const frame = (delta, finish = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'bunny-code' }, { id: 'bunny-large' }, { id: 'bunny-small' }] })); }
      const body = JSON.parse(raw || '{}');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const stepped = body.messages?.at(-1)?.role === 'tool';
      if (stepped) await new Promise((r) => setTimeout(r, 2000)); // the words after the step take a while, as a real model's do: the server is still answering then
      if (!stepped && body.tools?.length) {
        res.write(frame({ reasoning_content: 'Thinking about what page Sam wants.' }));
        for (const part of ['Let me ', 'make ', 'that ', 'page.']) { await new Promise((r) => setTimeout(r, 700)); res.write(frame({ content: part })); }
        res.write(frame({ tool_calls: [{ index: 0, id: `call_${Date.now()}`, function: { name: 'create_artifact', arguments: JSON.stringify({ title: 'Carrot page', kind: 'html', content: '<h1>Carrots</h1>' }) } }] }));
      } else res.write(frame({ content: stepped ? 'All done: the page is ready.' : 'ok' }, 'stop'));
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

test("Design's steps on a phone: the waiting message is sent once and the box is left empty", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetProfile(request);
  model = await artifactModel();
  await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: model.url } });
  for (const title of ['Carrots', 'Shopping list', 'Plan']) await request.post('/api/artifacts', { data: { title, kind: 'html', content: `<h1>${title}</h1>` } });

  const log = [];
  const start = Date.now();
  const note = (line) => log.push(`${((Date.now() - start) / 1000).toFixed(2)}s ${line}`);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Debugger.enable');
  await cdp.send('Debugger.setAsyncCallStackDepth', { maxDepth: 32 });
  const ids = new Set();
  const statuses = [];
  cdp.on('Network.requestWillBeSent', ({ requestId, request: sent, initiator }) => {
    if (sent.method !== 'POST' || !/\/messages$/.test(sent.url)) return;
    ids.add(requestId);
    const body = JSON.parse(sent.postData || '{}');
    const calls = [];
    for (let stack = initiator.stack; stack; stack = stack.parent) for (const f of stack.callFrames) if (f.functionName) calls.push(`${f.functionName}:${f.lineNumber + 1}`);
    note(`POST content=${JSON.stringify(body.content)} retry=${body.retry} model=${body.model} calls=${calls.join(' < ')}`);
  });
  cdp.on('Network.responseReceived', ({ requestId, response }) => { if (ids.has(requestId)) { statuses.push(response.status); note(`answer ${response.status}`); } });
  cdp.on('Network.loadingFinished', ({ requestId }) => { if (!ids.has(requestId)) return; note('stream closed'); cdp.send('Network.getResponseBody', { requestId }).then(({ body }) => note(`events: ${body.split('\n\n').map((f) => (/^event: (error|done)\ndata: (.*)/.exec(f) ?? [])).filter((m) => m.length).map((m) => `${m[1]} ${m[2].slice(0, 200)}`).join(' | ') || `none of done/error: ${body.slice(-300)}`}`)).catch(() => {}); });
  cdp.on('Network.loadingFailed', ({ requestId, errorText }) => { if (ids.has(requestId)) note(`stream failed ${errorText}`); });
  page.on('pageerror', (err) => note(`page error ${err.stack ?? err.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') note(`console ${m.text()}`); });

  await page.goto('/');
  await page.locator('#input').click();
  await page.keyboard.type('make me a carrot page');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);
  await page.locator('#input').click();
  await page.keyboard.type('and make it orange please');
  await page.keyboard.press('Enter');
  await expect(page.locator('#wait-line')).toContainText('and make it orange please');
  await page.waitForTimeout(12_000); // both replies over, and long enough for a late send to show
  const box = await page.locator('#input').inputValue();
  note(`box=${JSON.stringify(box)} notice=${JSON.stringify(await page.locator('#error').textContent())}`);
  console.log(log.join('\n'));
  await testInfo.attach('posts', { body: log.join('\n'), contentType: 'text/plain' });
  expect(statuses).toEqual([200, 200]);
  expect(box).toBe('');
});

/** The server's refusal, held back until the test lets it go. */
async function heldRefusal(page) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const seen = { posts: 0, release: () => release() };
  await page.route('**/messages', async (route) => {
    seen.posts += 1;
    await held;
    await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'chat.busy', message: 'Bunny is still answering in this chat.' }) });
  });
  return seen;
}

test('a refused message, the one waiting behind it and the draft come back in that order', async ({ page, request }) => {
  await ready(page, request, []);
  const refusal = await heldRefusal(page);
  await page.locator('#input').fill('sent first');
  await page.locator('#input').press('Enter');
  await expect.poll(() => refusal.posts).toBe(1);
  await page.locator('#input').fill('waiting behind');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#wait-line')).toContainText('waiting behind');
  await page.locator('#input').fill('still typing');
  refusal.release();
  await expect(page.locator('#input')).toHaveValue('sent first\nwaiting behind\nstill typing');
  await expect(page.locator('#wait-line')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(refusal.posts).toBe(1);
});

test('a refused message the person has already typed again is not put in twice', async ({ page, request }) => {
  await ready(page, request, []);
  const refusal = await heldRefusal(page);
  await page.locator('#input').fill('same words');
  await page.locator('#input').press('Enter');
  await expect.poll(() => refusal.posts).toBe(1);
  await page.locator('#input').fill('same words');
  refusal.release();
  await expect(page.locator('#error')).toContainText('Not sent');
  await expect(page.locator('#input')).toHaveValue('same words');
});

test('a refused second try of a message the chat already holds does not put it back in the box', async ({ page, request }) => {
  await ready(page, request, []);
  const busy = { status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'chat.busy', message: 'Bunny is still answering in this chat.' }) };
  let posts = 0; // the first try reaches the server, which keeps the message; the page hears only that the connection broke; the second is refused
  await page.route('**/messages', async (route) => {
    posts += 1;
    if (posts > 1) return route.fulfill(busy);
    await route.fetch();
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' });
  });
  await page.locator('#input').fill('already held');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#error')).toHaveText('Bunny is still answering in this chat.');
  expect(posts).toBe(2);
  await expect(page.locator('#input')).toHaveValue('');
  await expect(page.locator('#messages .msg.user')).toHaveCount(1);
});
