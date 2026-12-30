// A private chat with no network asks the models on this PC one after another until one answers, also when the network drops under the send.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ui = (await readFile(new URL('../src/ui/chat.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const source = /\n(async function firstAnswer\([^]*?\n\})\n/.exec(ui)?.[1];
const firstAnswer = source ? new Function(`return (${source})`)() : null;

test('models are asked in turn until one answers, is stopped, or has said something', async () => {
  const run = async (results) => {
    const asked = [];
    const out = await firstAnswer(results.map((_, i) => i), async (pick) => { asked.push(pick); return results[pick]; });
    return { asked, out };
  };
  const failed = { errorCode: 'local.memory', assembled: '' };
  assert.deepEqual((await run([failed, { assembled: 'Hi' }, failed])).asked, [0, 1]);
  assert.deepEqual((await run([failed, failed])).asked, [0, 1]);
  assert.deepEqual((await run([{ errorCode: 'network', assembled: 'Half' }, failed])).asked, [0]);
  assert.deepEqual((await run([{ aborted: true, assembled: '' }, failed])).asked, [0]);
});

test('the private chat uses it, before a send and after the network drops', () => {
  const branch = ui.slice(ui.indexOf('  if (state.incognito) {\n    state.messages.push'), ui.indexOf('  if (!state.sessionId) {\n    const session'));
  assert.match(branch, /firstAnswer\(offlineLocal, ask\)/);
  assert.match(branch, /await networkDown\(\{ failed: true \}\)/);
  assert.doesNotMatch(branch, /offlineLocal\?\.\[0\]/);
});
