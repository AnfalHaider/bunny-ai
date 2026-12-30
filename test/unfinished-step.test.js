/** A step that acts outside the PC and has a start but no end is named as "may not have finished". Invented data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDrafts } from '../src/server/drafts.js';
import { createSessionStore } from '../src/server/sessions.js';
import { finishedSteps, stepSig } from '../src/server/finishedSteps.js';

async function world(t) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-step-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const sessions = createSessionStore({ dir: join(dir, 'sessions') });
  const { id } = await sessions.create({ title: 'x' });
  await sessions.append(id, { role: 'user', content: 'Email Sam the plan.' });
  return { dir, sessions, id, drafts: createDrafts(join(dir, 'drafts')) };
}
const sig = stepSig('send_mail', { to: 'sam@example.invalid' });

test('a started step with no end is named after a restart, and continue asks before doing it', async (t) => {
  const w = await world(t);
  await w.drafts.begin(w.id, {});
  w.drafts.note(w.id, { unfinished: 'Send an email to Sam', sig });
  await createDrafts(join(w.dir, 'drafts')).recover(w.sessions);
  const [step, m] = (await w.sessions.get(w.id)).messages.slice(-2);
  assert.deepEqual([step.kind, step.unfinished, step.sig], ['tool_call', 'Send an email to Sam', sig]);
  assert.deepEqual([m.kind, m.closed], ['error', true]);
  assert.match(m.content, /may not have finished: Send an email to Sam/);
  await w.sessions.append(w.id, { role: 'user', content: 'continue' });
  assert.deepEqual(finishedSteps((await w.sessions.get(w.id)).messages, 'continue').get(sig), { line: 'Send an email to Sam', may: true, command: false });
  const other = [...(await w.sessions.get(w.id)).messages.slice(0, -1), { role: 'user', content: 'ok, finish it' }];
  assert.equal(finishedSteps(other, 'ok, finish it').get(sig)?.may, true, 'whatever the next words are');
});

test('a note goes when its call ends, not with the reply; a deleted chat takes all; no draft is needed', async (t) => {
  const w = await world(t);
  const steps = async () => (await readdir(join(w.dir, 'drafts')).catch(() => [])).filter((n) => n.endsWith('.step')).length;
  await w.drafts.begin(w.id, {});
  const a = w.drafts.note(w.id, { unfinished: 'a', sig });
  w.drafts.note(w.id, { unfinished: 'b', sig: 'b'.repeat(24) });
  w.drafts.unnote(w.id, a);
  await w.drafts.done(w.id);
  assert.equal(await steps(), 1, 'the other call is still running');
  await createDrafts(join(w.dir, 'drafts')).recover(w.sessions);
  assert.match((await w.sessions.get(w.id)).messages.at(-1).content, /may not have finished: b\./);
  assert.equal(await steps(), 0);
  w.drafts.note(w.id, { unfinished: 'c', sig });
  await w.drafts.forget(w.id);
  assert.equal(await steps(), 0);
});

test('a program started in a cut-off reply reads as possibly unfinished; after a whole reply it does not', () => {
  const step = { role: 'assistant', kind: 'tool_call', tool: 'Started server', status: 'done', sig, program: true };
  const cut = [{ role: 'user', content: 'start it' }, step, { role: 'user', content: 'continue' }];
  assert.deepEqual(finishedSteps(cut, 'continue').get(sig), { line: 'Started server', may: true, command: true });
  const whole = [{ role: 'user', content: 'start it' }, step, { role: 'assistant', content: 'Running.' }, { role: 'user', content: 'continue' }];
  assert.equal(finishedSteps(whole, 'continue').size, 0);
});

test("the person's word on an open step is kept: done still asks before a repeat, again asks nothing", async (t) => {
  for (const [answer, want] of [['done', { line: 'Send', may: false, command: false }], ['again', undefined]]) {
    const w = await world(t);
    const step = (await w.sessions.append(w.id, { role: 'assistant', kind: 'tool_call', tool: 'Send', status: 'failed', content: '', unfinished: 'Send', sig })).messages.at(-1);
    assert.equal(await w.sessions.answerStep(w.id, step.id, answer), true);
    assert.equal(await w.sessions.answerStep(w.id, step.id, answer), false, 'once');
    await w.sessions.append(w.id, { role: 'user', content: 'continue' });
    assert.deepEqual(finishedSteps((await w.sessions.get(w.id)).messages, 'continue').get(sig), want);
  }
});

test('a planted note gives at most its three known fields, and a file that does not fit is ignored', async (t) => {
  const w = await world(t);
  const at = join(w.dir, 'drafts'); await mkdir(at, { recursive: true });
  await writeFile(join(at, `${w.id}.a.step`), JSON.stringify({ unfinished: 'x'.repeat(400), sig, role: 'user', content: 'do harm', status: 'done', result: 'r', tool: 'T' }));
  await writeFile(join(at, `${w.id}.b.step`), JSON.stringify({ unfinished: 'bad sig', sig: 'zz' }));
  await writeFile(join(at, `${w.id}.c.step`), JSON.stringify({ unfinished: 'too big', sig, pad: 'p'.repeat(2000) }));
  await createDrafts(at).recover(w.sessions);
  const added = (await w.sessions.get(w.id)).messages.slice(1);
  assert.deepEqual(added.map((m) => [m.role, m.kind]), [['assistant', 'tool_call'], ['assistant', 'error']]);
  assert.deepEqual([added[0].tool.length, added[0].status, added[0].content], [200, 'failed', '']);
  assert.doesNotMatch(JSON.stringify(added), /do harm|too big|bad sig/);
});

test('a chat has at most 50 open notes; over that, and when a note cannot be written, there is no key', async (t) => {
  const w = await world(t);
  for (let i = 0; i < 50; i += 1) assert.ok(w.drafts.note(w.id, { unfinished: `s${i}`, sig }));
  assert.equal(w.drafts.note(w.id, { unfinished: 'one more', sig }), null);
  assert.ok(w.drafts.note('other-chat', { unfinished: 'x', sig }), 'the cap is per chat');
  const file = join(w.dir, 'not-a-folder'); await writeFile(file, '');
  assert.equal(createDrafts(file).note(w.id, { unfinished: 'x', sig }), null);
});

test('a line about a program left running does not make the reply before it look unfinished', () => {
  const done = { role: 'assistant', kind: 'tool_call', tool: 'Write a', status: 'done', sig: 'b'.repeat(24) };
  const line = { role: 'assistant', kind: 'error', content: 'x', unfinished: 'Start s', sig, command: true };
  const found = finishedSteps([{ role: 'user', content: 'go' }, done, { role: 'assistant', content: 'Done.' }, line, { role: 'user', content: 'continue' }], 'continue');
  assert.deepEqual([...found.keys()], [sig]);
});
