import { createServer } from 'node:http';
import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// The line between the page and Bunny's own server breaks: a posted message is never sent again by itself, to any model. Invented profile.
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

/** A model server with three models: it waits `ms`, then says its words. `hold` says them and never ends. */
async function scripted({ ms = 0, hold = false } = {}) {
  const asked = [];
  const open = new Set();
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'bunny-code' }, { id: 'bunny-large' }, { id: 'bunny-small' }] })); }
      asked.push(JSON.parse(raw || '{}'));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      open.add(res);
      await new Promise((r) => setTimeout(r, ms));
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'The whole answer.' }, finish_reason: hold ? null : 'stop' }] })}\n\n`);
      if (!hold) res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => { for (const res of open) res.destroy(); server.closeAllConnections?.(); server.close(r); }) };
}

async function ready(page, request, options) {
  await resetProfile(request);
  model = await scripted(options);
  await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: model.url } });
  // counts the page's sends, and can break the next one's answer: 'keep' leaves the server still answering, 'close' hangs up on it
  await page.addInitScript(() => {
    const real = window.fetch;
    window.posts = 0;
    window.fetch = async (url, options) => {
      if (options?.method !== 'POST' || !/\/messages$/.test(String(url?.url ?? url))) return real(url, options);
      window.posts += 1;
      const how = window.breakNext;
      window.breakNext = null;
      const res = await real(url, options);
      if (!how) return res;
      const reader = res.body.getReader();
      if (how === 'keep') (async () => { while (!(await reader.read()).done) { /* the server goes on */ } })().catch(() => {});
      else { await reader.read(); await new Promise((r) => setTimeout(r, 500)); await reader.cancel(); }
      return new Response(new ReadableStream({ start(c) { c.error(new TypeError('network error')); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };
  });
  await page.goto('/');
  await expect(page.locator('#picker-button')).toContainText('Best pick');
}
const send = async (page, text) => { await page.locator('#input').fill(text); await page.locator('#input').press('Enter'); };
const posts = (page) => page.evaluate(() => window.posts);
const busy = { status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'chat.busy', message: 'Bunny is still answering in this chat.' }) };

test('a break while the server is still answering: it is waited for, and nothing is sent again', async ({ page, request }) => {
  await ready(page, request, { ms: 3000 });
  await page.evaluate(() => { window.breakNext = 'keep'; });
  await send(page, 'a question');
  await expect(page.locator('#broken-line')).toContainText('still answering');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  await expect(page.locator('#broken-line')).toHaveCount(0);
  await expect(page.locator('#input')).toHaveValue('');
  await expect(page.locator('#messages .msg.user')).toHaveCount(1);
  expect(await posts(page)).toBe(1);
  expect(model.asked.length).toBe(1);
});

test('a break that ended the reply on the server: what was written is shown with the way to carry on, and nothing is started', async ({ page, request }) => {
  await ready(page, request, { hold: true });
  await page.evaluate(() => { window.breakNext = 'close'; });
  await send(page, 'a question');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  await expect(page.locator('#messages')).toContainText('Send "continue"');
  await page.waitForTimeout(1000);
  expect(await posts(page)).toBe(1);
  expect(model.asked.length).toBe(1);
});

test('a message that never reached Bunny goes back into the box, once Bunny answers again', async ({ page, request }) => {
  await ready(page, request, {});
  let down = true;
  await page.route(/\/api\/sessions\/[a-f0-9-]{36}(\/messages)?$/, (route) => (down ? route.abort() : route.continue()));
  await send(page, 'never arrived');
  await expect(page.locator('#broken-line')).toContainText('Bunny can’t be reached');
  down = false;
  await expect(page.locator('#error')).toContainText('Not sent');
  await expect(page.locator('#input')).toHaveValue('never arrived');
  await expect(page.locator('#messages .msg.user')).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(await posts(page)).toBe(1);
  expect(model.asked.length).toBe(0);
});

test('a part of a reply the page cannot show is skipped with one notice, and the message is not sent again', async ({ page, request }) => {
  await ready(page, request, {});
  const body = 'event: tool\ndata: null\n\nevent: tool\ndata: null\n\nevent: delta\ndata: {"text":"Still here."}\n\nevent: done\ndata: {}\n\n';
  await page.route('**/messages', (route) => route.fulfill({ status: 200, contentType: 'text/event-stream', body }));
  await send(page, 'a question');
  await expect(page.locator('#error')).toContainText('could not be shown'); // in the notice line: a long sentence for a toast
  await page.waitForTimeout(1000);
  expect(await posts(page)).toBe(1);
  await expect(page.locator('.toast', { hasText: 'could not be shown' })).toHaveCount(0);
});

test('a refused second try of a message the chat already holds does not put it back in the box', async ({ page, request }) => {
  await ready(page, request, {});
  let tries = 0; // the first try reaches the server, which keeps the message, and a provider's fault is reported; the second is refused
  await page.route('**/messages', async (route) => {
    tries += 1;
    if (tries > 1) return route.fulfill(busy);
    await route.fetch();
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'event: error\ndata: {"code":"chat.failed","message":"The model is busy.","reason":"rate-limit"}\n\n' });
  });
  await send(page, 'already held');
  await expect(page.locator('#error')).toHaveText('Bunny is still answering in this chat.');
  expect(tries).toBe(2);
  await expect(page.locator('#input')).toHaveValue('');
  await expect(page.locator('#messages .msg.user')).toHaveCount(1);
});

test('a message that never arrived is still in the box after the page is loaded again', async ({ page, request }) => {
  await ready(page, request, {});
  await page.route(/\/api\/sessions\/[a-f0-9-]{36}\/messages$/, (route) => route.abort());
  await page.route(/\/api\/sessions\/[a-f0-9-]{36}$/, (route) => route.abort());
  await send(page, 'kept over a reload');
  await expect(page.locator('#broken-line')).toContainText('Bunny can’t be reached');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.reload();
  await expect(page.locator('#input')).toHaveValue('kept over a reload');
  await expect(page.locator('#error')).toContainText('Not sent');
  expect(model.asked.length).toBe(0);
});

/** A model that says some words; asked to "make" it first waits, then takes a step, then finishes; `slow` words wait to be let go. */
async function stepping() {
  const asked = [];
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const frame = (delta, finish = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'bunny-code' }, { id: 'bunny-large' }] })); }
      const body = JSON.parse(raw || '{}');
      asked.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const last = body.messages?.at(-1);
      const words = String(last?.content ?? '');
      if (words.includes('make') && last.role === 'user') {
        await new Promise((r) => setTimeout(r, 1500));
        res.write(frame({ tool_calls: [{ index: 0, id: `call_${asked.length}`, function: { name: 'create_artifact', arguments: JSON.stringify({ title: 'Carrot page', kind: 'html', content: '<h1>Carrots</h1>' }) } }] }));
      } else {
        if (words.includes('slow')) await held;
        res.write(frame({ content: last?.role === 'tool' ? 'The page is made.' : `Answer to: ${words}` }, 'stop'));
      }
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { asked, release: () => release(), url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => { release(); server.closeAllConnections?.(); server.close(r); }) };
}
async function readyStepping(page, request) {
  await resetProfile(request);
  model = await stepping();
  await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: model.url } });
  await page.goto('/');
  await expect(page.locator('#picker-button')).toContainText('Best pick');
  const counted = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/messages$/.test(r.url())) counted.push(r.url()); });
  return counted;
}

test('/help typed during a reply that then takes a step: the message is not sent again', async ({ page, request }) => {
  const counted = await readyStepping(page, request);
  await send(page, 'make a page');
  await expect(page.locator('#stop')).toBeVisible();
  await send(page, '/help');
  await expect(page.locator('#messages')).toContainText('The page is made.');
  await page.waitForTimeout(1500);
  expect(counted.length).toBe(1);
});

test('the reply before a waiting message keeps its words and steps while that message is answered', async ({ page, request }) => {
  const counted = await readyStepping(page, request);
  await page.route(/\/api\/sessions\/[a-f0-9-]{36}$/, async (route) => { await new Promise((r) => setTimeout(r, 700)); await route.continue(); }); // the read-back takes a while
  await send(page, 'make a page');
  await expect(page.locator('#stop')).toBeVisible();
  await send(page, 'then a slow one');
  await expect.poll(() => counted.length).toBe(2);
  await page.waitForTimeout(1500);
  await expect(page.locator('#messages')).toContainText('The page is made.');
  await expect(page.locator('#messages')).toContainText('Make artifact');
  model.release();
  await expect(page.locator('#messages')).toContainText('Answer to: then a slow one');
  expect(counted.length).toBe(2);
});

test('the same words sent twice on purpose stay two messages', async ({ page, request }) => {
  const counted = await readyStepping(page, request);
  await send(page, 'slow go on');
  await expect(page.locator('#stop')).toBeVisible();
  await send(page, 'slow go on');
  model.release();
  await expect.poll(() => counted.length).toBe(2);
  await expect(page.locator('#messages .msg.user')).toHaveCount(2);
  await expect(page.locator('#input')).toHaveValue('');
});

test('words refused a second time are kept when only an earlier message said the same', async ({ page, request }) => {
  await ready(page, request, {});
  await send(page, 'go on');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  let tries = 0; // a provider's fault is reported for a try the chat never saved; the next try is refused
  await page.route('**/messages', (route) => (++tries > 1 ? route.fulfill(busy) : route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'event: error\ndata: {"code":"chat.failed","message":"The model is busy.","reason":"rate-limit"}\n\n' })));
  await send(page, 'go on');
  await expect(page.locator('#error')).toContainText('Not sent');
  await expect(page.locator('#input')).toHaveValue('go on');
});

test('the files of a refused message stay with their chat when it is left and opened again', async ({ page, request }) => {
  await ready(page, request, {});
  await send(page, 'an earlier message'); // a chat with something in it is listed in the sidebar
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  await page.route('**/messages', (route) => route.fulfill(busy));
  await page.locator('#file-input').setInputFiles({ name: 'kept.txt', mimeType: 'text/plain', buffer: Buffer.from('one') });
  await expect(page.locator('#pending-files')).toContainText('kept.txt'); // the page reads the file after the pick returns
  await send(page, 'with a file');
  await expect(page.locator('#pending-files')).toContainText('kept.txt');
  const chat = new URL(page.url()).searchParams.get('s');
  await page.locator('#new-chat').click();
  await expect(page.locator('#pending-files')).toBeHidden();
  await page.locator(`a[href$="${chat}"]`).first().click();
  await expect(page.locator('#pending-files')).toContainText('kept.txt');
  await expect(page.locator('#input')).toHaveValue('with a file');
});

test('Stop while Bunny cannot be reached ends the wait and gives the words back', async ({ page, request }) => {
  await ready(page, request, {});
  await page.route(/\/api\/sessions\/[a-f0-9-]{36}(\/messages|\/stop)?$/, (route) => route.abort());
  await send(page, 'stop waiting');
  await expect(page.locator('#broken-line')).toContainText('Bunny can’t be reached');
  await page.locator('#stop').click();
  await expect(page.locator('#broken-line')).toHaveCount(0, { timeout: 1500 });
  await expect(page.locator('#input')).toHaveValue('stop waiting');
});

/** From now on, reading a chat back takes `ms` (opening one, with ?seen=1, is not slowed). */
const slowReadBack = (page, ms) => page.route(/\/api\/sessions\/[a-f0-9-]{36}$/, async (route) => { await new Promise((r) => setTimeout(r, ms)); await route.continue().catch(() => {}); });

test('Enter while the last reply is still being read back: the message waits, with no Stop to press, and is sent once', async ({ page, request }) => {
  const counted = await readyStepping(page, request);
  await slowReadBack(page, 2000);
  await send(page, 'first');
  await expect(page.locator('#messages')).toContainText('Answer to: first');
  await send(page, 'second');
  await expect(page.locator('#wait-line')).toContainText('second');
  await expect(page.locator('#stop')).toBeHidden();
  expect(counted.length).toBe(1);
  await expect(page.locator('#messages')).toContainText('Answer to: second');
  expect(counted.length).toBe(2);
});

test('leaving the chat while the last reply is being read back: the waiting message stays with it, and the other chat is not painted over', async ({ page, request }) => {
  const counted = await readyStepping(page, request);
  await send(page, 'in the other chat');
  await expect(page.locator('#messages')).toContainText('Answer to: in the other chat');
  const other = new URL(page.url()).searchParams.get('s');
  await page.locator('#new-chat').click();
  await slowReadBack(page, 2000);
  await send(page, 'here');
  await expect(page.locator('#messages')).toContainText('Answer to: here');
  const here = new URL(page.url()).searchParams.get('s');
  await send(page, 'still waiting');
  await expect(page.locator('#wait-line')).toContainText('still waiting');
  await page.locator(`a[href$="${other}"]`).first().click();
  await expect(page.locator('#messages')).toContainText('Answer to: in the other chat');
  await page.waitForTimeout(3000);
  await expect(page.locator('#messages')).not.toContainText('Answer to: here');
  await expect(page.locator('#input')).toHaveValue('');
  expect(counted.length).toBe(2);
  await page.locator(`a[href$="${here}"]`).first().click();
  await expect(page.locator('#input')).toHaveValue('still waiting');
});

for (const command of ['/new', '/clear']) test(`${command} while Bunny cannot be reached: words and files that never arrived wait in their chat`, async ({ page, request }) => {
  await ready(page, request, {});
  await send(page, 'an earlier message');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  await expect(page.locator('#stop')).toBeHidden(); // the reply has ended: sent before that, the next message would wait in line
  const chat = new URL(page.url()).searchParams.get('s');
  const gone = /\/api\/sessions\/[a-f0-9-]{36}(\/messages|\/stop)?$/;
  await page.route(gone, (route) => route.abort());
  await page.locator('#file-input').setInputFiles({ name: 'kept.txt', mimeType: 'text/plain', buffer: Buffer.from('one') });
  await expect(page.locator('#pending-files')).toContainText('kept.txt'); // the page reads the file after the pick returns
  await send(page, 'never arrived');
  await expect(page.locator('#broken-line')).toContainText('Bunny can’t be reached');
  await send(page, command);
  await expect(page.locator('#stop')).toBeHidden({ timeout: 2000 });
  await expect(page.locator('#input')).toHaveValue('');
  await expect(page.locator('#pending-files')).toBeHidden();
  await page.unroute(gone);
  await page.locator(`a[href$="${chat}"]`).first().click();
  await expect(page.locator('#input')).toHaveValue('never arrived');
  await expect(page.locator('#pending-files')).toContainText('kept.txt');
});

test('Try again that never reaches Bunny says the connection was lost', async ({ page, request }) => {
  await ready(page, request, {});
  // the reply is read back from Bunny once it is over: waited for, or that read lands on the stand-in answer below and takes the reply (and its Retry) off the page (the gate, 2026-12-31)
  const readBack = page.waitForResponse((r) => r.request().method() === 'GET' && /\/api\/sessions\/[a-f0-9-]{36}$/.test(r.url()));
  await send(page, 'a question');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  await readBack;
  await expect(page.locator('#stop')).toBeHidden();
  await page.route('**/messages', (route) => route.abort());
  await page.route(/\/api\/sessions\/[a-f0-9-]{36}$/, async (route) => { const res = await route.fetch(); const body = await res.json(); body.messages = body.messages.filter((m) => m.role === 'user'); await route.fulfill({ response: res, json: body }); }); // as Bunny holds it once the old reply is dropped
  await page.locator('#messages .msg.assistant').getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('#error')).not.toHaveText('');
});

/** A send whose reply is written by the test: window.push(event, data) adds to it, and it stays open until Stop. */
const heldReply = (page) => page.addInitScript(() => {
  const real = window.fetch;
  window.sends = 0;
  window.fetch = async (url, options = {}) => {
    if (options.method !== 'POST' || !/\/messages$/.test(String(url))) return real(url, options);
    window.sends += 1;
    const text = new TextEncoder();
    return new Response(new ReadableStream({
      start(body) {
        window.push = (event, data) => body.enqueue(text.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        options.signal?.addEventListener('abort', () => body.error(new DOMException('aborted', 'AbortError')));
      },
    }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
});

for (const [event, data] of [['permission', { id: 'p1', title: 'Run a command', detail: 'dir' }], ['question', { id: 'q1', question: 'Which one?', options: ['a', 'b'] }], ['capability', { id: 'c1', capability: 'code_mode', title: 'Work in a folder', detail: '' }]]) {
  test(`a ${event} card that comes after /clear cannot be shown: the notice stays until Stop`, async ({ page, request }) => {
    await heldReply(page);
    await ready(page, request, {});
    await send(page, 'do something');
    await expect(page.locator('#stop')).toBeVisible();
    await send(page, '/clear');
    await page.evaluate(([e, d]) => window.push(e, d), [event, data]);
    await expect(page.locator('#error')).toContainText('Bunny is asking something');
    await expect(page.locator('.live-permission')).toHaveCount(0);
    await send(page, 'typed while it waits'); // it waits in line; the notice is still wanted
    await page.locator('#error').click(); // a click does not dismiss it: Bunny is still waiting
    await page.waitForTimeout(14_000); // longer than an ordinary notice lasts (12 s)
    await expect(page.locator('#error')).toContainText('Bunny is asking something', { timeout: 100 });
    await page.locator('#stop').click();
    await expect(page.locator('#error')).not.toContainText('Bunny is asking something');
    expect(await page.evaluate(() => window.sends)).toBe(1);
  });
}

test('/help during a reply: the reply keeps arriving and a card that follows can be answered', async ({ page, request }) => {
  await heldReply(page);
  await ready(page, request, {});
  await send(page, 'do something');
  await expect(page.locator('#stop')).toBeVisible();
  await page.evaluate(() => window.push('delta', { text: 'Before the list. ' }));
  await expect(page.locator('#messages')).toContainText('Before the list.');
  await send(page, '/help');
  await expect(page.locator('#messages')).toContainText('Commands');
  await page.evaluate(() => window.push('delta', { text: 'After the list.' }));
  await expect(page.locator('#messages')).toContainText('Before the list. After the list.');
  await expect(page.locator('#messages .msg.user')).toHaveCount(1);
  await page.evaluate(() => window.push('permission', { id: 'p1', title: 'Run a command', detail: 'dir' }));
  await expect(page.locator('.live-permission')).toBeVisible();
  await expect(page.locator('#error')).not.toContainText('Bunny is asking something');
  await send(page, '/help'); // a second repaint, with the card up
  await expect(page.locator('.live-permission')).toHaveCount(1);
});

test('a second waiting message that would take the line past 8 files stays in the box, and it is said', async ({ page, request }) => {
  await heldReply(page);
  await ready(page, request, {});
  const files = (from, count) => Array.from({ length: count }, (_, i) => ({ name: `note-${from + i}.txt`, mimeType: 'text/plain', buffer: Buffer.from('x') }));
  await send(page, 'do something');
  await expect(page.locator('#stop')).toBeVisible();
  await page.locator('#file-input').setInputFiles(files(1, 5));
  await expect(page.locator('#pending-files')).toContainText('note-5.txt'); // files are read before they are attached
  await send(page, 'first in line');
  await page.locator('#file-input').setInputFiles(files(6, 4));
  await expect(page.locator('#pending-files')).toContainText('note-9.txt');
  await send(page, 'second in line');
  await expect(page.locator('#error')).toContainText('Only the first 8 files');
  await expect(page.locator('#input')).toHaveValue('second in line');
  await expect(page.locator('#pending-files')).toContainText('note-9.txt');
  await expect(page.locator('#wait-line')).not.toContainText('second in line');
});

test('/help during Try again: the reply keeps arriving', async ({ page, request }) => {
  await ready(page, request, {});
  await send(page, 'a question');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  await page.evaluate(() => { // from here on the reply is written by the test
    const real = window.fetch;
    window.fetch = async (url, options = {}) => {
      if (options.method !== 'POST' || !/\/messages$/.test(String(url))) return real(url, options);
      const text = new TextEncoder();
      return new Response(new ReadableStream({ start(body) { window.push = (event, data) => body.enqueue(text.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };
  });
  await page.locator('#messages .msg.assistant').getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('#stop')).toBeVisible();
  await page.evaluate(() => window.push('delta', { text: 'Second try. ' }));
  await expect(page.locator('#messages')).toContainText('Second try.');
  await send(page, '/help');
  await page.evaluate(() => window.push('delta', { text: 'More of it.' }));
  await expect(page.locator('#messages')).toContainText('Second try. More of it.');
});

test('a file Bunny refuses: the words and the file come back, and nothing is sent again', async ({ page, request }) => {
  await ready(page, request, {});
  let posts = 0;
  await page.route('**/messages', (route) => { posts += 1; return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'attachment.tooLarge', message: 'big.txt is too large.' }) }); });
  await page.locator('#file-input').setInputFiles({ name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(page.locator('#pending-files')).toContainText('big.txt'); // the page reads the file after the pick returns
  await send(page, 'read this');
  await expect(page.locator('#error')).toContainText('big.txt is too large.');
  await expect(page.locator('#input')).toHaveValue('read this');
  await expect(page.locator('#pending-files')).toContainText('big.txt');
  expect(posts).toBe(1);
});

test('the "could not save" line stays under the reply after it ends, and goes with the next message', async ({ page, request }) => {
  await heldReply(page);
  await ready(page, request, {});
  await send(page, 'do something');
  await expect(page.locator('#stop')).toBeVisible();
  await page.evaluate(() => {
    window.push('delta', { text: 'Done it.' });
    window.push('notice', { kind: 'chat.notSaved', text: 'Bunny could not save part of this chat. Check that the disk has room.' });
    window.push('done', {});
  });
  await expect(page.locator('#not-saved')).toContainText('could not save part of this chat');
  await page.locator('#stop').click().catch(() => {}); // the test's stream stays open
  await expect(page.locator('#stop')).toBeHidden();
  await expect(page.locator('#not-saved')).toHaveCount(1);
  await expect(page.locator('.capability-card')).toHaveCount(0);
  await send(page, 'next');
  await expect(page.locator('#not-saved')).toHaveCount(0);
});

test('/help during Try again after a reply that ran steps: the steps are not doubled', async ({ page, request }) => {
  await readyStepping(page, request);
  await send(page, 'make a page');
  await expect(page.locator('#messages')).toContainText('The page is made.');
  await expect(page.locator('#stop')).toBeHidden();
  await page.evaluate(() => { // from here on the reply is written by the test
    const real = window.fetch;
    window.fetch = async (url, options = {}) => {
      if (options.method !== 'POST' || !/\/messages$/.test(String(url))) return real(url, options);
      const text = new TextEncoder();
      return new Response(new ReadableStream({ start(body) { window.push = (event, data) => body.enqueue(text.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };
  });
  await page.locator('#messages .msg.assistant').getByRole('button', { name: 'Retry' }).last().click();
  await expect(page.locator('#stop')).toBeVisible();
  await page.evaluate(() => window.push('delta', { text: 'Second try.' }));
  await expect(page.locator('#messages')).toContainText('Second try.');
  const groups = await page.locator('#messages .tool-group').count();
  const people = await page.locator('#messages .msg.user').count();
  await send(page, '/help');
  await expect(page.locator('#messages')).toContainText('Commands');
  await expect(page.locator('#messages .tool-group')).toHaveCount(groups);
  await expect(page.locator('#messages .msg.user')).toHaveCount(people);
  await expect(page.locator('#messages')).toContainText('Second try.');
});

for (const [code, message] of [['model.choose', 'Choose another model.'], ['model.notSelected', 'Choose a provider and model first'], ['provider.notConnected', 'That provider is not connected']]) {
  test(`refused with ${code} before anything is saved: the words and the file come back, and no other model is asked`, async ({ page, request }) => {
    await ready(page, request, {});
    let posts = 0;
    await page.route('**/messages', (route) => { posts += 1; return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code, message }) }); });
    await page.locator('#file-input').setInputFiles({ name: 'kept.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await expect(page.locator('#pending-files')).toContainText('kept.txt'); // the page reads the file after the pick returns
    await send(page, 'read this');
    await expect(page.locator('#error')).toContainText(message);
    await expect(page.locator('#input')).toHaveValue('read this');
    await expect(page.locator('#pending-files')).toContainText('kept.txt');
    await page.waitForTimeout(1000);
    expect(posts).toBe(1);
  });
}

test('Stop on a broken connection shows at once and settles soon after the reply has ended', async ({ page, request }) => {
  await ready(page, request, { hold: true });
  await page.evaluate(() => { window.breakNext = 'keep'; });
  await send(page, 'a question');
  await expect(page.locator('#broken-line')).toContainText('still answering');
  await page.waitForTimeout(6000); // the looks are seconds apart by now
  await page.locator('#stop').click();
  await expect(page.locator('#broken-line')).toHaveCount(0, { timeout: 2000 });
  await expect(page.locator('#messages')).toContainText('The whole answer.');
});

test('Stop on a broken connection, with a reply that will not end, says it is stopping and lets the person go', async ({ page, request }) => {
  await ready(page, request, { hold: true });
  await page.route(/\/api\/sessions\/[a-f0-9-]{36}\/stop$/, (route) => route.fulfill({ json: { stopped: true } })); // the reply goes on
  await page.evaluate(() => { window.breakNext = 'keep'; });
  await send(page, 'a question');
  await expect(page.locator('#broken-line')).toContainText('still answering');
  await page.locator('#stop').click();
  await expect(page.locator('#broken-line')).toContainText('Stopping', { timeout: 500 });
  await expect(page.locator('#broken-line')).toHaveCount(0, { timeout: 9000 });
  await expect(page.locator('#stop')).toBeHidden();
});
