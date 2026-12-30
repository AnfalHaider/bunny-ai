import { test, expect } from '@playwright/test';
import { bench } from './bench.js';
import { createServer } from 'node:http';
import { resetProfile } from './helpers.js';

// The cards the model's tools draw in the chat, checked in the real window. A small
// scripted model server stands in for a provider, added the way a person adds one:
// as a custom OpenAI-compatible provider.

const frame = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const call = (name, args) => frame({ tool_calls: [{ index: 0, id: `c_${Date.now()}`, function: { name, arguments: JSON.stringify(args) } }] });
const LONG = Array.from({ length: 40 }, (_, i) => `print("line ${i + 1}")`).join('\n');

/** What the scripted model does, by the words in the person's message and how far it got. */
function script(body) {
  const system = String(body.messages[0]?.content ?? '');
  const helper = /You are "([^"]+)", a helper agent/.exec(system);
  if (helper) return frame({ content: `report from ${helper[1]}` });
  const asked = String([...body.messages].reverse().find((m) => m.role === 'user')?.content ?? '');
  const tools = body.messages.filter((m) => m.role === 'tool').length;
  const thinking = frame({ reasoning_content: 'Let me think about carrots first.' });
  if (/make a page/.test(asked)) return tools === 0 ? call('create_artifact', { title: 'Carrot page', kind: 'html', content: '<h1>Carrots</h1>' }) : thinking + frame({ content: 'Made it.' });
  if (/my files/.test(asked)) return tools === 0 ? call('request_capability', { capability: 'code_mode', reason: 'To read your files' }) : frame({ content: 'Without Code mode I cannot read them.' });
  if (/plan it/.test(asked)) {
    if (tools === 0) return call('update_tasks', { tasks: [{ text: 'Look' }, { text: 'Write' }] });
    if (tools === 1) return call('update_tasks', { tasks: [{ text: 'Look', done: true }, { text: 'Write' }] });
    return frame({ content: 'Planned.' });
  }
  if (/pick a colour/.test(asked)) {
    const told = body.messages.filter((m) => m.role === 'tool').at(-1)?.content;
    return told ? frame({ content: `Painting it. (${told})` }) : call('ask_user', { question: 'Which colour?', choices: [{ label: 'Blue', reason: 'Calm, like the current header' }, { label: 'Green', reason: 'Matches the carrot leaves in the logo', recommended: true }] });
  }
  // W4-12: the same step again and again; once the person said keep going (a fourth step was run) it finishes
  if (/go round in circles/.test(JSON.stringify(body.messages))) return tools >= 4 ? frame({ content: /skip the tests/.test(JSON.stringify(body.messages)) ? 'Finished without the tests.' : 'Finished after all.' }) : call('list_scheduled_tasks', {}); // v0.1.23 B2: the plan itself (update_tasks) sent again is let through once per reply, so the loop repeats another harmless read
  // v0.1.23 B2: the same plan three times goes on with a note, no card: the plan is only a list on the screen; it finishes on the fourth reply
  if (/same plan forever/.test(JSON.stringify(body.messages))) { planCalls = tools + 1; return call('update_tasks', { tasks: [{ text: 'Look again' }] }); } // the second half: it never stops sending the plan
  if (/same plan again/.test(JSON.stringify(body.messages))) return tools >= 3 ? frame({ content: 'Plan kept.' }) : call('update_tasks', { tasks: [{ text: 'Look again' }] });
  if (/use a helper/.test(asked)) return tools === 0 ? call('run_subagent', { title: 'Carrot counter', task: 'Count carrots' }) : frame({ content: 'The helper reported.' });
  if (/long code/.test(asked)) return frame({ content: `Here:\n\n\`\`\`python\n${LONG}\n\`\`\`\n` });
  return frame({ content: 'hello' });
}

let server;
let port;
const filesToolNames = []; // the tool names offered with each 'my files' request, in order
let planCalls = 0; // how many times the plan was sent in the 'forever' reply
const busyModels = new Set();
const brokenModels = new Set();
const doubleModels = new Set(); // W4-11: refuses tools, and then fails without them too
test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"scripted"}]}'); return; }
      const body = JSON.parse(raw);
      if (/my files/.test(String([...body.messages].reverse().find((m) => m.role === 'user')?.content ?? ''))) filesToolNames.push((body.tools ?? []).map((d) => d.function?.name));
      const busyAsk = /are you busy/.test(JSON.stringify(body.messages));
      // The first model asked "are you busy" is rate limited; the next one answers.
      if (busyAsk && (!busyModels.size || busyModels.has(body.model))) { // v0.1.20 F: busy for good, not once: a busy first round is asked again before the next model is tried
        busyModels.add(body.model);
        res.writeHead(429, { 'content-type': 'application/json' });
        res.end('{"error":{"message":"Rate limit exceeded"}}');
        return;
      }
      // PV-1 combined: the first model asked "doubly broken" refuses tools, and the retry without tools fails as well; the next model answers
      const doubleAsk = /doubly broken/.test(JSON.stringify(body.messages));
      if (doubleAsk && (!doubleModels.size || doubleModels.has(body.model))) {
        doubleModels.add(body.model);
        res.writeHead(body.tools ? 400 : 500, { 'content-type': 'application/json' });
        res.end(body.tools ? '{"error":{"message":"This model does not support tool use"}}' : '{"error":{"message":"upstream exploded"}}');
        return;
      }
      // The first model asked "are you broken" refuses with an error that is not about being busy.
      const brokenAsk = /are you broken/.test(JSON.stringify(body.messages));
      if (brokenAsk && !brokenModels.size) {
        brokenModels.add(body.model);
        res.writeHead(400, { 'content-type': 'application/json' });
        // not about tools (PV-1 retries a refusal of tools on the same model without them): this model is simply gone
        res.end('{"error":{"message":"This model is gone"}}');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const answer = brokenAsk || doubleAsk ? frame({ content: `working: ${body.model}` }) : busyAsk ? frame({ content: `not busy: ${body.model}` }) : script(body);
      res.end(`${answer}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
// Leave the shared profile as it was found: later specs expect the default model filter.
test.afterEach(async ({ request }) => {
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: null } });
});
test.afterAll(async () => { await new Promise((r) => server.close(r)); });

test.beforeEach(async ({ request, page }) => {
  await resetProfile(request);
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  const added = await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: `http://127.0.0.1:${port}/v1` } });
  expect(added.ok()).toBeTruthy();
  // The scripted server stands for an online provider. Since the owner's "Yes, fix them first" (2026-12-29) a hand-picked model at an address on this PC
  // is passed to no other model, so the page is given an outside address; the server still calls the scripted one.
  await page.route(/\/api\/providers$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const list = await (await route.fetch()).json();
    return route.fulfill({ json: list.map((p) => (p.name === 'Scripted' ? { ...p, baseUrl: 'https://scripted.invalid/v1' } : p)) });
  });
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await page.goto('/');
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
});

async function send(page, text) {
  await page.locator('#input').fill(text);
  await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
}

test('an artifact the model makes gets a card and opens beside the chat; its thinking is folded', async ({ page }) => {
  await send(page, 'make a page');
  const card = page.locator('.artifact-card', { hasText: 'Carrot page' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Page');
  await expect(page.locator('#artifacts')).toBeVisible();
  const thinking = page.locator('.msg.assistant details.thinking').last();
  await expect(thinking).toBeVisible();
  await expect(thinking).not.toHaveAttribute('open', '');
  await thinking.locator('summary').click();
  await expect(thinking.locator('.thinking-text')).toHaveText('Let me think about carrots first.');
  // The step tells the person what happened, not ids and addresses.
  await expect(page.locator('.tool-call-result').last()).toHaveText('→ Opened in the Artifacts panel.');
});

test('the capability card asks, and "Not now" is an answer the model gets', async ({ page }) => {
  await page.locator('#input').fill('read my files');
  await page.locator('#send').click();
  const card = page.locator('.capability-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Bunny needs a folder'); // R4: the card names what it needs, a folder; Code mode is not a word the person has to know
  await expect(card).toContainText('To read your files'); // the model's own plain-text reason
  filesToolNames.length = 0;
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toHaveText('Without Code mode I cannot read them.');
  // Not now is an answer: the model's next request carries no file or program tools
  expect(filesToolNames.length).toBeGreaterThan(0);
  for (const names of filesToolNames) expect(names.filter((n) => /^(read_file|write_file|edit_file|run_command|list_files|glob|grep)$/.test(n))).toEqual([]);
});

test('the plan shows as a checklist that ticks off, and in the Tasks pane', async ({ page }) => {
  await send(page, 'plan it');
  const items = page.locator('.msg.assistant .task-list .task-item');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toHaveClass(/is-done/);
  await expect(page.locator('.msg.assistant .hop svg.tr')).toHaveAttribute('aria-label', 'Step 2 of 2'); // CH8: the hop trail sits on the step Bunny is on
  await expect(page.locator('.msg.assistant .hop-label')).toHaveText('Step 2 of 2');
  await expect(items.last()).not.toHaveClass(/is-done/);
  await expect(page.locator('#tasks-content')).toContainText('1 of 2 done');
  await bench(page, 'overview'); // the Tasks pane is the Plan in Overview now (R5)
  await expect(page.locator('#rail #tasks-content')).toBeVisible();
});

test('a helper gets a card that links to its own nested chat', async ({ page }) => {
  await send(page, 'use a helper');
  const card = page.locator('.linked-card', { hasText: 'Carrot counter' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Finished');
  await expect(page.locator('.session-row[data-depth="1"]', { hasText: 'Carrot counter' })).toBeVisible();
  await expect(page.locator('.session-row', { hasText: 'Carrot counter' }).locator('.agent-tag')).toHaveText('helper');
});

test('when the picked model is busy, another answers and the reply says so', async ({ page }) => {
  test.setTimeout(60_000); // v0.1.20 F: a busy first round is asked again 3 times (1 + 3 + 8 s) before the next model is tried
  await send(page, 'are you busy?');
  const reply = page.locator('.msg.assistant .body').last();
  await expect(reply).toContainText('not busy:', { timeout: 45_000 });
  const answeredBy = (await reply.textContent()).match(/not busy: (\S+)/)[1];
  const meta = await page.locator('.msg.assistant .auto-meta').last().textContent();
  const busy = meta.match(/because (.+?) was busy/)?.[1]; // the model's display name (0.1.19: the note no longer shows ids)
  expect(busy, meta).toBeTruthy();
  // the reply carries the answerer's id; the note names models by display name (as the Models page does), so look the answerer's display name up
  const models = await (await page.request.get('/api/models')).json();
  const answererName = models.find((m) => m.id === answeredBy)?.displayName;
  expect(answererName, `no display name for ${answeredBy}`).toBeTruthy();
  expect(meta).toContain(`Answered by ${answererName} because`);
  expect(busy).not.toBe(answererName);
});

test('when the picked model fails for another reason, the next model still answers', async ({ page }) => {
  await send(page, 'are you broken?');
  const reply = page.locator('.msg.assistant .body').last();
  await expect(reply).toContainText('working:');
  const answeredBy = (await reply.textContent()).match(/working: (\S+)/)[1];
  expect([...brokenModels]).not.toContain(answeredBy);
});

test('the model asks a question: one click answers it, and the reply goes on', async ({ page }) => {
  await page.locator('#input').fill('pick a colour for the shop');
  await page.locator('#send').click();
  const card = page.locator('.question-card');
  await expect(card.locator('h4')).toHaveText('Which colour?');
  // While Bunny waits for the answer, the hopping bunny says so, with a timer.
  await expect(page.locator('.bunny-working .bunny-word')).toHaveText('Waiting… (arms crossed)');
  await expect(page.locator('.bunny-working .bunny-time')).toHaveText(/\d+s/);
  await page.screenshot({ path: 'test-results/question-card.png' });
  // The recommended choice comes first, with its reason.
  await expect(card.locator('.question-choice').first()).toContainText('Green');
  await expect(card.locator('.question-choice').first()).toContainText('Recommended');
  await expect(card.locator('.question-choice').first()).toContainText('Matches the carrot leaves in the logo');
  await card.getByRole('button', { name: 'Green' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('The person answered: Green');
  await expect(page.locator('.bunny-working')).toHaveCount(0);
  // After the reply, the question stays in the chat with the answer.
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: Green');
  await expect(page.locator('.question-card.is-answered .is-chosen')).toContainText('Green');
});

test('a question can be answered in your own words', async ({ page }) => {
  await page.locator('#input').fill('pick a colour, any');
  await page.locator('#send').click();
  const card = page.locator('.question-card');
  await card.getByLabel('Your answer').fill('Sunset orange');
  await card.getByLabel('Your answer').press('Enter');
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('The person answered: Sunset orange');
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: Sunset orange');
});

// W4-12: a "Bunny asked" card from a limit check ("the same step three times in a row") can be answered while the run waits
const circles = async (page) => {
  await page.locator('#input').fill('go round in circles');
  await page.locator('#send').click();
  const card = page.locator('.question-card:not(.is-answered)');
  await expect(card.locator('h4')).toContainText('three times in a row', { timeout: 20_000 });
  return card;
};

test('W4-12: the repeated-step card: "Stop here" is clickable and ends the work, the card then shows the answer', async ({ page }) => {
  const card = await circles(page);
  await expect(card.getByRole('button', { name: /Stop here/ })).toBeEnabled();
  await card.getByRole('button', { name: /Stop here/ }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: Stop here');
  await expect(page.locator('.question-card.is-answered')).not.toContainText('Not answered');
});

test('W4-12: the repeated-step card: "Keep going" carries on', async ({ page }) => {
  const card = await circles(page);
  await card.getByRole('button', { name: /Keep going/ }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: Keep going');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Finished after all.');
});

test('v0.1.23 B2: the same plan sent three times goes on without a card', async ({ page }) => {
  await page.locator('#input').fill('same plan again');
  await page.locator('#send').click();
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Plan kept.', { timeout: 20_000 });
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.question-card')).toHaveCount(0);
});

test('v0.1.23 B2: the same plan passes once without a card; sent three more times in the same reply, the card comes', async ({ page }) => {
  planCalls = 0;
  await page.locator('#input').fill('same plan forever');
  await page.locator('#send').click();
  const card = page.locator('.question-card:not(.is-answered)');
  await expect(card.locator('h4')).toContainText('three times in a row', { timeout: 20_000 });
  expect(planCalls).toBe(6); // three sent (the first time the third one passes with a note), then three more before the card
  await card.getByRole('button', { name: /Stop here/ }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
});

test('W4-12: typing the answer in the message box ("stop here") answers the waiting card', async ({ page }) => {
  await circles(page);
  await page.locator('#input').fill('stop here.');
  await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: Stop here');
});

test('W4-12: a card nobody answered (the window was reloaded while it waited) says so and offers no dead buttons', async ({ page, request }) => {
  await circles(page);
  // The reload closes the connection; only then does the server save the unanswered card (src/server/app.js askQuestion, then logStep), and the page loads the chat once at startup.
  // A startup that wins that race shows no card and never asks again (proved by delaying the close handler by 1.5 s: this test then failed every time). That app-side race is a v0.1.18 item.
  // Here: reload, wait until the server has the card in the chat, reload again: the state a person's second look finds.
  await page.reload();
  await expect.poll(async () => {
    for (const s of await (await request.get('/api/sessions')).json()) {
      if (JSON.stringify(await (await request.get(`/api/sessions/${s.id}`)).json()).includes('"question":{')) return true;
    }
    return false;
  }, { timeout: 20_000 }).toBe(true);
  await page.reload();
  // the page may take the interrupted turn up again after the first reload and ask once more, so there can be two such cards: the first is the one checked
  const card = page.locator('.question-card.is-answered').first();
  await expect(card).toContainText('Not answered', { timeout: 20_000 });
  await expect(card).toContainText('can no longer be answered');
  await expect(card.getByRole('button')).toHaveCount(0); // the choices are a record, not buttons
});

test('W4-12: typing "keep going please" in the message box carries on', async ({ page }) => {
  await circles(page);
  await page.locator('#input').fill('keep going please');
  await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: keep going please');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Finished after all.');
});

test('W4-12: "yes, but skip the tests" carries on AND the model gets those words', async ({ page }) => {
  await circles(page);
  await page.locator('#input').fill('yes, but skip the tests');
  await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: yes, but skip the tests');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Finished without the tests.');
});

test('W4-12: after Skip the saved card says "You skipped this question." and not that it was never answered', async ({ page }) => {
  const card = await circles(page);
  await card.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  const saved = page.locator('.question-card.is-answered');
  await expect(saved).toContainText('You skipped this question.');
  await expect(saved).not.toContainText('Not answered');
  await page.reload();
  await expect(page.locator('.question-card.is-answered')).toContainText('You skipped this question.', { timeout: 20_000 });
  await expect(page.locator('.question-answer-note')).toHaveCount(0);
});

test('W4-12: "yes, stop" is a stop, not a go-ahead', async ({ page }) => {
  await circles(page);
  await page.locator('#input').fill('yes, stop');
  await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('.question-card.is-answered')).toContainText('You answered: yes, stop');
  await expect(page.locator('.msg.assistant .body').last()).not.toContainText('Finished after all.');
});

test('a model that refuses tools and then fails without them too: the next model answers', async ({ page }) => {
  await send(page, 'are you doubly broken?');
  const reply = page.locator('.msg.assistant .body').last();
  await expect(reply).toContainText('working:');
  const answeredBy = (await reply.textContent()).match(/working: (\S+)/)[1];
  expect(doubleModels.size).toBe(1);
  expect([...doubleModels]).not.toContain(answeredBy);
});
