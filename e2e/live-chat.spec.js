import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { resetProfile } from './helpers.js';

// 0.1.21 L2 item 1: a person can always leave a chat whose reply is running (or waiting on a card) and read another one. The running chat is kept whole, B never shows A's words,
// Send in B waits (typed text kept) with one line naming A and an "Open it" button, and comes back by itself when A ends.

const frame = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const call = (name, args) => frame({ tool_calls: [{ index: 0, id: `c_${Date.now()}`, function: { name, arguments: JSON.stringify(args) } }] });
let server; let port; let release = null; let gate = null;
const newGate = () => { gate = new Promise((r) => { release = r; }); };

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"scripted"}]}'); return; }
      const body = JSON.parse(raw);
      const asked = String([...body.messages].reverse().find((m) => m.role === 'user')?.content ?? '');
      const tools = body.messages.filter((m) => m.role === 'tool');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (/slow story/.test(asked)) { res.write(frame({ content: 'Chapter one of the carrot story. ' })); await gate; res.end(`${frame({ content: 'Chapter two. The end of the story.' })}data: [DONE]\n\n`); return; }
      if (/plan it slowly/.test(asked)) {
        if (tools.length === 0) { res.end(`${call('update_tasks', { tasks: [{ text: 'Alpha step' }, { text: 'Beta step' }] })}data: [DONE]\n\n`); return; }
        res.write(frame({ content: 'Working on it. ' })); await gate; res.end(`${frame({ content: 'Planned.' })}data: [DONE]\n\n`); return;
      }
      if (/late question/.test(asked) && tools.length === 0) { res.write(frame({ content: 'Thinking. ' })); await gate; res.end(`${call('ask_user', { question: 'Which size?', choices: [{ label: 'Small' }, { label: 'Large' }] })}data: [DONE]\n\n`); return; }
      if (/late question/.test(asked)) { res.end(`${frame({ content: `Sized: ${tools.at(-1)?.content}` })}data: [DONE]\n\n`); return; }
      if (/failing story/.test(asked)) { await gate; res.destroy(); return; }
      if (/pick a colour/.test(asked)) {
        const told = tools.at(-1)?.content;
        res.end(`${told ? frame({ content: `Painting it. (${told})` }) : call('ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] })}data: [DONE]\n\n`); return;
      }
      res.end(`${frame({ content: 'hello' })}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
test.afterAll(async () => { release?.(); await new Promise((r) => server.close(r)); });
test.afterEach(async ({ request }) => {
  release?.();
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: null } });
});
test.beforeEach(async ({ request, page }) => {
  newGate();
  await resetProfile(request);
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  expect((await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: `http://127.0.0.1:${port}/v1` } })).ok()).toBeTruthy();
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await page.goto('/');
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
});

const say = async (page, text) => { await page.locator('#input').fill(text); await page.locator('#send').click(); };
const other = (request, title) => request.post('/api/sessions', { data: { title } }).then((r) => r.json());
const row = (page, title) => page.locator('#sessions .session-link', { hasText: title });

test('leave mid-reply, B stays clean while A streams, A is whole on return, Send in B is held and comes back by itself', async ({ page, request }) => {
  const b = await other(request, 'Chat B');
  await page.goto('/');
  await say(page, 'tell me a slow story');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Chapter one');
  await expect(row(page, 'New chat')).toBeVisible();
  const aUrl = page.url();
  await row(page, 'Chat B').click();
  await expect(page).toHaveURL(new RegExp(`\\?s=${b.id}$`));
  await expect(page.locator('#messages')).not.toContainText('Chapter one');
  await expect(page.locator('#stop'), 'B shows no Stop for A').toBeHidden();
  // B: Send is held, the text stays, one line names A with Open it
  await page.locator('#input').fill('a question for B');
  await expect(page.locator('#send')).toBeDisabled();
  await expect(page.locator('.busy-line')).toContainText('Bunny is still working in');
  await expect(page.locator('.busy-line')).toContainText('New chat');
  await expect(page.locator('#input')).toHaveValue('a question for B');
  // A finishes while the person is in B: B stays clean, Send comes back by itself, the text is kept
  release();
  await expect(page.locator('#send')).toBeEnabled({ timeout: 20_000 });
  await expect(page.locator('.busy-line')).toHaveCount(0);
  await expect(page.locator('#messages')).not.toContainText('Chapter');
  await expect(page.locator('#input')).toHaveValue('a question for B');
  // back in A: complete
  await page.locator(`#sessions .session-link[href$="?s=${new URL(aUrl).searchParams.get('s')}"]`).click();
  await expect(page.locator('#messages')).toContainText('Chapter one');
  await expect(page.locator('#messages')).toContainText('The end of the story');
  expect(page.url()).toBe(aUrl);
});

test('leave mid-reply and return with the reply still running: the same reply keeps filling in and finishes', async ({ page, request }) => {
  await other(request, 'Chat B');
  await page.goto('/');
  await say(page, 'tell me a slow story');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Chapter one');
  await row(page, 'Chat B').click();
  await expect(page.locator('.busy-line')).toBeVisible();
  await page.locator('.busy-line').getByRole('button', { name: 'Open it' }).click();
  await expect(page.locator('#messages')).toContainText('Chapter one');
  await expect(page.locator('#stop')).toBeVisible();
  release();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('#messages')).toContainText('The end of the story');
});

test('leave with a question card waiting (a choice ticked-state and half-typed words), return, the card is the same and answers', async ({ page, request }) => {
  await other(request, 'Chat B');
  await page.goto('/');
  await say(page, 'pick a colour for the shop');
  const card = page.locator('.question-card:not(.is-answered)');
  await expect(card.locator('h4')).toHaveText('Which colour?');
  await card.getByLabel('Your answer').fill('Teal-ish, half typed');
  await row(page, 'Chat B').click();
  await expect(page.locator('#messages')).not.toContainText('Which colour?');
  await expect(page.locator('.busy-line')).toContainText('Bunny is waiting for you in');
  await expect(page.locator('#sessions .session-link', { hasText: 'New chat' }).locator('.status-tag')).toContainText('Needs you');
  // B's message box is not an answer to A's question
  await page.locator('#input').fill('hello B');
  await expect(page.locator('#send')).toBeDisabled();
  await page.locator('.busy-line').getByRole('button', { name: 'Open it' }).click();
  await expect(card.locator('h4')).toHaveText('Which colour?');
  await expect(card.getByLabel('Your answer')).toHaveValue('Teal-ish, half typed');
  await card.getByRole('button', { name: 'Green' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: Green');
});

test('reload while a card waits: nothing hangs, the chat opens and says Bunny stopped waiting, and Send works', async ({ page }) => {
  await page.goto('/');
  await say(page, 'pick a colour for the shop');
  await expect(page.locator('.question-card:not(.is-answered) h4')).toHaveText('Which colour?');
  await page.reload();
  await expect(page.locator('.question-card.is-answered, .question-card.is-unanswered').first()).toContainText(/stopped waiting|Not answered/, { timeout: 15_000 });
  await expect(page.locator('#send')).toBeEnabled();
  await page.locator('#input').fill('hello again');
  await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('hello');
});

test('a chat deleted while its reply runs ends cleanly and frees Send', async ({ page, request }) => {
  const b = await other(request, 'Chat B');
  await page.goto('/');
  await say(page, 'tell me a slow story');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Chapter one');
  const aId = new URL(page.url()).searchParams.get('s');
  await row(page, 'Chat B').click();
  await expect(page.locator('.busy-line')).toBeVisible();
  await request.delete(`/api/sessions/${aId}`);
  release();
  await expect(page.locator('#send')).toBeEnabled({ timeout: 20_000 });
  await expect(page.locator('.busy-line')).toHaveCount(0);
  expect(b.id).toBeTruthy();
});

test('A\'s plan does not paint B\'s Tasks pane, and comes back with A', async ({ page, request }) => {
  await other(request, 'Chat B');
  await page.goto('/');
  await say(page, 'plan it slowly');
  await expect(page.locator('.live-tasks')).toContainText('Alpha step');
  await row(page, 'Chat B').click();
  await expect(page.locator('#tasks-content')).not.toContainText('Alpha step');
  await expect(page.locator('#messages')).not.toContainText('Alpha step');
  await page.locator('.busy-line').getByRole('button', { name: 'Open it' }).click();
  await expect(page.locator('#tasks-content')).toContainText('Alpha step');
  release();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
});

test('A -> B -> A quickly while A runs: A\'s live page is back, B\'s messages never show under A', async ({ page, request }) => {
  const b = await other(request, 'Chat B');
  await request.post(`/api/sessions/${b.id}/messages`, { data: { content: 'seed', providerId: 'x', model: 'y' } }).catch(() => {});
  await page.goto('/');
  await say(page, 'tell me a slow story');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Chapter one');
  const aId = new URL(page.url()).searchParams.get('s');
  await row(page, 'Chat B').click();
  await page.locator(`#sessions .session-link[href$="?s=${aId}"]`).click();
  await expect(page.locator('#messages')).toContainText('Chapter one');
  await expect(page.locator('#stop')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('s')).toBe(aId);
  release();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('#messages')).toContainText('The end of the story');
});

test('A fails while the person is in B: B stays clean and Send frees; A shows the failure on return', async ({ page, request }) => {
  await other(request, 'Chat B');
  await page.goto('/');
  await say(page, 'tell me a failing story');
  const aId = await expect.poll(() => new URL(page.url()).searchParams.get('s')).not.toBeNull().then(() => new URL(page.url()).searchParams.get('s'));
  await row(page, 'Chat B').click();
  await expect(page.locator('.busy-line')).toBeVisible();
  release();
  await expect(page.locator('#send')).toBeEnabled({ timeout: 20_000 });
  await expect(page.locator('#error')).toHaveText('');
  await expect(page.locator('#messages')).not.toContainText('failing story');
  await page.locator(`#sessions .session-link[href$="?s=${aId}"]`).click();
  await expect(page.locator('#messages')).toContainText('failing story');
  await expect(page.locator('#messages')).toContainText(/stopped|failed|could not|did not|error/i);
});

test('the line says "waiting for you" once a card arrives while the person is in B', async ({ page, request }) => {
  await other(request, 'Chat B');
  await page.goto('/');
  await say(page, 'a late question please');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Thinking');
  await row(page, 'Chat B').click();
  await expect(page.locator('.busy-line')).toContainText('still working');
  release();
  await expect(page.locator('.busy-line')).toContainText('Bunny is waiting for you in');
  await page.locator('.busy-line').getByRole('button', { name: 'Open it' }).click();
  await page.locator('.question-card:not(.is-answered)').getByRole('button', { name: 'Large' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Sized');
});
