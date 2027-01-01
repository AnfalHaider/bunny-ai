// 0.1.28: what is typed or attached and not yet sent is not lost, neither when the page loads itself again after "Bunny is not running" nor when a chat with a waiting message is left.
import { createServer } from 'node:http';
import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

/** A model server that says its words after `ms`; `endMs` later the reply ends. */
async function scripted({ ms = 0, endMs = 0 } = {}) {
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
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'The whole answer.' }, finish_reason: null }] })}\n\n`);
      await new Promise((r) => setTimeout(r, endMs));
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => { for (const res of open) res.destroy(); server.closeAllConnections?.(); server.close(r); }) };
}

async function ready(page, request, options) {
  await resetProfile(request);
  model = await scripted(options);
  await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: model.url } });
  await page.goto('/');
  await expect(page.locator('#picker-button')).toContainText('Best pick');
}
const send = async (page, text) => { await page.locator('#input').fill(text); await page.locator('#input').press('Enter'); };
const ended = async (page) => { await expect(page.locator('#messages')).toContainText('The whole answer.'); await expect(page.locator('#stop')).toBeHidden(); };
const chatId = (page) => new URL(page.url()).searchParams.get('s');
const open = (page, id) => page.locator(`a[href$="${id}"]`).first().click();
// the page reads a picked file after the pick returns: Enter before its chip shows sends the message without it
const attach = async (page, name) => {
  await page.locator('#file-input').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('one') });
  await expect(page.locator('#pending-files')).toContainText(name);
};

/** Two chats, the second one open. */
async function twoChats(page, request) {
  await ready(page, request, {});
  await send(page, 'the first chat');
  await ended(page);
  const first = chatId(page);
  await send(page, '/new');
  await send(page, 'the second chat');
  await ended(page);
  return [first, chatId(page)];
}

/** Bunny stops answering the page, one request notices, and it is back: what the page in a browser then does by itself. */
async function goneAndBack(page) {
  await page.route('**/api/**', (route) => route.abort());
  await page.evaluate(() => import('/src/ui/api.js').then((api) => api.getJSON('/api/sessions').catch(() => {})));
  await expect(page.locator('#bunny-not-running')).toContainText('Bunny is not running');
  await page.evaluate(() => { window.notLoadedAgain = true; });
  await page.unroute('**/api/**');
}

test('Bunny is back: the page loads again by itself and every chat still has the words typed in it', async ({ page, request }) => {
  const [first, second] = await twoChats(page, request);
  await open(page, first);
  await expect(page.locator('#messages')).toContainText('the first chat');
  await page.locator('#input').fill('unsent in the first');
  await open(page, second);
  await expect(page.locator('#messages')).toContainText('the second chat');
  await page.locator('#input').fill('unsent in the second');
  await goneAndBack(page);
  await expect.poll(() => page.evaluate(() => window.notLoadedAgain ?? false), { timeout: 10_000 }).toBe(false);
  await expect(page.locator('#input')).toHaveValue('unsent in the second');
  await open(page, first);
  await expect(page.locator('#input')).toHaveValue('unsent in the first');
});

test('Bunny is back while a file waits unsent: no reload by itself, a button says so, the file stays until the person presses it, and the words come back', async ({ page, request }) => {
  const [first] = await twoChats(page, request);
  await open(page, first);
  await expect(page.locator('#messages')).toContainText('the first chat');
  // a file attached and not sent (it is dropped if another chat is opened, so the button is pressed here)
  await attach(page, 'waiting.txt');
  await page.locator('#input').fill('words with a file');
  await goneAndBack(page);
  const back = page.getByRole('button', { name: 'Bunny is back. Load the page again' });
  await expect(back).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => window.notLoadedAgain)).toBe(true);
  await expect(page.locator('#pending-files')).toContainText('waiting.txt');
  // the bar has its own room: the page starts under it, on a PC and on a phone, and the message box stays in view
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(size);
    const [bar, app, box] = await page.evaluate(() => ['#bunny-not-running', '.app', '#input'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }));
    expect(app.top).toBeGreaterThanOrEqual(bar.bottom - 1);
    expect(box.bottom).toBeLessThanOrEqual(size.height);
  }
  await back.click();
  await expect.poll(() => page.evaluate(() => window.notLoadedAgain ?? false), { timeout: 10_000 }).toBe(false);
  await expect(page.locator('#input')).toHaveValue('words with a file');
});

test('a message with a file waits in line and the chat is left: words and file wait in that chat', async ({ page, request }) => {
  await ready(page, request, { ms: 500, endMs: 4000 });
  await send(page, 'an earlier message');
  await ended(page); // the chat has its row in the sidebar
  const chat = chatId(page);
  await send(page, 'a first question');
  await expect(page.locator('#messages .msg.assistant')).toHaveCount(2);
  await attach(page, 'waiting.txt');
  await send(page, 'the waiting message');
  await expect(page.locator('#wait-line')).toContainText('Waiting in line: the waiting message');
  await send(page, '/new');
  await expect(page.locator('#wait-line')).toHaveCount(0);
  await expect(page.locator('#input')).toHaveValue('');
  await expect(page.locator('#pending-files')).toBeHidden();
  // the reply that was left has to end first: until then going back asks "Stay or Leave"
  await expect.poll(async () => (await (await request.get(`/api/sessions/${chat}`)).json()).answering ?? false, { timeout: 15_000 }).toBeFalsy();
  await page.waitForTimeout(500);
  await open(page, chat);
  await expect(page.locator('#input')).toHaveValue('the waiting message');
  await expect(page.locator('#pending-files')).toContainText('waiting.txt');
});

test('a message sent while the reply is just ending waits, then goes once', async ({ page, request }) => {
  await ready(page, request, { endMs: 1500 });
  await send(page, 'a first question');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  await send(page, 'a second question');
  await expect(page.locator('#messages .msg.user')).toHaveCount(2);
  await expect(page.locator('#stop')).toBeHidden();
  await expect(page.locator('#input')).toHaveValue('');
  expect(model.asked.length).toBe(2);
});

// Tech Lead's probe: the message with a file never arrives, the chat is left with /new, and the page's own "not running" reload comes a moment later.
test('a send that never arrived, left with /new while Bunny cannot be reached: words and file are still there after it is back', async ({ page, request }) => {
  await ready(page, request, { endMs: 1500 });
  await send(page, 'an earlier message');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  const chat = chatId(page);
  const gone = /\/api\/sessions\/[a-f0-9-]{36}(\/messages|\/stop)?$/;
  await page.route(gone, (route) => route.abort());
  await attach(page, 'kept.txt');
  await send(page, 'never arrived'); // the reply is just ending: it waits in line, then goes and fails
  await expect(page.locator('#broken-line')).toBeVisible({ timeout: 10_000 });
  await send(page, '/new');
  await page.waitForTimeout(5000);
  await page.unroute(gone);
  await page.waitForTimeout(1000);
  await open(page, chat);
  await expect(page.locator('#input')).toHaveValue('never arrived');
  await expect(page.locator('#pending-files')).toContainText('kept.txt');
});

// Tech Lead: words are stored only when the page really loads. What was sent after the button was offered does not come back at a later reload.
test('words sent after the load-again button was offered do not come back at a later reload', async ({ page, request }) => {
  const [first, second] = await twoChats(page, request);
  await open(page, first);
  await expect(page.locator('#messages')).toContainText('the first chat');
  await attach(page, 'waiting.txt');
  await page.locator('#input').fill('words sent afterwards');
  await goneAndBack(page);
  await expect(page.getByRole('button', { name: 'Bunny is back. Load the page again' })).toBeVisible({ timeout: 10_000 });
  await page.locator('#input').press('Enter');
  await expect(page.locator('#messages .msg.user')).toHaveCount(2);
  await expect(page.locator('#stop')).toBeHidden();
  expect(await page.evaluate(() => sessionStorage.getItem('bunny.drafts'))).toBe(null);
  await page.reload();
  await expect(page.locator('#messages .msg.user')).toHaveCount(2);
  await page.waitForTimeout(1000);
  await expect(page.locator('#input')).toHaveValue('');
});

// Security: a private chat leaves nothing, in memory for another chat or in the tab's store.
test('words left unsent in a private chat reach no other chat and are never stored', async ({ page, request }) => {
  await ready(page, request, {});
  await send(page, 'an ordinary chat');
  await ended(page);
  const chat = chatId(page);
  await page.evaluate(() => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function kept(k, v) { window.name += `${k}=${v};`; return real.call(this, k, v); };
  });
  const incognito = () => page.locator('#incognito').click();
  // out by opening a chat
  await incognito();
  await page.locator('#input').fill('private one');
  await open(page, chat);
  await expect(page.locator('#messages')).toContainText('an ordinary chat');
  await expect(page.locator('#input')).toHaveValue('');
  await page.locator('#new-chat').click();
  await expect(page.locator('#input')).toHaveValue('');
  // out by the Back button, which starts an ordinary chat
  await open(page, chat);
  await incognito();
  await page.locator('#input').fill('private two');
  await page.goBack();
  await expect.poll(() => page.locator('#input').inputValue()).not.toContain('private');
  // and while still in it, when the page loads itself again
  await incognito();
  await page.locator('#input').fill('private three');
  await goneAndBack(page);
  await expect.poll(() => page.evaluate(() => window.notLoadedAgain ?? false), { timeout: 10_000 }).toBe(false);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.name)).not.toContain('private');
  await expect(page.locator('#input')).toHaveValue('');
});

test('Leave, while a reply is being written: the words typed and not sent are kept', async ({ page, request }) => {
  await ready(page, request, { endMs: 4000 });
  await send(page, 'the first chat');
  await ended(page);
  const first = chatId(page);
  await send(page, '/new');
  await send(page, 'the second chat');
  await expect(page.locator('#messages')).toContainText('The whole answer.');
  const second = chatId(page);
  await page.locator('#input').fill('typed before leaving');
  await open(page, first);
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(page.locator('#messages')).toContainText('the first chat');
  await open(page, second);
  await expect(page.locator('#input')).toHaveValue('typed before leaving');
});

// The Chief: the bar covers nothing, the page works under it, and it goes once no file is waiting.
test('the load-again bar covers no button, a message with a file can be sent under it, and then the bar is gone', async ({ page, request }) => {
  await ready(page, request, {});
  await send(page, 'an ordinary chat');
  await ended(page);
  await attach(page, 'waiting.txt');
  await page.locator('#input').fill('send me');
  await goneAndBack(page);
  await expect(page.getByRole('button', { name: 'Bunny is back. Load the page again' })).toBeVisible({ timeout: 10_000 });
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(400);
    const covered = await page.evaluate(() => [...document.querySelectorAll('.app button, .app a, #input')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') return false;
      const x = r.left + r.width / 2; const y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      return Boolean(document.elementFromPoint(x, y)?.closest('#bunny-not-running'));
    }).map((el) => el.id || el.textContent.trim().slice(0, 30)));
    expect(covered, `under the bar at ${size.width}`).toEqual([]);
    await page.locator('#send, #input').first().click({ trial: true });
  }
  await page.locator('#input').press('Enter');
  await expect(page.locator('#messages .msg.user')).toHaveCount(2);
  await expect(page.locator('#bunny-not-running')).toHaveCount(0);
  expect(await page.evaluate(() => window.notLoadedAgain)).toBe(true); // it went without loading the page again
});

// The Chief: the same for a private chat's files, out by "New chat" in Search everything.
test('a private chat’s words and files do not follow into a new ordinary chat', async ({ page, request }) => {
  await ready(page, request, {});
  await page.locator('#incognito').click();
  await attach(page, 'private.txt');
  await page.locator('#input').fill('private words');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('New chat');
  await page.keyboard.press('Enter');
  await expect(page.locator('#input')).toHaveValue('');
  await expect(page.locator('#pending-files')).not.toContainText('private.txt');
});

// Design: the bar is a calm card like the band; on a phone its button is full width and 44 px high, the note under it from the left.
test('the load-again bar looks like a notice, on a phone and on a PC', async ({ page, request }) => {
  await ready(page, request, {});
  await attach(page, 'waiting.txt');
  await goneAndBack(page);
  const button = page.getByRole('button', { name: 'Bunny is back. Load the page again' });
  await expect(button).toBeVisible({ timeout: 10_000 });
  const look = () => page.evaluate(() => {
    const bar = document.querySelector('#bunny-not-running'); const b = bar.querySelector('button').getBoundingClientRect(); const note = bar.querySelector('span');
    const probe = document.body.appendChild(document.createElement('i')); probe.style.background = 'var(--accent-soft)';
    const s = getComputedStyle(bar);
    const out = { ground: s.backgroundColor, soft: getComputedStyle(probe).backgroundColor, top: s.borderTopWidth, bottom: s.borderBottomWidth, radius: s.borderTopLeftRadius,
      height: b.height, width: b.width, room: bar.clientWidth, noteUnder: note.getBoundingClientRect().top >= b.bottom, noteLeft: Math.round(note.getBoundingClientRect().left - b.left), align: getComputedStyle(note).textAlign };
    probe.remove(); return out;
  });
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 390, height: 844 });
    const phone = await look();
    expect(phone.ground).toBe(phone.soft);
    expect([phone.top, phone.bottom, phone.radius]).toEqual(['0px', '1px', '0px']);
    expect(phone.height).toBeGreaterThanOrEqual(44);
    expect(phone.width).toBeGreaterThanOrEqual(phone.room - 40);
    expect([phone.noteUnder, phone.noteLeft]).toEqual([true, 0]);
    expect(['left', 'start']).toContain(phone.align);
    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await look()).height).toBeGreaterThanOrEqual(44);
  }
});
