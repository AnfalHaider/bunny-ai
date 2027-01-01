import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile, connectAnthropic } from './helpers.js';

// Spec, next build, section 3: with no internet, a chat uses Bunny's own offline models. Bunny local reaches the page with no
// address (baseUrl ''), so these run against the page's real provider list, in the fake local mode and an invented profile.
const MINISTRAL = 'ministral-3-3b';
const QWEN = 'qwen3-4b';
test.use({ serviceWorkers: 'block' }); // it would answer some requests before the test can see them

test.beforeEach(async ({ request }) => {
  await resetProfile(request);
  await request.delete('/api/local-models');
  await request.put('/api/network', { data: { offline: false } });
});
test.afterEach(async ({ request }) => {
  await request.put('/api/network', { data: { offline: false } });
  await request.delete('/api/local-models'); // or the last test's models stay, and answer in the next file
});

async function download(request, ...ids) {
  await request.post('/api/local-models/setup');
  await expect.poll(async () => (await (await request.get('/api/local-models')).json()).installed).toBe(true);
  for (const id of ids) {
    await request.post('/api/local-models/download', { data: { id } });
    await expect.poll(async () => (await (await request.get('/api/local-models')).json()).models.find((m) => m.id === id).state, { timeout: 10000 }).toBe('ready');
  }
}

/** Every reply that is asked for, in order; each is refused the way a model that will not start is. */
async function askedModels(page, until = null) {
  const asked = [];
  await page.route(/\/api\/(sessions\/[^/]+\/messages|complete)$/, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON();
    asked.push(`${body.providerId}/${body.model}`);
    await until;
    await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'local.memory', message: 'Not enough memory.' }) });
  });
  return asked;
}

async function goOffline(page, request) {
  await request.put('/api/network', { data: { offline: true } });
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    window.dispatchEvent(new Event('offline'));
  });
}

async function open(page) {
  await page.goto('/');
  await expect(page.locator('#picker-button')).toBeVisible();
}

async function choose(page, name) {
  await page.locator('#picker-button').click();
  await page.locator('.picker-item', { hasText: name }).first().click(); // an open menu is not redrawn (picker-open.spec.js), so nothing to wait out
  await expect(page.locator('.picker-panel')).toHaveCount(0);
}

async function say(page, text) {
  await page.locator('#input').fill(text);
  await page.locator('#send').click();
}

test('offline, a chat on an online model is answered by Bunny\'s own model, and Bunny says which', async ({ page, request }) => {
  await connectAnthropic(page);
  await download(request, MINISTRAL);
  await open(page);
  let answer;
  const asked = await askedModels(page, new Promise((r) => { answer = r; })); // held, so the status line is still the first one
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect.poll(() => asked[0]).toBe(`bunny-local/${MINISTRAL}`);
  await expect(page.locator('body')).toContainText('Starting Ministral 3 3B on this computer', { useInnerText: false });
  await expect(page.locator('#queued-msg')).toHaveCount(0);
  answer();
});

test('offline, the running model goes first, one that cannot start is followed by the next, and with none left the message waits', async ({ page, request }) => {
  await connectAnthropic(page);
  await download(request, MINISTRAL, QWEN);
  await page.route(/\/api\/local-models$/, async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: { ...real, running: { id: QWEN, name: 'Qwen3 4B' } } });
  });
  await open(page);
  const asked = await askedModels(page);
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect.poll(() => asked.join(' ')).toBe(`bunny-local/${QWEN} bunny-local/${MINISTRAL}`);
  await expect(page.locator('.offline-line')).toBeVisible();
});

test('offline, the model the chat is already on goes first when it is on this PC', async ({ page, request }) => {
  await download(request, QWEN, MINISTRAL);
  await open(page);
  await choose(page, 'Ministral 3 3B');
  const asked = await askedModels(page);
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect.poll(() => asked[0]).toBe(`bunny-local/${MINISTRAL}`);
});

async function withOwnFile(page, request) {
  await connectAnthropic(page);
  await download(request, MINISTRAL);
  await page.route(/\/api\/models$/, async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: real.map((m) => (m.id === MINISTRAL ? { ...m, id: 'own:abc', displayName: 'My own file' } : m)) });
  });
  await open(page);
}

test('offline, a file of the person\'s own is not picked for them: the message waits', async ({ page, request }) => {
  await withOwnFile(page, request);
  const asked = await askedModels(page);
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect(page.locator('#queued-msg .body')).toHaveText('hello offline');
  expect(asked).toEqual([]);
});

test('offline, a file of the person\'s own answers when the chat is on it', async ({ page, request }) => {
  await withOwnFile(page, request);
  await choose(page, 'My own file');
  const asked = await askedModels(page);
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect.poll(() => asked[0]).toBe('bunny-local/own:abc');
});

test('offline, an incognito chat uses Bunny\'s own model too', async ({ page, request }) => {
  await connectAnthropic(page);
  await download(request, MINISTRAL);
  await open(page);
  const asked = await askedModels(page);
  await page.locator('#incognito').click();
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect.poll(() => asked[0]).toBe(`bunny-local/${MINISTRAL}`);
});

/** Every status line the person could have read, in order. */
const watchStatus = (page) => page.evaluate(() => {
  window.__seen = [];
  const el = document.getElementById('status');
  new MutationObserver(() => window.__seen.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
});

test('offline with only Bunny\'s own model, as the server really sends it: answered, posted once, nothing waits', async ({ page, request }) => {
  await download(request, MINISTRAL);
  const providers = await (await request.get('/api/providers')).json();
  expect(providers.find((p) => p.id === 'bunny-local').baseUrl).toBe(''); // the runner's address never goes to a page
  await open(page);
  await choose(page, 'Ministral 3 3B');
  const posted = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/messages$/.test(r.url())) posted.push(r.postDataJSON().providerId); });
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('local test reply');
  await expect(page.locator('#queued-msg')).toHaveCount(0);
  await expect(page.locator('#error')).toHaveText('');
  expect(posted).toEqual(['bunny-local']);
});

test('offline, a model that is not running is said to be starting, then in use', async ({ page, request }) => {
  await connectAnthropic(page);
  await download(request, MINISTRAL);
  await open(page);
  await watchStatus(page);
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('local test reply');
  const seen = await page.evaluate(() => window.__seen);
  const starting = seen.indexOf('You are offline. Starting Ministral 3 3B on this computer. This can take a minute.');
  const using = seen.indexOf('You are offline. Using Ministral 3 3B on this computer.');
  expect(starting).toBeGreaterThanOrEqual(0);
  expect(using).toBeGreaterThan(starting);
});

test('the network drops while an online model is being asked: Bunny\'s own model answers instead', async ({ page, request }) => {
  await connectAnthropic(page);
  await download(request, MINISTRAL);
  await open(page);
  const asked = [];
  await page.route('**/api/sessions/*/messages', async (route) => {
    asked.push(route.request().postDataJSON().providerId);
    if (asked.length > 1) return route.continue();
    await route.fetch(); // the server saves the turn
    await goOffline(page, request);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'event: error\ndata: {"code":"network","message":"Cannot reach the provider.","scope":"provider"}\n\n' });
  });
  await say(page, 'hello there');
  await expect.poll(() => asked.join(' ')).toBe('anthropic bunny-local');
  await expect(page.locator('#queued-msg')).toHaveCount(0);
  await expect(page.locator('.offline-line')).toHaveCount(0);
  await expect(page.locator('#error')).toHaveText('');
});

test('offline, a third party\'s model is not picked for the person', async ({ page, request }) => {
  await connectAnthropic(page);
  await download(request, MINISTRAL);
  await page.route(/\/api\/models$/, async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: real.map((m) => (m.id === MINISTRAL ? { ...m, uncensored: true } : m)) });
  });
  await open(page);
  const asked = await askedModels(page);
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect(page.locator('#queued-msg .body')).toHaveText('hello offline');
  expect(asked).toEqual([]);
});

const CHOOSE = 'You are offline. Choose an offline model on this PC to get an answer now, or I will send this when the network is back.';

test('offline, only a model Bunny never picks by itself: the line says to choose one, and choosing it sends the message', async ({ page, request }) => {
  await withOwnFile(page, request);
  const asked = await askedModels(page);
  await goOffline(page, request);
  await say(page, 'hello offline');
  await expect(page.locator('.offline-line')).toHaveText(CHOOSE);
  expect(asked).toEqual([]);
  await choose(page, 'My own file');
  await expect.poll(() => asked[0]).toBe('bunny-local/own:abc');
});

/** Another app on this PC with these models; each reply names the model that was asked. */
async function localApp(request) {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [] })); } // in test mode the app lists its own names
      if (!req.url.endsWith('/chat/completions')) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `reply from ${JSON.parse(body).model}` } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const added = await request.post('/api/providers/custom', { data: { name: 'Local box', baseUrl: `http://127.0.0.1:${server.address().port}/v1` } });
  expect(added.ok()).toBeTruthy();
  const { id } = await added.json();
  return async () => { await request.delete(`/api/providers/${id}`); server.closeAllConnections?.(); await new Promise((r) => server.close(r)); };
}

test('offline, the chosen model of another local app is the one that answers', async ({ page, request }) => {
  const close = await localApp(request);
  try {
    await open(page);
    await choose(page, 'Bunny Small');
    await goOffline(page, request);
    await say(page, 'hello offline');
    await expect(page.locator('.msg.assistant .body').last()).toContainText('reply from offline/bunny-small');
  } finally { await close(); }
});

test('offline, an uncensored model of another local app is not picked for the person, and is used when chosen', async ({ page, request }) => {
  const close = await localApp(request);
  await page.route(/\/api\/models$/, async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: real.map((m) => (m.id.startsWith('offline/') ? { ...m, displayName: `${m.displayName} abliterated` } : m)) });
  });
  try {
    await open(page);
    await goOffline(page, request);
    await say(page, 'hello offline');
    await expect(page.locator('.offline-line')).toHaveText(CHOOSE);
    await choose(page, 'Bunny Small');
    await expect(page.locator('.msg.assistant .body').last()).toContainText('reply from offline/bunny-small');
    await expect(page.locator('#queued-msg')).toHaveCount(0);
  } finally { await close(); }
});

const STOPPED = 'You are offline, so this reply stopped here. What was already done is kept. Send "continue" when the network is back to carry on.';

/** A reply that runs one step and then loses its connection. */
const stepThenDrop = `event: tool\ndata: {"tool":"Write notes.txt","status":"done"}\n\nevent: delta\ndata: {"text":"I wrote it."}\n\nevent: error\ndata: {"code":"network","message":"Cannot reach the provider.","scope":"provider"}\n\n`;

test('the network drops after a step has run: no model on this PC takes over, so the step is not done twice', async ({ page, request }) => {
  await connectAnthropic(page);
  await download(request, MINISTRAL);
  await open(page);
  const asked = [];
  await page.route('**/api/sessions/*/messages', async (route) => {
    asked.push(route.request().postDataJSON().providerId);
    if (asked.length > 1) return route.continue();
    await route.fetch(); // the server saves the turn
    await goOffline(page, request);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: stepThenDrop });
  });
  await say(page, 'write my notes');
  await expect(page.locator('.offline-line')).toHaveText(STOPPED);
  await expect(page.locator('#queued-msg')).toHaveCount(0);
  await choose(page, 'Ministral 3 3B'); // choosing a model on this PC does not run the turn again either
  await page.waitForTimeout(1000);
  expect(asked).toEqual(['anthropic']);
});

test('offline, a model on this PC that fails after a step is not followed by another', async ({ page, request }) => {
  await connectAnthropic(page);
  await download(request, MINISTRAL, QWEN);
  await open(page);
  const asked = [];
  await page.route('**/api/sessions/*/messages', async (route) => {
    asked.push(route.request().postDataJSON().model);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: stepThenDrop });
  });
  await goOffline(page, request);
  await say(page, 'write my notes');
  await expect(page.locator('.offline-line')).toBeVisible();
  await page.waitForTimeout(1000);
  expect(asked).toHaveLength(1);
});

/** A stand-in model that appends to a file, says a few words and then: drops the connection (`drop`), or goes on slowly. */
async function steppingApp(request, drop) {
  let release; let reached;
  const waiting = new Promise((r) => { release = r; });
  const midReply = new Promise((r) => { reached = r; });
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (!req.url.endsWith('/chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[]}'); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const frame = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
      if (!JSON.parse(raw).messages.some((m) => m.role === 'tool')) return res.end(`${frame({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'append_file', arguments: '{"path":"list.txt","text":"carrots"}' } }] })}data: [DONE]\n\n`);
      res.write(frame({ content: 'Added them. ' }));
      reached();
      if (!drop) return undefined;
      await waiting; // until the test has taken the network away
      return res.destroy();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const added = await request.post('/api/providers/custom', { data: { name: 'Local box', baseUrl: `http://127.0.0.1:${server.address().port}/v1` } });
  expect(added.ok()).toBeTruthy();
  const { id } = await added.json();
  return { midReply, release, close: async () => { await request.delete(`/api/providers/${id}`); server.closeAllConnections?.(); await new Promise((r) => server.close(r)); } };
}

/** A chat in a folder of its own, in Auto, on the stand-in's model, which has just run its step. */
async function stepped(page, request, app) {
  const dir = mkdtempSync(join(tmpdir(), 'bunny-offline-step-'));
  writeFileSync(join(dir, 'list.txt'), 'milk\n');
  await open(page);
  await choose(page, 'Bunny Small');
  await page.locator('#folder-chip').click();
  await page.locator('input[aria-label="Folder path"]').fill(dir);
  await page.getByRole('button', { name: 'Use folder' }).click();
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/);
  await page.locator('#mode-button').click();
  await page.locator('#mode-menu button', { hasText: 'Auto' }).first().click();
  await say(page, 'add carrots to the list');
  await app.midReply;
  await expect(page.locator('#messages')).toContainText('Added them.');
  return dir;
}

test('the connection drops after a tool wrote a file: the reply ends in one line, not "You stopped" and not "Failed"; written once, no model takes over', async ({ page, request }) => {
  await download(request, MINISTRAL);
  const app = await steppingApp(request, true);
  try {
    const dir = await stepped(page, request, app);
    const posted = [];
    page.on('request', (r) => { if (r.method() === 'POST' && /\/messages$/.test(r.url())) posted.push(r.postDataJSON().providerId); });
    await goOffline(page, request);
    app.release();
    await expect(page.locator('.offline-line')).toHaveText(STOPPED);
    await expect(page.locator('#queued-msg')).toHaveCount(0);
    await expect(page.locator('.error-note')).toBeHidden(); // no "Failed" beside the line
    await expect(page.locator('.stopped-report')).toContainText('The connection dropped after one step.');
    await expect(page.locator('.stopped-report')).toContainText('Done:');
    await expect(page.locator('#messages')).not.toContainText('You stopped Bunny');
    await expect(page.locator('#error')).toHaveText('');
    await request.put('/api/network', { data: { offline: false } });
    await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); window.dispatchEvent(new Event('online')); });
    await page.waitForTimeout(2000); // nothing waits, so nothing is sent again when the network returns
    expect(posted).toEqual([]);
    expect(readFileSync(join(dir, 'list.txt'), 'utf8').match(/carrots/g)).toEqual(['carrots']);
    await page.reload(); // what the saved chat says is the same after a reload
    await expect(page.locator('.stopped-report')).toContainText('The connection dropped after one step.');
    await expect(page.locator('#messages')).not.toContainText('You stopped Bunny');
  } finally { await app.close(); }
});

test('a real Stop after a step still says the person stopped', async ({ page, request }) => {
  const app = await steppingApp(request, false);
  try {
    await stepped(page, request, app);
    await page.locator('#stop').click();
    await expect(page.locator('.stopped-report')).toContainText('You stopped Bunny after one step.');
  } finally { await app.close(); }
});

for (const scheme of ['light', 'dark']) {
  for (const width of [1200, 390]) {
    test(`a new chat's waiting message is not under the peeking bunny, which comes back after Cancel: ${width} px, ${scheme}`, async ({ page, request }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 800 });
      await connectAnthropic(page);
      await open(page);
      const bunny = page.locator('.peek-anchor svg');
      await expect(bunny).toBeVisible();
      await goOffline(page, request);
      await say(page, 'send this later');
      await expect(page.locator('#queued-msg')).toBeVisible();
      await expect(bunny).toBeHidden();
      if (process.env.PEEK_SHOTS) await page.screenshot({ path: `${process.env.PEEK_SHOTS}/waiting-${width}-${scheme}.png` });
      await page.locator('#queued-msg').getByRole('button', { name: 'Cancel' }).click();
      await expect(bunny).toBeVisible();
      // the notice that follows is read whole: no part of its words is under the bunny
      await expect(page.locator('#status')).toContainText('Cancelled: the waiting message was not sent.');
      const note = width <= 700 ? '#status-line' : '#status';
      const under = await page.evaluate((note) => {
        const range = document.createRange(); range.selectNodeContents(document.querySelector(note));
        const b = document.querySelector('.peek-anchor svg').getBoundingClientRect();
        return [...range.getClientRects()].some((r) => r.width && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom);
      }, note);
      expect(under).toBe(false);
      if (process.env.PEEK_SHOTS) await page.screenshot({ path: `${process.env.PEEK_SHOTS}/cancelled-${width}-${scheme}.png` });
    });
  }
}

test('after the waiting message is sent the chat has it, and a new chat has the bunny again', async ({ page, request }) => {
  await connectAnthropic(page);
  await open(page);
  await goOffline(page, request);
  await say(page, 'send this later');
  await expect(page.locator('.peek-anchor svg')).toBeHidden();
  await request.put('/api/network', { data: { offline: false } });
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); window.dispatchEvent(new Event('online')); });
  await expect(page.locator('.msg.assistant .body').last()).not.toHaveText('', { timeout: 15_000 });
  await expect(page.locator('#queued-msg')).toHaveCount(0);
  await page.goto('/');
  await expect(page.locator('.peek-anchor svg')).toBeVisible();
});

test('a real Stop followed by a summary still says the person stopped', async ({ page, request }) => {
  const app = await steppingApp(request, false);
  try {
    await stepped(page, request, app);
    await page.locator('#stop').click();
    await expect(page.locator('.stopped-report')).toContainText('You stopped Bunny after one step.');
    // the saved chat gets a summary after the stopped reply, as compacting it does
    await page.route(/\/api\/sessions\/[^/?]+(\?[^/]*)?$/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const real = await (await route.fetch()).json();
      return route.fulfill({ json: { ...real, messages: [...real.messages, { id: 'sum-1', role: 'assistant', kind: 'summary', content: 'A short summary.' }] } });
    });
    await page.reload();
    await expect(page.locator('#messages')).toContainText('A short summary.');
    await expect(page.locator('.stopped-report')).toContainText('You stopped Bunny after one step.');
  } finally { await app.close(); }
});

const READING = 'Reading your message. On this PC that can take a few minutes.';

/** A chat on Bunny's own model whose reply the test sends piece by piece: window.__send(event, data), window.__end(). */
async function heldReply(page, request, runner = { ready: true }) {
  await download(request, MINISTRAL);
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (url, init = {}) => {
      if (init.method !== 'POST' || !/\/api\/sessions\/[^/]+\/messages$/.test(String(url))) return real(url, init);
      return Promise.resolve(new Response(new ReadableStream({
        start(c) {
          window.__send = (event, data) => c.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          window.__end = () => c.close();
          init.signal?.addEventListener('abort', () => c.error(new DOMException('Aborted', 'AbortError')));
        },
      }), { headers: { 'content-type': 'text/event-stream' } }));
    };
  });
  await page.route(/\/api\/local-models$/, async (route) => {
    const json = await (await route.fetch()).json();
    return route.fulfill({ json: { ...json, running: runner.ready ? { id: MINISTRAL } : null } });
  });
  await page.clock.install();
  await open(page);
  await page.clock.runFor(1000);
  await choose(page, 'Ministral 3 3B');
  await say(page, 'a long question');
  await expect(page.locator('#stop')).toBeVisible();
}

const line = (page) => page.locator('.bunny-working .bunny-word');

test('Bunny\'s model that has sent nothing for 15 s is said to be reading, until its first word', async ({ page, request }) => {
  await heldReply(page, request);
  await page.clock.runFor(10_000);
  await expect(line(page)).not.toHaveText(READING);
  await page.clock.runFor(6000);
  await expect(line(page)).toHaveText(READING);
  await page.clock.runFor(30_000); // it stays: no "Hmph" in its place
  await expect(line(page)).toHaveText(READING);
  await page.evaluate(() => window.__send('delta', { text: 'here at last' }));
  await page.clock.runFor(1000);
  await expect(line(page)).not.toHaveText(READING);
  await expect(page.locator('.msg.assistant .body').last()).toContainText('here at last');
  await page.evaluate(() => { window.__send('done', {}); window.__end(); });
});

test('the reading line goes with a Stop, and with an error', async ({ page, request }) => {
  await heldReply(page, request);
  await page.clock.runFor(16_000);
  await expect(line(page)).toHaveText(READING);
  await page.locator('#stop').click();
  await expect(page.getByText(READING)).toHaveCount(0);
  await say(page, 'once more');
  await page.clock.runFor(16_000);
  await expect(line(page)).toHaveText(READING);
  await page.evaluate(() => { window.__send('error', { message: 'The model program stopped.' }); window.__end(); });
  await expect(page.getByText(READING)).toHaveCount(0);
});

test('while a card waits for the person the line does not say the model is reading', async ({ page, request }) => {
  await heldReply(page, request);
  await page.evaluate(() => window.__send('permission', { id: 'p1', tool: 'write_file', title: 'Write note.txt', detail: 'note.txt' }));
  await expect(page.locator('#messages')).toContainText('Allow');
  await page.clock.runFor(20_000);
  await page.waitForTimeout(800); // the runner is asked over the real clock
  await expect(page.getByText(READING)).toHaveCount(0);
});

test('a question to the person or a capability card stops the reading notice too', async ({ page, request }) => {
  await heldReply(page, request);
  await page.evaluate(() => window.__send('question', { id: 'q1', question: 'Which one?', options: [{ label: 'A' }, { label: 'B' }] }));
  await page.clock.runFor(20_000);
  await page.waitForTimeout(800); // the runner is asked over the real clock
  await expect(page.getByText(READING)).toHaveCount(0);
});

test('while the model is still being started the line does not say it is reading', async ({ page, request }) => {
  const runner = { ready: false };
  await heldReply(page, request, runner);
  await page.clock.runFor(20_000);
  await expect(line(page)).not.toHaveText(READING);
  runner.ready = true;
  await page.clock.runFor(5000);
  await expect(line(page)).toHaveText(READING);
});

for (const scheme of ['light', 'dark']) {
  for (const width of [1200, 390]) {
    test(`the reading line is whole: ${width} px, ${scheme}`, async ({ page, request }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 800 });
      await heldReply(page, request);
      await page.clock.runFor(16_000);
      await expect(line(page)).toHaveText(READING);
      await page.clock.runFor(1000);
      expect(await line(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
      if (process.env.PEEK_SHOTS) await page.waitForTimeout(600); // the new words fade in
      if (process.env.PEEK_SHOTS) await page.screenshot({ path: `${process.env.PEEK_SHOTS}/reading-${width}-${scheme}.png` });
    });
  }
}

test('an online model that says nothing is not said to be reading on this PC', async ({ page, request }) => {
  await connectAnthropic(page);
  await page.clock.install();
  await open(page);
  await page.route(/\/api\/sessions\/[^/]+\/messages$/, () => {}); // held for good
  await say(page, 'a long question');
  await expect(page.locator('#stop')).toBeVisible();
  await page.clock.runFor(20_000);
  await expect(page.getByText(READING)).toHaveCount(0);
});

// A chat whose chosen model runs on this PC never sends its message elsewhere by itself, whatever "Use another model when mine is busy" says.
for (const [what, status, code] of [['refuses it', 400, 'local.refused'], ['fails in any other way', 502, 'provider.error']]) {
  test(`online, a model on this PC that ${what} is not followed by any other model; the reason is shown`, async ({ page, request }) => {
    await connectAnthropic(page);
    await download(request, MINISTRAL, QWEN);
    await open(page);
    await choose(page, 'Ministral 3 3B');
    const asked = [];
    await page.route(/\/api\/sessions\/[^/]+\/messages$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const body = route.request().postDataJSON();
      asked.push(`${body.providerId}/${body.model}`);
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code, message: 'The model on this PC refused this message.' }) });
    });
    await say(page, 'something private');
    await expect(page.locator('#error')).toContainText('refused this message');
    await expect(page.locator('#picker-button')).toBeEnabled(); // another model can be chosen
    expect(asked).toEqual([`bunny-local/${MINISTRAL}`]);
  });
}

test('online, an ordinary chat never falls over to a model that only makes speech, pictures or video', async ({ page }) => {
  await connectAnthropic(page);
  const MAKERS = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts', 'gpt-4o-mini-tts', 'gpt-image-1', 'gemini-3-pro-image-preview'];
  let chosen;
  await page.route(/\/api\/models$/, async (route) => {
    const real = await (await route.fetch()).json(); // a provider that lists no output kinds, as Google's and OpenAI's own lists do
    chosen = real[0];
    await route.fulfill({ json: [chosen, ...MAKERS.map((id) => ({ providerId: chosen.providerId, providerName: chosen.providerName, id, displayName: id, contextLength: null }))] });
  });
  await open(page);
  const asked = [];
  await page.route(/\/api\/sessions\/[^/]+\/messages$/, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON();
    asked.push(body.model);
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'provider.busy', message: 'Busy.' }) });
  });
  await say(page, 'hello there');
  await expect(page.locator('#error')).not.toBeEmpty();
  expect(asked).toEqual([chosen.id]);
});

test('the waiting line names a file of the person\'s own by its name, not its id', async ({ page }) => {
  await connectAnthropic(page);
  await page.route(/\/api\/models$/, async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: [...real, { providerId: 'bunny-local', providerName: 'Bunny local', id: 'own:f47cfb91523450c0', displayName: 'My Small File', contextLength: 16384 }] });
  });
  await page.clock.install();
  await open(page);
  await choose(page, 'My Small File');
  let let_go;
  const held = new Promise((r) => { let_go = r; });
  await page.route(/\/api\/sessions\/[^/]+\/messages$/, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await held;
    await route.abort();
  });
  await say(page, 'hello there');
  await expect(page.locator('.bunny-working')).toBeVisible();
  await page.clock.runFor(31_000);
  await expect(page.locator('.bunny-working')).toContainText('waiting for My Small File');
  await expect(page.locator('.bunny-working')).not.toContainText('own:');
  let_go();
});

for (const [how, offlineFirst, code] of [['offline', true, 'attachment.tooLarge'], ['with the network gone under the send', false, 'attachment.tooLarge'], ['offline with a model the server turns down', true, 'model.choose']]) {
  test(`${how}, a file Bunny refuses is not sent on without it to another model`, async ({ page, request }) => {
    await connectAnthropic(page);
    await download(request, MINISTRAL, QWEN);
    await open(page);
    let posts = 0;
    await page.route(/\/api\/sessions\/[^/]+\/messages$/, (route) => { posts += 1; return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code, message: 'big.txt is too large.' }) }); });
    if (offlineFirst) await goOffline(page, request);
    else await request.put('/api/network', { data: { offline: true } });
    await page.locator('#file-input').setInputFiles({ name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await expect(page.locator('#pending-files')).toContainText('big.txt'); // the page reads the file after the pick returns
    await say(page, 'read this');
    await expect(page.locator('#error')).toContainText('big.txt is too large.');
    await expect(page.locator('#input')).toHaveValue('read this');
    await expect(page.locator('#pending-files')).toContainText('big.txt');
    await page.waitForTimeout(1000);
    expect(posts).toBe(1);
  });
}
