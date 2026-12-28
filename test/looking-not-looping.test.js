// Looking at a page again is not going round in circles when the page moved or changed: the same call counts as a repeat only when the answer and the picture are the same too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/server/chat.js';

/** Three or four identical calls, each answered by `answer(n)`, then a last word. */
async function run(name, times, answer) {
  let n = 0; let ran = 0; const asked = []; const bodies = [];
  const fetchImpl = async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    const delta = n < times ? { tool_calls: [{ index: 0, id: `c${n}`, function: { name, arguments: '{"direction":"down"}' } }] } : { content: 'done' };
    n += 1;
    return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { status: 200 });
  };
  for await (const _ of streamChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'look' }], fetchImpl, maxToolRounds: 20, tools: [{ type: 'function', function: { name, parameters: {} } }], runTool: async () => answer(ran += 1), onLimit: async (info) => { asked.push(info.kind); return true; } })) { /* words only */ }
  const told = bodies.at(-1).messages.filter((m) => m.role === 'tool' && /got the same answer/.test(m.content)).length;
  return { asked, told };
}

test('three scrolls that move: no question and no note', async () => {
  assert.deepEqual(await run('browser_scroll', 3, (n) => `The page, ${n * 25}% down the page`), { asked: [], told: 0 });
});

test('three scrolls at the bottom: the question', async () => {
  const r = await run('browser_scroll', 3, () => 'The page, 100% down the page');
  assert.deepEqual(r.asked, ['repeat']);
  assert.equal(r.told, 1);
});

test('screenshots of a page that changed are not a repeat; of one that did not, they are', async () => {
  const shot = (url) => ({ content: 'A screenshot of the page.', images: [url] });
  assert.deepEqual(await run('browser_screenshot', 4, (n) => shot(`data:image/png;base64,${n}`)), { asked: [], told: 0 });
  const same = await run('browser_screenshot', 3, () => shot('data:image/png;base64,AA'));
  assert.deepEqual(same.asked, ['repeat']);
  assert.equal(same.told, 1);
});

test('a page that animates: the same look six times in a row asks', async () => {
  const shot = (n) => ({ content: 'A screenshot of the page.', images: [`data:image/png;base64,${n}`] });
  assert.deepEqual((await run('browser_screenshot', 5, shot)).asked, []);
  assert.deepEqual((await run('browser_screenshot', 6, shot)).asked, ['repeat']);
});

test('other tools are judged as before: the same call three times asks', async () => {
  assert.deepEqual((await run('look', 3, (n) => `answer ${n}`)).asked, ['repeat']);
});
