import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, post, json } from './helpers.js';

// E10 (live-test audit): a hook that held the message up (2 s or more) or failed shows as a step of the reply, not only in the hook's own record. Fake upstream; invented profile.
async function chatWith(t, hooks) {
  const { base } = await startApp(t);
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000' });
  for (const h of hooks) assert.equal((await post(base, '/api/hooks', { event: 'message.sent', enabled: true, ...h })).status, 200);
  const { body: session } = await post(base, '/api/sessions', { title: 'Hooks' });
  const text = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'hello', providerId: 'openai', model: 'test-model-1', workMode: 'chat' }) }).then((r) => r.text());
  const steps = text.split('\n\n').filter((b) => /^event: tool/m.test(b)).map((b) => JSON.parse(/^data: (.+)$/m.exec(b)[1]));
  const saved = (await json(base, `/api/sessions/${session.id}`)).body.messages.filter((m) => m.kind === 'tool_call');
  return { steps, saved, base };
}

test('a hook that fails shows as a failed step with the reason, in the stream and in the saved chat', async (t) => {
  const { steps, saved } = await chatWith(t, [{ name: 'Notify', command: 'node -e "console.error(\'boom\'); process.exit(3)"' }]);
  const step = steps.find((s) => /^Hook "Notify"/.test(s.tool));
  assert.ok(step, JSON.stringify(steps));
  assert.equal(step.status, 'failed');
  assert.match(step.result, /The hook failed after [\d.]+ s: .*boom/);
  assert.ok(saved.some((m) => /^Hook "Notify"/.test(m.tool) && m.status === 'failed'), 'it is kept with the chat');
});

test('a slow hook (2 s or more) shows how long the message waited; a quick one that works shows nothing', async (t) => {
  const { steps } = await chatWith(t, [{ name: 'Quick', command: 'node -e "process.exit(0)"' }, { name: 'Slow', command: 'node -e "setTimeout(() => {}, 2300)"' }]);
  assert.ok(!steps.some((s) => /Hook "Quick"/.test(s.tool)), 'a quick hook that works is silent');
  const slow = steps.find((s) => /Hook "Slow"/.test(s.tool));
  assert.ok(slow);
  assert.equal(slow.status, 'done');
  assert.match(slow.result, /The hook took (2|3)\.\d s, and the message waited for it\./);
});
