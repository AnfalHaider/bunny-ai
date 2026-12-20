import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startClaude, initRetryPlan, EXPECTED_TOOLS, buildArgs, TOOL_NAME } from '../src/server/engines/claude-code.js';

// LT-1 / E13: when Claude Code's init lists tools Bunny does not expect, Bunny ends that process at once, uses nothing from it, and starts once more fresh with those names added to --disallowedTools.
// The strict check then runs as before. Conditions (Security): plain names only, at most 10, nothing outside the expected set but plain names, no outside MCP tool, restricted mode with a command tool stops at once, one retry, the person is told, the full list is logged.

const FAKE = fileURLToPath(new URL('../src/server/engines/fake-engine.mjs', import.meta.url));
const launcher = [process.execPath, FAKE, 'claude-code'];
const FULL = EXPECTED_TOOLS.full;
const allowAll = async () => ({ allow: true, reason: 'Allowed.' });

async function go(script, { mode = 'full', resumeId = null, abortOnLog = false } = {}) {
  const ac = new AbortController();
  const base = await mkdtemp(join(tmpdir(), 'bunny-e13-'));
  const logFile = join(base, 'starts.jsonl'); const logged = [];
  const r = await startClaude({ cwd: base, prompt: 'do it', home: join(base, 'home'), exe: 'C:\\E\\claude.exe', launcher, mode, resumeId, judge: allowAll, signal: ac.signal, log: (m) => { logged.push(m); if (abortOnLog) ac.abort(); },
    extraEnv: { BUNNY_FAKE_SCRIPT: JSON.stringify(script), BUNNY_FAKE_PROMPT_LOG: logFile } });
  const events = []; for await (const e of r.events) events.push(e);
  let starts = []; try { starts = (await readFile(logFile, 'utf8')).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { /* none */ }
  return { events, starts, logged };
}
const blockedOf = (args) => { const i = args.indexOf('--disallowedTools'); const l = []; for (let k = i + 1; k < args.length && !args[k].startsWith('--'); k += 1) l.push(args[k]); return l; };
const text = (events) => events.filter((e) => e.type === 'text').map((e) => e.delta).join('');

test('E13.pure: the plan: nothing unexpected, a retry with plain names, and every reason to stop', () => {
  assert.deepEqual(initRetryPlan({ listed: [...FULL, 'mcp__bunny__approve'], expected: FULL }), { extra: [] });
  assert.deepEqual(initRetryPlan({ listed: [...FULL, 'NewTool', 'NewTool', 'Other_2'], expected: FULL }), { retry: ['NewTool', 'Other_2'] });
  assert.match(initRetryPlan({ listed: [...FULL, 'bad name'], expected: FULL }).stop, /cannot turn off by name/);
  assert.match(initRetryPlan({ listed: [...FULL, '1abc'], expected: FULL }).stop, /cannot turn off/);
  assert.match(initRetryPlan({ listed: [...FULL, '--x'], expected: FULL }).stop, /cannot turn off/);
  assert.match(initRetryPlan({ listed: [...FULL, 'A'.repeat(65)], expected: FULL }).stop, /cannot turn off/);
  assert.match(initRetryPlan({ listed: [...FULL, ...Array.from({ length: 11 }, (_, i) => `T${i}`)], expected: FULL }).stop, /more than ten/);
  assert.ok(initRetryPlan({ listed: [...FULL, ...Array.from({ length: 10 }, (_, i) => `T${i}`)], expected: FULL }).retry, 'ten is allowed');
  assert.match(initRetryPlan({ listed: [...FULL, 'mcp__other__thing'], expected: FULL }).stop, /another connector/);
  assert.match(initRetryPlan({ listed: [...EXPECTED_TOOLS.restricted, 'Bash', 'NewTool'], expected: EXPECTED_TOOLS.restricted, mode: 'restricted' }).stop, /command tool in restricted mode/);
  assert.match(initRetryPlan({ listed: [...EXPECTED_TOOLS.restricted, 'WebFetch'], expected: EXPECTED_TOOLS.restricted, mode: 'restricted' }).stop, /command tool/);
  assert.ok(TOOL_NAME.test('RemoteTrigger') && !TOOL_NAME.test('a b'));
});

test('E13.args: names added to --disallowedTools are only plain names, and the first start has none of them', () => {
  const base = { mode: 'full', settingsPath: 'S' };
  assert.ok(!blockedOf(buildArgs(base)).includes('NewTool'));
  const args = buildArgs({ ...base, alsoDisallow: ['NewTool', 'bad name', '--settings', 'x;y'] });
  assert.ok(blockedOf(args).includes('NewTool'));
  for (const bad of ['bad name', 'x;y']) assert.ok(!args.includes(bad), `${bad} is never put on a command line`);
  assert.equal(args.filter((a) => a === '--settings').length, 1, 'a flag-shaped name is not passed on');
});

test('E13.retry: an unexpected tool ends the first process, nothing of it is used, and the second start is fresh with the name turned off; the person is told, the server logs the full list', async () => {
  const { events, starts, logged } = await go({ tools: [...FULL, 'NewTool'], obeyDisallow: true, steps: [{ say: 'hello' }] }, { resumeId: 'old-session' });
  assert.equal(starts.length, 2, 'started twice');
  assert.ok(starts[0].args.includes('--resume') && !blockedOf(starts[0].args).includes('NewTool'));
  assert.equal(starts[1].args[starts[1].args.indexOf('--resume') + 1], 'old-session', 'the chat\'s ORIGINAL conversation is resumed, not lost');
  assert.ok(blockedOf(starts[1].args).includes('NewTool'));
  assert.equal(events.filter((e) => e.type === 'session').length, 1, 'one session id, the second one\'s');
  assert.equal((text(events).match(/hello/g) ?? []).length, 1, 'the reply is the second start\'s only');
  assert.ok(!text(events).includes('turned off'), 'the notice is not part of the saved reply text');
  assert.match(events.find((e) => e.type === 'notice').text, /Bunny turned off a tool Claude Code offered that Bunny does not use \(NewTool\) and started again\./);
  assert.equal(events.at(-1).type, 'done');
  assert.equal(logged.length, 1); assert.match(logged[0], /Read, Write.*NewTool.*Turned off for a fresh start: NewTool/);
});

test('E13.fresh: a new chat (no resumeId) stays fresh on the retry', async () => {
  const { starts } = await go({ tools: [...FULL, 'NewTool'], obeyDisallow: true, steps: [{ say: 'hello' }] });
  assert.equal(starts.length, 2);
  for (const st of starts) assert.ok(!st.args.includes('--resume'));
});

test('E13.once: an engine that ignores the block (still lists the tool) is stopped by the strict check after exactly one retry', async () => {
  const { events, starts } = await go({ tools: [...FULL, 'NewTool'], steps: [{ say: 'hello' }] });
  assert.equal(starts.length, 2, 'one retry, no loop');
  const err = events.find((e) => e.type === 'error');
  assert.match(err.message, /does not expect \(NewTool\)/); assert.match(err.message, /switch this chat's engine to Bunny/);
  assert.ok(!text(events).includes('hello'), 'nothing of either start was used');
});

test('E13.stop: restricted mode with a command tool, an outside MCP tool, a name that is not plain and eleven names each stop at once: one start, never a retry', async () => {
  for (const [label, script, mode, re] of [
    ['restricted + Bash', { tools: [...EXPECTED_TOOLS.restricted, 'Bash'], obeyDisallow: true, steps: [] }, 'restricted', /does not expect \(Bash\)/],
    ['outside mcp', { tools: [...FULL, 'mcp__other__x'], obeyDisallow: true, steps: [] }, 'full', /does not expect \(mcp__other__x\)/],
    ['not a plain name', { tools: [...FULL, 'bad name'], obeyDisallow: true, steps: [] }, 'full', /does not expect \(bad name\)/],
    ['eleven names', { tools: [...FULL, ...Array.from({ length: 11 }, (_, i) => `T${i}`)], obeyDisallow: true, steps: [] }, 'full', /does not expect/],
  ]) {
    const { events, starts, logged } = await go(script, { mode });
    assert.equal(starts.length, 1, `${label}: one start`);
    assert.match(events.find((e) => e.type === 'error').message, re, label);
    assert.equal(logged.length, 0, `${label}: nothing turned off`);
    assert.ok(!events.some((e) => e.type === 'notice'), label);
  }
});

test('E13.clean: a list with nothing unexpected is one start and no note', async () => {
  const { events, starts } = await go({ obeyDisallow: true, steps: [{ say: 'hello' }] });
  assert.equal(starts.length, 1); assert.equal(text(events), 'hello'); assert.equal(events.at(-1).type, 'done');
});

test('E13.stop-wins: a Stop that arrives while Bunny is about to restart wins: no second process is started and nothing is switched back on', async () => {
  const { events, starts } = await go({ tools: [...FULL, 'NewTool'], obeyDisallow: true, steps: [{ say: 'hello' }] }, { abortOnLog: true });
  assert.equal(starts.length, 1, 'no second start after the Stop');
  assert.ok(!text(events).includes('hello'));
  assert.ok(!events.some((e) => e.type === 'notice'), 'no notice: nothing was restarted');
  assert.ok(!events.some((e) => e.type === 'done'), 'the run did not carry on');
});
