import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { resetProfile } from './helpers.js';

// R1 (0.1.22): a chat that is still on its way when the person sends a message into it. When it arrives, the reply that is already streaming
// (its cards, its steps) stays on the page and can be answered; the older messages are shown; the person's message once. A chat that arrives after the
// person went to another chat draws nothing; a chat that arrives after the reply ended shows everything once.
// A small scripted model stands in for a provider, added the way a person adds one (a custom OpenAI-compatible provider).

const frame = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const call = (name, args) => frame({ tool_calls: [{ index: 0, id: `c_${Date.now()}`, function: { name, arguments: JSON.stringify(args) } }] });
let server; let port; let askDelayMs = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"scripted"}]}'); return; }
      const body = JSON.parse(raw);
      const asked = String([...body.messages].reverse().find((m) => m.role === 'user')?.content ?? '');
      const told = body.messages.filter((m) => m.role === 'tool').at(-1)?.content;
      const toolsN = body.messages.filter((m) => m.role === 'tool').length;
      if (/step then card/.test(asked)) { // a logged step first, then (after a pause) the question
        const go2 = () => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`${toolsN === 0 ? call('create_artifact', { title: 'Carrot page', kind: 'html', content: '<h1>Carrots</h1>' }) : toolsN === 1 ? frame({ content: 'Choosing now. ' }) + call('ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] }) : frame({ content: `Painting it. (${told})` })}data: [DONE]\n\n`); };
        if (toolsN === 1) setTimeout(go2, 1500); else go2();
        return;
      }
      const answer = /pick a colour/.test(asked) ? (told ? frame({ content: `Painting it. (${told})` }) : frame({ content: 'Choosing now. ' }) + call('ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] })) : frame({ content: 'hello there' });
      const go = () => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`${answer}data: [DONE]\n\n`); };
      if (/pick a colour/.test(asked) && !told && askDelayMs) setTimeout(go, askDelayMs); else go();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
test.afterAll(async () => { await new Promise((r) => server.close(r)); });
test.afterEach(async ({ request }) => {
  askDelayMs = 0;
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: null } });
});
test.beforeEach(async ({ request, page }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  expect((await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: `http://127.0.0.1:${port}/v1` } })).ok()).toBeTruthy();
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await page.goto('/');
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
});

/** Two saved chats, each with one exchange, made through the window; the page is then opened fresh on no chat. */
async function twoChats(page, request) {
  for (const words of ['alpha words', 'beta words']) {
    await page.goto('/');
    await page.locator('#input').fill(words);
    await page.locator('#send').click();
    await expect(page.locator('.msg.assistant .body').last()).toContainText('hello there');
    await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  }
  const list = await (await request.get('/api/sessions')).json();
  await page.goto('/');
  const ids = {};
  for (const s of list) { const full = await (await request.get(`/api/sessions/${s.id}`)).json(); ids[String(full.messages[0]?.content).includes('alpha') ? 'a' : 'b'] = s.id; }
  return ids;
}
/** Holds the GET of one chat (the one `openSession` waits for) until `release()` is called. */
async function hold(page, id) {
  let release; const gate = new Promise((r) => { release = r; });
  await page.route(new RegExp(`/api/sessions/${id}\\?seen=1`), async (route) => { await gate; await route.continue(); });
  return release;
}
const openRow = (page, text) => page.locator('#sessions .session-link', { hasText: text }).first().click();
const countUser = (page, text) => page.locator('.msg.user', { hasText: text }).count();

test('a message sent while the chat is on its way, the chat released BEFORE the first answer: the card comes later and can be answered', async ({ page, request }) => {
  const ids = await twoChats(page, request);
  askDelayMs = 1500;
  const release = await hold(page, ids.a);
  await openRow(page, 'alpha words');
  await page.locator('#input').fill('pick a colour for the shop');
  await page.locator('#send').click();
  release();
  await expect(page.locator('.msg.user', { hasText: 'alpha words' })).toBeVisible(); // the older messages are shown
  const card = page.locator('.question-card');
  await expect(card.locator('h4')).toHaveText('Which colour?', { timeout: 15_000 });
  await expect(page.locator('#messages')).toContainText('Choosing now.'); // the streamed text is on the page while it runs
  expect(await countUser(page, 'pick a colour for the shop'), 'the person\'s message once, while it runs').toBe(1);
  await card.getByRole('button', { name: 'Green' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('The person answered: Green');
  expect(await countUser(page, 'pick a colour for the shop'), 'the person\'s message once').toBe(1);
  expect(await countUser(page, 'alpha words')).toBe(1);
  await page.reload(); // after a reload: the same, nothing double
  await expect(page.locator('.msg.user', { hasText: 'alpha words' })).toBeVisible();
  expect(await countUser(page, 'pick a colour for the shop')).toBe(1);
  expect(await page.locator('.question-card').count()).toBe(1);
  expect(await page.locator('.msg.assistant .body', { hasText: 'The person answered: Green' }).count()).toBe(1);
});

test('the same with the card already on screen when the chat arrives: it stays and can be answered', async ({ page, request }) => {
  const ids = await twoChats(page, request);
  const release = await hold(page, ids.a);
  await openRow(page, 'alpha words');
  await page.locator('#input').fill('pick a colour for the shop');
  await page.locator('#send').click();
  const card = page.locator('.question-card');
  await expect(card.locator('h4')).toHaveText('Which colour?', { timeout: 15_000 });
  release();
  await expect(page.locator('.msg.user', { hasText: 'alpha words' })).toBeVisible();
  await expect(card.locator('h4')).toHaveText('Which colour?'); // not wiped by the chat arriving
  await expect(page.locator('#messages')).toContainText('Choosing now.');
  expect(await countUser(page, 'pick a colour for the shop'), 'the person\'s message once, while it runs').toBe(1);
  await card.getByRole('button', { name: 'Blue' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('The person answered: Blue');
  expect(await countUser(page, 'pick a colour for the shop')).toBe(1);
  await page.reload();
  await expect(page.locator('.msg.user', { hasText: 'alpha words' })).toBeVisible();
  expect(await countUser(page, 'pick a colour for the shop')).toBe(1);
  expect(await page.locator('.question-card').count()).toBe(1);
});

test('the person went to another chat meanwhile: nothing of the first one is drawn', async ({ page, request }) => {
  const ids = await twoChats(page, request);
  const release = await hold(page, ids.a);
  await openRow(page, 'alpha words'); // on its way, held
  await openRow(page, 'beta words');
  await expect(page.locator('.msg.user', { hasText: 'beta words' })).toBeVisible();
  release();
  await page.waitForTimeout(800);
  await expect(page.locator('.msg.user', { hasText: 'beta words' })).toBeVisible();
  expect(await countUser(page, 'alpha words'), 'the first chat arrived late and was not drawn').toBe(0);
});

test('the chat arrives after the reply already ended: everything once, nothing lost', async ({ page, request }) => {
  const ids = await twoChats(page, request);
  const release = await hold(page, ids.a);
  await openRow(page, 'alpha words');
  await page.locator('#input').fill('say hello');
  await page.locator('#send').click();
  await expect(page.locator('.msg.assistant .body').last()).toContainText('hello there');
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  release();
  await expect(page.locator('.msg.user', { hasText: 'alpha words' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await countUser(page, 'say hello')).toBe(1);
  expect(await countUser(page, 'alpha words')).toBe(1);
  expect(await page.locator('.msg.assistant .body', { hasText: 'hello there' }).count()).toBe(2); // the first answer and the new one
});

const openAndCloseSettings = async (page) => {
  await page.locator('#settings-open').click();
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  await page.locator('#settings-backdrop').click({ position: { x: 2, y: 2 } });
  await expect(page.locator('#settings-backdrop')).toBeHidden();
};

test('Settings opened and closed while a card is on screen: the card is still there and can be answered', async ({ page }) => {
  await page.locator('#input').fill('pick a colour for the shop');
  await page.locator('#send').click();
  const card = page.locator('.question-card');
  await expect(card.locator('h4')).toHaveText('Which colour?', { timeout: 15_000 });
  await openAndCloseSettings(page);
  await page.waitForTimeout(600); // the redraw after closing needs a moment
  await expect(card.locator('h4')).toHaveText('Which colour?');
  await card.getByRole('button', { name: 'Green' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('The person answered: Green');
  expect(await countUser(page, 'pick a colour for the shop')).toBe(1);
});

test('Settings opened and closed BEFORE the card comes: the card still arrives on the page and can be answered', async ({ page }) => {
  askDelayMs = 2500;
  await page.locator('#input').fill('pick a colour for the shop');
  await page.locator('#send').click();
  await openAndCloseSettings(page);
  const card = page.locator('.question-card');
  await expect(card.locator('h4')).toHaveText('Which colour?', { timeout: 15_000 });
  await card.getByRole('button', { name: 'Blue' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('The person answered: Blue');
  expect(await countUser(page, 'pick a colour for the shop')).toBe(1);
});

test('an old local line of the chat being left (a /help answer) is not drawn into the chat that arrives', async ({ page, request }) => {
  const ids = await twoChats(page, request);
  await openRow(page, 'alpha words');
  await expect(page.locator('.msg.user', { hasText: 'alpha words' })).toBeVisible();
  await page.locator('#input').fill('/help');
  await page.locator('#send').click();
  await expect(page.locator('.msg.assistant', { hasText: 'Commands' })).toBeVisible();
  const release = await hold(page, ids.b);
  await openRow(page, 'beta words');
  await page.locator('#input').fill('pick a colour for the shop');
  await page.locator('#send').click();
  release();
  await expect(page.locator('.msg.user', { hasText: 'beta words' })).toBeVisible();
  const card = page.locator('.question-card');
  await expect(card.locator('h4')).toHaveText('Which colour?', { timeout: 15_000 });
  expect(await page.locator('.msg.assistant', { hasText: 'Commands' }).count(), 'nothing of chat A in chat B').toBe(0);
  expect(await countUser(page, 'alpha words')).toBe(0);
  expect(await countUser(page, 'pick a colour for the shop')).toBe(1);
  await card.getByRole('button', { name: 'Green' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
});

test('the chat is answered AFTER the first step was logged: the person\'s message once, each step once, the card answered', async ({ page, request }) => {
  const ids = await twoChats(page, request);
  const release = await hold(page, ids.a);
  await openRow(page, 'alpha words');
  await page.locator('#input').fill('step then card please');
  await page.locator('#send').click();
  // wait until the server has logged the first step, then let the chat arrive
  await expect.poll(async () => (await (await request.get(`/api/sessions/${ids.a}`)).json()).messages.some((m) => m.kind === 'tool_call'), { timeout: 15_000 }).toBeTruthy();
  release();
  await expect(page.locator('.msg.user', { hasText: 'alpha words' })).toBeVisible();
  const card = page.locator('.question-card');
  await expect(card.locator('h4')).toHaveText('Which colour?', { timeout: 15_000 });
  expect(await countUser(page, 'step then card please'), 'the person\'s message once').toBe(1);
  expect(await page.locator('.artifact-card', { hasText: 'Carrot page' }).count(), 'the logged step once').toBe(1);
  await card.getByRole('button', { name: 'Green' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  expect(await countUser(page, 'step then card please')).toBe(1);
  expect(await page.locator('.artifact-card', { hasText: 'Carrot page' }).count()).toBe(1);
});

test('the same words sent twice, the server not yet holding the second: the old answer stays and both messages are there', async ({ page, request }) => {
  const ids = await twoChats(page, request);
  const release = await hold(page, ids.a);
  // the second message reaches the server late, so the chat answers with only the first "alpha words" held
  await page.route(new RegExp(`/api/sessions/${ids.a}/messages`), async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await openRow(page, 'alpha words');
  await page.locator('#input').fill('alpha words');
  await page.locator('#send').click();
  release();
  await expect(page.locator('.msg.assistant .body', { hasText: 'hello there' }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  expect(await countUser(page, 'alpha words'), 'the old message and the new one').toBe(2);
  expect(await page.locator('.msg.assistant .body', { hasText: 'hello there' }).count(), 'the old answer and the new one').toBe(2);
});
