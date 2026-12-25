import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post } from './helpers.js';
import { describeBrowserTool, elementNumber, normaliseBrowserArgs } from '../src/server/browserTools.js';
import { createScreenGuard, INVENTORY_RULES, STAY_ON_TASK_RULES, wallMessage } from '../src/server/screenSafety.js';

// v0.1.20, from a live run on 0.1.19 (invented pages only): (1) the element number sent under another name or form, (3) the address before a sign-in wall reopened after the person answers,
// (2) and (4) the guidance for "all pages" jobs and for staying with the named sources, and the sign-in question that points at the browser panel.

test('elementNumber: an integer, a numeric string, "[13]", "#13", "(13)", "element 13"; nothing else', () => {
  for (const v of [13, 13.0, '13', ' 13 ', '[13]', '#13', '(13)', 'element 13', 'Element [13]']) assert.equal(elementNumber(v), 13, JSON.stringify(v));
  for (const v of [-1, 1.5, '', 'abc', '13abc', '1 3', null, undefined, {}, [], true, '99999999']) assert.equal(elementNumber(v), null, JSON.stringify(v));
});

test('normaliseBrowserArgs: ref under ref, element, id, index, number, element_id; every form; the rest of the call is untouched', () => {
  for (const key of ['ref', 'element', 'id', 'index', 'number', 'element_id']) {
    assert.deepEqual(normaliseBrowserArgs('browser_click', { [key]: '[13]' }).ref, 13, key);
    assert.equal(normaliseBrowserArgs('browser_type', { [key]: 13, text: 'hi', submit: true }).text, 'hi');
  }
  assert.equal(normaliseBrowserArgs('browser_click', { element: '#7' }).ref, 7);
  assert.equal(normaliseBrowserArgs('browser_click', { ref: 'x', id: 4 }).ref, 4, 'the first key that holds a number wins');
  assert.equal(normaliseBrowserArgs('browser_type', { element_id: '5', text: 'a', submit: true }).submit, true);
  // none present: no ref at all (never a made-up one)
  for (const args of [{}, { text: 'x' }, { ref: null }, { ref: 'next' }, null, undefined, 'x']) assert.equal('ref' in normaliseBrowserArgs('browser_click', args), false, JSON.stringify(args));
  // other tools are not touched
  const open = { url: 'https://example.com', id: 5 };
  assert.equal(normaliseBrowserArgs('browser_open', open), open);
});

test('the card and the log say "Click element ?" when there is no number, never "undefined"', () => {
  assert.equal(describeBrowserTool('browser_click', {}), 'Click element ?');
  assert.equal(describeBrowserTool('browser_type', { submit: true }), 'Type into element ? and press Enter');
  assert.equal(describeBrowserTool('browser_click', { ref: 13 }), 'Click element 13');
  assert.doesNotMatch(describeBrowserTool('browser_click', normaliseBrowserArgs('browser_click', { target: 'x' })), /undefined/);
});

test('no element number: the call is refused with what to send, and nothing is done', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://example.test/', title: 'x', text: 'x', elements: [{ ref: 13, kind: 'button', label: 'More' }] });
  assert.equal(g.checkPanel('browser_click', normaliseBrowserArgs('browser_click', { target: 'More' })), 'Nothing was done: browser_click needs {"ref": <number from browser_read>}; your call had no element number.');
  assert.match(g.checkPanel('browser_type', normaliseBrowserArgs('browser_type', { text: 'x' })), /^Nothing was done: browser_type needs \{"ref": <number from browser_read>, "text": "\.\.\."\}; your call had no element number\.$/);
  // the same number under another name now passes the check that refused it before
  assert.equal(g.checkPanel('browser_click', normaliseBrowserArgs('browser_click', { element: '[13]' })), null);
  assert.match(g.checkPanel('browser_click', normaliseBrowserArgs('browser_click', { element: '#99' })), /Element 99 is not in the last read/, 'a number that is not on the page is still refused');
});

test('the sign-in question points at the browser panel, in the wall message and in the model\'s rules', () => {
  assert.match(wallMessage({ kind: 'login', host: 'instagram.com', why: 'a sign-in page' }), /please sign in in the browser panel on the right, then tell me/);
  assert.match(wallMessage({ kind: 'captcha', host: 'instagram.com', why: 'a CAPTCHA' }), /please do the check in the browser panel on the right/);
  assert.doesNotMatch(wallMessage({ kind: 'login', host: 'a.test', why: 'x' }), /own browser/);
});

test('the guidance: an "all pages" job lists first and collects after; the task\'s own sources are kept', () => {
  assert.match(INVENTORY_RULES, /all, every or each/);
  assert.match(INVENTORY_RULES, /search each place/i);
  assert.match(INVENTORY_RULES, /official one, a branch or a fan page/);
  assert.match(INVENTORY_RULES, /out\/pages\.md/);
  assert.doesNotMatch(INVENTORY_RULES, /update_tasks/); // v0.1.23: the list is optional; the file is the record
  assert.match(INVENTORY_RULES, /first search hit is a candidate/);
  assert.match(INVENTORY_RULES, /Cover every chosen item/);
  assert.match(INVENTORY_RULES, /counter above what you read/);
  assert.match(INVENTORY_RULES, /Load more, Show more, Next or Older/);
  assert.match(INVENTORY_RULES, /how many were not read and why/);
  assert.match(INVENTORY_RULES, /limits section/);
  assert.match(STAY_ON_TASK_RULES, /Stay with the sources the task names/);
  assert.match(STAY_ON_TASK_RULES, /no code wikis/);
  assert.match(STAY_ON_TASK_RULES, /need their own sign-in when the platform itself is open/);
  assert.match(STAY_ON_TASK_RULES, /say what is blocked and ask/);
});

// ---- a whole reply against the real server, with the browser panel stood in for ----
async function model(t, plan) {
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const messages = JSON.parse(raw).messages;
      const lastUser = messages.map((m) => m.role).lastIndexOf('user');
      const toolsThisTurn = messages.slice(lastUser + 1).filter((m) => m.role === 'tool').length;
      const userText = String(messages[lastUser]?.content ?? '');
      const c = plan(userText, toolsThisTurn);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = c ? { tool_calls: [{ index: 0, id: `c${toolsThisTurn}`, function: { name: c.name, arguments: JSON.stringify(c.args) } }] } : { content: 'done' };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  return `http://127.0.0.1:${server.address().port}/v1`;
}

async function chatWith(t, plan, panel) {
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: await model(t, plan) });
  const { body: session } = await post(base, '/api/sessions', { title: 'panel' });
  const actions = [];
  const say = async (content) => {
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'chat', browserControl: true }) });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const tools = [];
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1]; const data = /^data: (.*)$/m.exec(block)?.[1];
        if (!event || !data) continue;
        const d = JSON.parse(data);
        if (event === 'tool') tools.push(d);
        if (event === 'browser') { actions.push({ action: d.action, args: d.args }); await fetch(`${base}/api/sessions/${session.id}/browser/${d.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(panel(d.action, d.args)) }); }
        if (event === 'permission') await fetch(`${base}/api/sessions/${session.id}/permission/${d.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allowed: true }) });
      }
    }
    return tools;
  };
  return { say, actions };
}

const PAGE = 'https://site.example.test/brand-page';
const HOME = 'https://site.example.test/home';
const page = (url, text, elements = [{ ref: 1, kind: 'button', label: 'More' }, { ref: 2, kind: 'button', label: 'Next' }]) => ({ page: { url, title: 'Invented', text, elements } });

test('a click that names the element number another way is done, with the number the page gave', async (t) => {
  let current = PAGE;
  const panel = (action) => (action === 'open' ? page(PAGE, 'the page') : action === 'read' ? { url: current, ...page(current, 'the page') } : { ...page(current, 'clicked'), note: 'Clicked.' });
  const chat = await chatWith(t, (user, n) => [{ name: 'browser_open', args: { url: PAGE } }, { name: 'browser_read', args: {} }, { name: 'browser_click', args: { element: '[2]' } }][n] ?? null, panel);
  const tools = await chat.say('open the page and click Next');
  const click = chat.actions.find((a) => a.action === 'click');
  assert.ok(click, `the click reached the panel; actions: ${JSON.stringify(chat.actions.map((a) => a.action))}`);
  assert.equal(click.args.ref, 2);
  assert.ok(!tools.some((x) => /undefined/.test(JSON.stringify(x))), 'no step says undefined');
});

test('a click with no element number at all is refused with the words to send, shows "?" and does nothing', async (t) => {
  const panel = (action) => (action === 'read' ? { url: PAGE, ...page(PAGE, 'the page') } : page(PAGE, 'the page'));
  const chat = await chatWith(t, (user, n) => [{ name: 'browser_open', args: { url: PAGE } }, { name: 'browser_read', args: {} }, { name: 'browser_click', args: { label: 'Next' } }][n] ?? null, panel);
  const tools = await chat.say('click Next');
  assert.equal(chat.actions.some((a) => a.action === 'click'), false, 'nothing was clicked');
  const refused = tools.find((x) => x.status === 'denied');
  assert.ok(refused, 'the step shows as refused');
  assert.match(refused.tool, /^Click element \?$/);
  assert.match(refused.result, /browser_click needs \{"ref": <number from browser_read>\}; your call had no element number/);
});

test('after the person answers a sign-in question, Bunny reopens the address it was on before the wall, then reads (not the feed the site sent the panel to)', async (t) => {
  let current = HOME; let signedIn = false;
  const panel = (action, args) => {
    if (action === 'open') { current = args.url; return signedIn ? page(current, 'the brand page') : { page: { url: 'https://site.example.test/login?next=/brand-page', title: 'Log in', text: 'Please sign in to continue', elements: [{ ref: 1, kind: 'input (password)', label: 'Password' }] } }; }
    return page(current, current === HOME ? 'your own feed' : 'the brand page');
  };
  const chat = await chatWith(t, (user, n) => (/signed in/.test(user) ? [{ name: 'browser_read', args: {} }][n] : [{ name: 'browser_open', args: { url: PAGE } }][n]) ?? null, panel);
  await chat.say('open the brand page');
  const before = chat.actions.length;
  signedIn = true; current = HOME; // the person signed in; the site sent the panel to its home feed
  await chat.say('I signed in');
  const after = chat.actions.slice(before);
  assert.deepEqual(after.map((a) => a.action), ['open', 'read'], 'it went back first, then read');
  assert.equal(after[0].args.url, PAGE, 'to the address it was on before the wall');
});

test('the address is reopened once: a second read does not open it again', async (t) => {
  let current = HOME; let signedIn = false;
  const panel = (action, args) => {
    if (action === 'open') { current = args.url; return signedIn ? page(current, 'brand') : { page: { url: 'https://site.example.test/login', title: 'Log in', text: 'Please sign in to continue', elements: [] } }; }
    return page(current, 'x');
  };
  const chat = await chatWith(t, (user, n) => (/signed in/.test(user) ? [{ name: 'browser_read', args: {} }, { name: 'browser_read', args: {} }][n] : [{ name: 'browser_open', args: { url: PAGE } }][n]) ?? null, panel);
  await chat.say('open the brand page');
  const before = chat.actions.length;
  signedIn = true; current = HOME;
  await chat.say('I signed in');
  assert.deepEqual(chat.actions.slice(before).map((a) => a.action), ['open', 'read', 'read']);
});

test('when the model opens an address of its own after the answer, Bunny does not also reopen the old one; and with no wall nothing is reopened', async (t) => {
  let current = HOME; let signedIn = false;
  const panel = (action, args) => {
    if (action === 'open') { current = args.url; return signedIn || !/brand-page/.test(args.url) ? page(current, 'x') : { page: { url: 'https://site.example.test/login', title: 'Log in', text: 'Please sign in to continue', elements: [] } }; }
    return page(current, 'x');
  };
  const own = 'https://site.example.test/other';
  const chat = await chatWith(t, (user, n) => (/signed in/.test(user) ? [{ name: 'browser_open', args: { url: own } }, { name: 'browser_read', args: {} }][n] : /plain/.test(user) ? [{ name: 'browser_open', args: { url: own } }][n] : [{ name: 'browser_open', args: { url: PAGE } }][n]) ?? null, panel);
  await chat.say('open the brand page');
  let before = chat.actions.length;
  signedIn = true;
  await chat.say('I signed in');
  assert.deepEqual(chat.actions.slice(before).map((a) => `${a.action} ${a.args?.url ?? ''}`.trim()), [`open ${own}`, 'read']);
  before = chat.actions.length;
  await chat.say('plain open');
  await chat.say('I signed in');
  assert.deepEqual(chat.actions.slice(before).map((a) => a.action), ['open', 'open', 'read'], 'no extra reopen: only the two the model asked for and its read');
});

// v0.1.20 (live test 00): "Sign in to see comments" on one part of a page refused every click, even a plain link away from it.
test('a sign-in notice on a page: a plain link away is allowed; a sign-in control, typing, and a bot check still stop', () => {
  const page = { url: 'http://127.0.0.1:5810/clips/c3.html', title: 'Tasting panel (video)', text: '880 likes 31 comments Comments Sign in to see comments.',
    elements: [{ ref: 1, kind: 'link', label: 'Back to clips' }, { ref: 2, kind: 'link', label: 'Sign in' }, { ref: 3, kind: 'button', label: 'Home' }, { ref: 4, kind: 'field', label: 'Search' }] };
  const g = createScreenGuard();
  assert.equal(g.sawPage(page)?.kind, 'login');
  g.beginCall(2);
  assert.equal(g.checkPanel('browser_click', { ref: 1 }), null, 'a plain link to another page goes ahead');
  assert.match(g.checkPanel('browser_click', { ref: 2 }), /showing a sign-in page/, 'the Sign in link is refused');
  assert.match(g.checkPanel('browser_click', { ref: 3 }), /showing a sign-in page/, 'only links, not buttons');
  assert.match(g.checkPanel('browser_type', { ref: 4, text: 'x' }), /showing a sign-in page/, 'typing is refused');
  const bot = createScreenGuard();
  bot.sawPage({ url: 'https://example.com/', title: 'x', text: 'Select all images with a bus', elements: [{ ref: 1, kind: 'link', label: 'Home' }] });
  bot.beginCall(2);
  assert.match(bot.checkPanel('browser_click', { ref: 1 }), /CAPTCHA or bot check/, 'a bot check stops every click');
});
