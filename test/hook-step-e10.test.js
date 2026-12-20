import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, post, json } from './helpers.js';

// E10 (live-test audit, with Security's changes): a hook that held the message up (2 s or more) or failed shows as a step of the reply. The step never carries command text or what the hook
// printed (it can hold a token), and an incognito chat saves nothing. Fake upstream; invented profile.
const TOKEN = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789';

async function chatWith(t, hooks, { incognito = false } = {}) {
  const { base } = await startApp(t);
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000' });
  for (const h of hooks) assert.equal((await post(base, '/api/hooks', { event: 'message.sent', enabled: true, ...h })).status, 200);
  const { body: session } = await post(base, '/api/sessions', { title: 'Hooks', ...(incognito ? { incognito: true } : {}) });
  const text = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'hello', providerId: 'openai', model: 'test-model-1', workMode: 'chat' }) }).then((r) => r.text());
  const steps = text.split('\n\n').filter((b) => /^event: tool/m.test(b)).map((b) => JSON.parse(/^data: (.+)$/m.exec(b)[1]));
  const chat = (await json(base, `/api/sessions/${session.id}`)).body;
  return { text, steps, chat, saved: chat.messages.filter((m) => m.kind === 'tool_call'), all: JSON.stringify(chat) };
}

test('a hook that fails shows as a failed step by its name, with a fixed sentence, in the stream and in the saved chat', async (t) => {
  const { steps, saved } = await chatWith(t, [{ name: 'Notify', command: 'node -e "console.error(\'boom\'); process.exit(3)"' }]);
  const step = steps.find((s) => /^Hook "Notify"/.test(s.tool));
  assert.ok(step, JSON.stringify(steps));
  assert.equal(step.status, 'failed');
  assert.match(step.result, /^The hook failed after [\d.]+ s; its output is in Settings, Hooks\.$/);
  assert.doesNotMatch(JSON.stringify(step), /boom/, 'what the hook printed is not in the step');
  assert.ok(saved.some((m) => /^Hook "Notify"/.test(m.tool) && m.status === 'failed'), 'it is kept with the chat');
});

test('a token in the hook command and in its stderr is in neither the stream nor the saved chat; a name that looks like a key is "Hook 1"', async (t) => {
  const { text, all, steps } = await chatWith(t, [
    { name: 'Push', command: `node -e "console.error('${TOKEN}'); process.exit(2)" --token ${TOKEN}` },
    { name: TOKEN, command: 'node -e "process.exit(1)"' },
  ]);
  assert.ok(!text.includes(TOKEN), 'not in the stream');
  assert.ok(!all.includes(TOKEN), 'not in the saved chat');
  assert.ok(steps.some((s) => /^Hook "Push" \(message\.sent\)$/.test(s.tool)));
  assert.ok(steps.some((s) => /^Hook 2 \(message\.sent\)$/.test(s.tool)), 'a name that looks like a key becomes its number');
  assert.ok(!text.includes('--token'), 'no command text either');
});

test('a slow hook (2 s or more) shows how long the message waited; a quick one that works shows nothing', async (t) => {
  const { steps } = await chatWith(t, [{ name: 'Quick', command: 'node -e "process.exit(0)"' }, { name: 'Slow', command: 'node -e "setTimeout(() => {}, 2300)"' }]);
  assert.ok(!steps.some((s) => /Hook "Quick"/.test(s.tool)), 'a quick hook that works is silent');
  const slow = steps.find((s) => /Hook "Slow"/.test(s.tool));
  assert.ok(slow);
  assert.equal(slow.status, 'done');
  assert.match(slow.result, /The hook took (2|3)\.\d s, and the message waited for it\./);
});

test('an incognito chat saves no hook step (the person still sees it while it happens)', async (t) => {
  const { steps, saved } = await chatWith(t, [{ name: 'Notify', command: 'node -e "process.exit(3)"' }], { incognito: true });
  assert.ok(steps.some((s) => /^Hook "Notify"/.test(s.tool)));
  assert.equal(saved.length, 0);
});
