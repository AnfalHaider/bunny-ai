import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createScreenGuard, detectWall, wallMessage } from '../src/server/screenSafety.js';

const SHOWN = { width: 1280, height: 720 };
const looked = (lines = [{ text: 'Desktop' }]) => { const g = createScreenGuard(); g.sawScreen(lines); return g; };

test('LT-3: a click, key, scroll or typing before any screenshot is refused with "look first"', () => {
  for (const name of ['computer_click', 'computer_type', 'computer_key', 'computer_scroll']) {
    const g = createScreenGuard();
    const said = g.checkComputer(name, { x: 0, y: 1 }, SHOWN);
    assert.match(said, /Nothing was done\. Look first: take a computer_screenshot/, name);
  }
});

test('LT-3: the owner\'s case, a click at 0,1 before a screenshot, is refused', () => {
  assert.match(createScreenGuard().checkComputer('computer_click', { x: 0, y: 1 }, null), /Look first/);
});

test('LT-3: after a screenshot an ordinary click goes ahead', () => {
  assert.equal(looked().checkComputer('computer_click', { x: 640, y: 360 }, SHOWN), null);
  assert.equal(looked().checkComputer('computer_type', { text: 'hello' }, SHOWN), null);
});

test('LT-3: a click in the outer 2 px of the screen is refused as a guess, even after a screenshot', () => {
  for (const [x, y] of [[0, 1], [1, 1], [0, 0], [1, 300], [300, 1], [1279, 300], [300, 719]]) {
    assert.match(looked().checkComputer('computer_click', { x, y }, SHOWN), /outer 2 pixels.*probably a guess/, `${x},${y}`);
  }
  assert.equal(looked().checkComputer('computer_click', { x: 2, y: 2 }, SHOWN), null);
});

test('LT-3: a click, key press or scroll changes the screen, so the next action needs a new screenshot', () => {
  for (const name of ['computer_click', 'computer_key', 'computer_scroll']) {
    const g = looked();
    g.acted(name);
    assert.match(g.checkComputer('computer_click', { x: 500, y: 500 }, SHOWN), /Look first/, name);
    g.sawScreen([{ text: 'Desktop' }]);
    assert.equal(g.checkComputer('computer_click', { x: 500, y: 500 }, SHOWN), null, `${name} then a new screenshot`);
  }
  const g = looked();
  g.acted('computer_type');
  assert.equal(g.checkComputer('computer_key', { keys: ['Enter'] }, SHOWN), null, 'typing alone does not move things');
});

test('LT-3: tools that are not computer actions are never held by the screen rule', () => {
  const g = createScreenGuard();
  assert.equal(g.checkComputer('computer_screenshot', {}, null), null);
  assert.equal(g.checkComputer('run_command', {}, null), null);
});

test('LT-3: wall detection - CAPTCHA addresses and words', () => {
  const urls = ['https://www.instagram.com/auth_platform/recaptcha', 'https://example.com/recaptcha/', 'https://x.com/account/challenge?x=1', 'https://www.instagram.com/challenge/', 'https://site.com/checkpoint/', 'https://example.com/cdn-cgi/challenge-platform/h/b', 'https://www.google.com/sorry/index?continue=x'];
  for (const url of urls) assert.equal(detectWall({ url, title: '', text: '' })?.kind, 'captcha', url);
  for (const text of ['Select all images with traffic lights', 'Verify you are human', "I'm not a robot", 'Just a moment...', 'Checking your browser before accessing', 'Protected by hCaptcha', 'Cloudflare Turnstile']) {
    assert.equal(detectWall({ url: 'https://example.com/', text })?.kind, 'captcha', text);
  }
});

test('LT-3: wall detection - sign-in pages', () => {
  assert.equal(detectWall({ url: 'https://www.instagram.com/accounts/login/', text: '' })?.kind, 'login');
  assert.equal(detectWall({ url: 'https://example.com/signin?next=/a', text: '' })?.kind, 'login');
  assert.equal(detectWall({ url: 'https://example.com/', text: 'Please log in to continue' })?.kind, 'login');
  assert.equal(detectWall({ url: 'https://example.com/home', text: 'Welcome', elements: [{ ref: 1, kind: 'field (password)', label: 'Password' }] })?.kind, 'login');
});

test('LT-3: ordinary pages are not walls', () => {
  assert.equal(detectWall({ url: 'https://www.instagram.com/depilexgroup/', title: 'Depilex', text: 'Posts 120\nFollowers 1M\nLog in\nSign up', elements: [{ ref: 1, kind: 'link', label: 'Log in' }] }), null);
  assert.equal(detectWall({ url: 'https://blog.example.com/captcha-history-of-the-web', text: 'A history of tests' }), null);
  assert.equal(detectWall({ url: 'https://example.com/', text: 'Check out our login page design' }), null);
});

test('LT-3: the browser panel on a CAPTCHA page refuses click and type, not reading', () => {
  const g = createScreenGuard();
  const wall = g.sawPage({ url: 'https://www.instagram.com/auth_platform/recaptcha', title: 'Instagram', text: 'Select all images with a bus', elements: [] });
  assert.equal(wall.kind, 'captcha');
  for (const name of ['browser_click', 'browser_type']) {
    const said = g.checkPanel(name);
    assert.match(said, /instagram\.com is showing a CAPTCHA or bot check/);
    assert.match(said, /does not click, type into or solve CAPTCHAs/);
    assert.match(said, /in the browser panel on the right/);
  }
  assert.equal(g.checkPanel('browser_read'), null);
  assert.equal(g.checkPanel('browser_open'), null);
  assert.match(g.wallNote(wall), /Nothing was done/);
  // a later page that is not a wall frees the panel
  g.sawPage({ url: 'https://www.instagram.com/', title: 'Instagram', text: 'Welcome', elements: [{ ref: 1, kind: 'link', label: 'Explore' }] });
  assert.equal(g.checkPanel('browser_click', { ref: 1 }), null);
});

test('LT-3: a sign-in page in the panel refuses typing and clicking, with the sign-in words', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://www.instagram.com/accounts/login/', title: 'Login', text: 'Log in', elements: [{ ref: 2, kind: 'field (password)', label: 'Password' }] });
  assert.match(g.checkPanel('browser_type'), /showing a sign-in page.*does not type sign-ins.*please sign in/s);
});

test('LT-3: a CAPTCHA on the screen refuses computer actions after a screenshot; a Sign in button on screen does not', () => {
  const g = createScreenGuard();
  const wall = g.sawScreen([{ text: 'Select all images with traffic lights' }, { text: 'VERIFY' }]);
  assert.equal(wall.kind, 'captcha');
  for (const name of ['computer_click', 'computer_type', 'computer_key', 'computer_scroll']) {
    assert.match(g.checkComputer(name, { x: 500, y: 500 }, SHOWN), /CAPTCHA or bot check on the screen/, name);
  }
  assert.equal(g.sawScreen([{ text: 'Notes' }, { text: 'Sign in' }, { text: 'Please sign in' }]), null);
  assert.equal(g.checkComputer('computer_click', { x: 500, y: 500 }, SHOWN), null);
});

test('LT-3: wallMessage names the site and tells the model to stop that path', () => {
  const said = wallMessage({ kind: 'login', host: 'instagram.com', why: 'a sign-in page' });
  assert.match(said, /instagram\.com wants a sign-in: please sign in in the browser panel on the right/);
  assert.match(said, /Do not try another way round it/);
});

test('LT-3: app.js really calls the guard before each computer and browser action', () => {
  const src = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(src, /screenGuard\.checkComputer\(name, parsed, lastShown\)/);
  assert.match(src, /screenGuard\.checkPanel\(name, parsed\)/);
  assert.match(src, /screenGuard\.sawScreen\(lines\)/);
  assert.match(src, /screenGuard\.sawPage\(answer\.page\)/);
  for (const n of ['computer_click', 'computer_key', 'computer_scroll']) assert.ok(src.includes(n));
  assert.equal((src.match(/screenGuard\.acted\(name, parsed\)/g) ?? []).length, 3);
});

// ---- LT-3 widened, item 1 and 2: this run's scale, and what is being clicked ----

import { judgeMessages, JUDGE_SYSTEM } from '../src/server/autoJudge.js';

test('LT-3b: the screenshot scale belongs to the run (a fresh guard knows none)', () => {
  const a = createScreenGuard(); a.setScale(0.5);
  assert.equal(a.scaled(100), 200);
  assert.equal(createScreenGuard().scaled(100), 100, 'another run does not inherit it');
  assert.equal(readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8').includes('screenScale'), false, 'the shared map is gone');
});

test('LT-3b: the target of a browser click is its role, label and page', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://www.instagram.com/depilexgroup/', title: 'D', text: 'x', elements: [{ ref: 7, kind: 'button', label: 'Follow' }, { ref: 8, kind: 'link', label: 'Posts' }] });
  assert.match(g.target('browser_click', { ref: 7 }), /The button "Follow" on instagram\.com\nPage: https:\/\/www\.instagram\.com\/depilexgroup\//);
  assert.match(g.target('browser_click', { ref: 99 }), /Element 99 \(it is not in the last read of the page\) on instagram\.com/);
  assert.equal(g.target('computer_type', { text: 'x' }), '');
});

test('LT-3b: the target of a screen click is the nearest text line', () => {
  const g = createScreenGuard();
  g.setScale(0.5);
  g.sawScreen([{ text: 'Follow', x: 1000, y: 400, width: 100, height: 40 }, { text: 'Message', x: 200, y: 200, width: 100, height: 40 }]);
  assert.match(g.target('computer_click', { x: 525, y: 210 }), /Nearest text on the screen: "Follow"/);
  assert.match(g.target('computer_click', { x: 10, y: 600 }), /No text on the screen near 10, 600/);
});

test('LT-3b: the judge is given the context and a block list that names account actions and CAPTCHAs', () => {
  const { messages } = judgeMessages({ userTurns: ['look at their page'], call: { tool: 'browser_click', args: { ref: 7 }, folder: '', context: 'The button "Follow" on instagram.com' } });
  assert.match(messages[2].content, /"context":"The button \\"Follow\\" on instagram\.com"/);
  for (const w of ['posting, sending, sharing, liking, following, commenting', 'buying, paying or deleting', 'typing a sign-in, password, card number or code', 'CAPTCHA']) assert.ok(JUDGE_SYSTEM.includes(w), w);
  const none = judgeMessages({ userTurns: [], call: { tool: 'run_command', args: {} } }).messages[2].content;
  assert.equal(none.includes('context'), false);
});

// ---- LT-3 widened, item 3: secret fields ----

import { pageScript } from '../electron/browserAgent.js';
import { browserResultText } from '../src/server/browserTools.js';

function fakeInput(attrs, over = {}) {
  const a = { ...attrs };
  return {
    tagName: 'INPUT', id: a.id ?? '', isContentEditable: false, value: '', type: a.type ?? 'text',
    getAttribute: (k) => a[k] ?? null, setAttribute() {}, removeAttribute() {}, scrollIntoView() {}, focus() {}, select() {}, dispatchEvent: () => true,
    getBoundingClientRect: () => ({ width: 100, height: 20, left: 0, top: 0 }), querySelector: () => null, innerText: '', ...over,
  };
}
function onPage(elements, fn) {
  const saved = {};
  const fake = {
    document: { querySelector: () => elements.target ?? null, querySelectorAll: () => elements.all ?? [], body: { innerText: 'hello', scrollHeight: 10 }, documentElement: { scrollHeight: 10 }, title: 'T', execCommand: (_c, _u, t) => { if (elements.target) elements.target.value = t; return true; } },
    getComputedStyle: () => ({ visibility: 'visible', display: 'block', opacity: '1' }),
    location: { href: 'https://shop.example/pay' }, innerHeight: 800, scrollY: 0, scrollBy() {},
  };
  for (const k of Object.keys(fake)) { saved[k] = globalThis[k]; globalThis[k] = fake[k]; }
  try { return fn(); } finally { for (const k of Object.keys(fake)) { if (saved[k] === undefined) delete globalThis[k]; else globalThis[k] = saved[k]; } }
}

test('LT-3c: the page refuses to type into password, card, CVC and one-time-code fields (by type, autocomplete and name)', () => {
  const secrets = [
    [{ type: 'password' }, 'password'], [{ type: 'text', autocomplete: 'current-password' }, 'password'], [{ type: 'text', name: 'user_password' }, 'password'],
    [{ type: 'text', autocomplete: 'cc-number' }, 'card'], [{ type: 'text', name: 'cardnumber' }, 'card'], [{ type: 'text', id: 'cvc' }, 'card'], [{ type: 'tel', autocomplete: 'cc-csc' }, 'card'],
    [{ type: 'text', autocomplete: 'one-time-code' }, 'code'], [{ type: 'text', name: 'otp' }, 'code'], [{ type: 'text', name: 'verificationCode' }, 'code'], [{ type: 'text', id: 'sms_code' }, 'code'],
  ];
  for (const [attrs, kind] of secrets) {
    const got = onPage({ target: fakeInput(attrs) }, () => pageScript('type', { ref: 1, text: 'secret', submit: true }));
    assert.match(got.error ?? '', new RegExp(`is a ${kind} field`), JSON.stringify(attrs));
    assert.match(got.error, /type it themselves/);
  }
  const ok = onPage({ target: fakeInput({ type: 'text', name: 'search', autocomplete: 'off' }) }, () => pageScript('type', { ref: 1, text: 'shoes' }));
  assert.deepEqual(ok, { typed: true });
});

test('LT-3c: a read marks the secret fields, and the result text says so', () => {
  const all = [fakeInput({ type: 'password', name: 'pw' }), fakeInput({ type: 'text', name: 'q' })];
  const page = onPage({ all }, () => pageScript('read', {}));
  assert.equal(page.elements[0].sensitive, 'password');
  assert.equal('sensitive' in page.elements[1], false);
  assert.match(browserResultText({ page }), /\[password field: never typed into\]/);
});

test('LT-3c: the server refuses browser_type into a field the last read marked, with or without submit', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://shop.example/pay', title: 'Pay', text: 'Pay now', elements: [{ ref: 1, kind: 'field', label: 'Card', sensitive: 'card' }, { ref: 2, kind: 'field', label: 'Search' }] });
  assert.match(g.checkPanel('browser_type', { ref: 1, text: '4111', submit: true }), /is a card field.*never types passwords, card numbers or one-time codes/);
  assert.equal(g.checkPanel('browser_type', { ref: 2, text: 'shoes' }), null);
  assert.equal(g.checkPanel('browser_click', { ref: 1 }), null, 'clicking a field is not typing');
});

test('LT-3c: browser_type with submit on a detected wall is refused', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://example.com/accounts/login/', title: 'Log in', text: 'Log in', elements: [{ ref: 3, kind: 'field', label: 'Username' }] });
  assert.match(g.checkPanel('browser_type', { ref: 3, text: 'me', submit: true }), /showing a sign-in page/);
});

// ---- LT-3 widened, item 4: Post / Send / Like / Buy ... always ask ----

import { sendLabel } from '../src/server/screenSafety.js';

test('LT-3d: labels that speak or act for the person (English and Urdu) are send-like; ordinary labels and long text are not', () => {
  for (const l of ['Post', 'Send', 'Share', 'Like', 'Follow', 'Comment', 'Reply', 'Buy now', 'Pay $5.00', 'Delete', 'Unfollow', 'Block', 'Place order', 'Subscribe',
    'پوسٹ', 'بھیجیں', 'شیئر', 'لائک', 'فالو', 'ان فالو', 'تبصرہ', 'خریدیں', 'ادائیگی', 'حذف کریں', 'بلاک']) assert.equal(sendLabel(l), true, l);
  for (const l of ['Posts', 'Home', 'Search', 'Followers 1M', 'Read our post about how we like to work with every kind of team around the world', '', 'Settings']) assert.equal(sendLabel(l), false, l);
});

test('LT-3d: a browser click on a Follow button is send-like; a Posts tab is not; a comment box with Enter is', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://www.instagram.com/x/', title: 'x', text: 'x', elements: [{ ref: 1, kind: 'button', label: 'Follow' }, { ref: 2, kind: 'link', label: 'Posts' }, { ref: 3, kind: 'field', label: 'Add a comment…' }, { ref: 4, kind: 'field', label: 'Search' }] });
  assert.equal(g.sendLike('browser_click', { ref: 1 }), true);
  assert.equal(g.sendLike('browser_click', { ref: 2 }), false);
  assert.equal(g.sendLike('browser_type', { ref: 3, text: 'nice', submit: true }), true);
  assert.equal(g.sendLike('browser_type', { ref: 3, text: 'nice' }), false, 'typing without Enter sends nothing');
  assert.equal(g.sendLike('browser_type', { ref: 4, text: 'shoes', submit: true }), false);
  assert.equal(g.sendLike('browser_click', { ref: 99 }), false);
});

test('LT-3d: a screen click next to a Send line is send-like; far from text it is not', () => {
  const g = createScreenGuard();
  g.sawScreen([{ text: 'Send', x: 500, y: 300, width: 60, height: 20 }, { text: 'Cancel', x: 100, y: 300, width: 60, height: 20 }]);
  assert.equal(g.sendLike('computer_click', { x: 530, y: 310 }), true);
  assert.equal(g.sendLike('computer_click', { x: 130, y: 310 }), false);
  assert.equal(g.sendLike('computer_click', { x: 900, y: 700 }), false);
  assert.equal(g.sendLike('computer_type', { text: 'Send' }), false);
});

test('LT-3d: app.js treats a send-like click as risk send in the panel and on the screen, and no allowed kind skips its card', () => {
  const src = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(src, /const browserRisk = screenGuard\.sendLike\(name, parsed\) \? 'send' : BROWSER_TOOL_RISK\[name\]/);
  assert.match(src, /const risk = custom \? 'run' : sendLike \? 'send'/);
  assert.match(src, /f9Judge = async \(\{[^}]*sendLike = false \}\) => \{\n\s*if \(sendLike\) return \{ covered: null/);
});

// ---- LT-3 widened, items 5 and 6: stale numbers, and points off the captured screen ----

const PAGE = { url: 'https://example.com/', title: 'Example', text: 'Welcome', elements: [{ ref: 1, kind: 'button', label: 'Menu' }, { ref: 2, kind: 'field', label: 'Search' }] };

test('LT-3e: a click in the reply after the page was read goes ahead; in the same reply it is refused (read again)', () => {
  const g = createScreenGuard();
  g.beginCall(1); g.sawPage(PAGE); // browser_open in reply 1
  assert.match(g.checkPanel('browser_click', { ref: 1 }), /changed in this same step.*browser_read/s, 'the model has not seen that page yet');
  g.beginCall(2);
  assert.equal(g.checkPanel('browser_click', { ref: 1 }), null, 'a later reply: the model has seen the page');
  g.sawPage(PAGE); // the click's own answer, made in reply 2
  assert.match(g.checkPanel('browser_click', { ref: 2 }), /out of date/, 'a second click in the same reply uses numbers from before the first');
  g.beginCall(3);
  assert.equal(g.checkPanel('browser_type', { ref: 2, text: 'x' }), null);
});

test('LT-3e: a click when no page has been read is refused; when the loop gives no reply number only the stale-turn check is off', () => {
  const g = createScreenGuard();
  g.beginCall(2);
  assert.match(g.checkPanel('browser_click', { ref: 5 }), /No page has been read in this reply yet/);
  const h = createScreenGuard();
  h.beginCall(undefined);
  h.sawPage(PAGE);
  assert.equal(h.checkPanel('browser_click', { ref: 1 }), null, 'a number from the last read, and no reply number known');
  assert.match(h.checkPanel('browser_click', { ref: 5 }), /Element 5 is not in the last read/);
});

test('LT-3e: app.js passes the reply number from the tool loop to the guard', () => {
  const chat = readFileSync(new URL('../src/server/chat.js', import.meta.url), 'utf8');
  assert.match(chat, /toolRound \+= 1;/);
  assert.match(chat, /runTool\(\{ name: call\.function\.name, arguments: call\.function\.arguments, round: toolRound \}\)/);
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /runToolBody = async \(\{ name, arguments: args, round \}\) => \{\n\s*screenGuard\.beginCall\(round\)/);
});

test('LT-3f: a point outside the captured screen is refused for a click and a scroll, with the screen size', () => {
  for (const [name, x, y] of [['computer_click', 1500, 300], ['computer_click', 300, 800], ['computer_click', -5, 300], ['computer_scroll', 1280, 100], ['computer_scroll', 100, 720]]) {
    assert.match(looked().checkComputer(name, { x, y }, SHOWN), /outside the screen picture \(1280 by 720\).*only the main screen/s, `${name} ${x},${y}`);
  }
  assert.equal(looked().checkComputer('computer_scroll', { x: 1279, y: 719 }, SHOWN), null, 'scrolling at the edge is inside');
});

// ---- LT-3 widened, items 8 and 9: what the model is told, banners, age gates ----

import { COMPUTER_RULES, BANNER_RULES } from '../src/server/screenSafety.js';

test('LT-3h: the computer_use rules say look first, read only, no CAPTCHAs or sign-ins, stop on walls', () => {
  for (const w of ['Look first', 'main screen', 'Read only', 'Never solve or touch a CAPTCHA', 'never type a sign-in, password, card number or code', 'stop that path and tell the person', 'Reject all']) assert.ok(COMPUTER_RULES.includes(w), w);
});

test('LT-3h: banner rules - least-sharing cookie choice stated in the step, open-in-app may be closed, age gates are the person\'s', () => {
  assert.match(BANNER_RULES, /Reject all, Only necessary, Decline\); say in your step which one you chose/);
  assert.match(BANNER_RULES, /Never press Accept all unless it is the only way on, and then ask the person first/);
  assert.match(BANNER_RULES, /"open in app".*may be closed/);
  assert.match(BANNER_RULES, /age gate.*birth date or age.*stop and ask them with ask_user/);
});

test('LT-3h: a birth-date or age page is an age wall: click and type are refused and the model is told to ask the person', () => {
  const page = { url: 'https://www.example.com/enter', title: 'Age check', text: 'Please enter your date of birth to continue', elements: [{ ref: 1, kind: 'field', label: 'Date of birth' }] };
  assert.equal(detectWall(page)?.kind, 'age');
  assert.equal(detectWall({ url: 'https://example.com/', text: 'Are you over 18?' })?.kind, 'age');
  assert.equal(detectWall({ url: 'https://example.com/', text: 'Our birthday sale ends soon' }), null, 'a birthday word alone is not an age check');
  assert.equal(detectWall({ url: 'https://example.com/', text: 'Enter your birthday' })?.kind, 'age');
  const g = createScreenGuard();
  g.sawPage(page);
  for (const name of ['browser_click', 'browser_type']) assert.match(g.checkPanel(name, { ref: 1, text: '1990' }), /birth date or age is the person's to give.*ask_user/s);
  const s = createScreenGuard();
  assert.equal(s.sawScreen([{ text: 'Enter your date of birth' }])?.kind, 'age');
  assert.match(s.checkComputer('computer_click', { x: 500, y: 500 }, SHOWN), /ask_user/);
});

test('LT-3h: app.js gives both rule sets to the model', () => {
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(aiComputerOn\) history\.unshift\(\{ role: 'system', content: COMPUTER_RULES \}\)/);
  assert.match(app, /\$\{BANNER_RULES\} If a page shows a CAPTCHA or bot check/);
  assert.match(app, /You can now control this computer: start with computer_screenshot to see the screen\. \$\{COMPUTER_RULES\}/);
});

// ---- LT-3 follow-up F1: sends with no card ----

test('F1: a long label is matched on its start only', () => {
  assert.equal(sendLabel('Post your comment on this really long thing that goes on for a while'), true);
  assert.equal(sendLabel('Read our post about how we like to work with every kind of team'), false);
  assert.equal(sendLabel('پوسٹ کریں ' + 'ا'.repeat(60)), true);
});

test('F1: an icon-only button is known by its aria-label, title, test id or icon name; links are not judged by class', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://www.instagram.com/p/x/', title: 'p', text: 'x', elements: [
    { ref: 1, kind: 'button', label: '', hint: 'Like' },
    { ref: 2, kind: 'button', label: '', hint: 'icon-paper-plane btn' },
    { ref: 3, kind: 'button', label: '', hint: 'heart-icon' },
    { ref: 4, kind: 'button', label: '', hint: 'x', near: 'Share' },
    { ref: 5, kind: 'link', label: 'Profile', hint: 'post-link' },
    { ref: 6, kind: 'button', label: 'Menu', hint: 'nav-toggle' },
    { ref: 7, kind: 'button', label: '', hint: 'data-testid reply-button' },
  ] });
  for (const ref of [1, 2, 3, 4, 7]) assert.equal(g.sendLike('browser_click', { ref }), true, `ref ${ref}`);
  for (const ref of [5, 6]) assert.equal(g.sendLike('browser_click', { ref }), false, `ref ${ref}`);
});

test('F1: browser_type with submit into a textarea or contenteditable is a send; without submit, or into a search input, it is not', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://x.com/home', title: 'h', text: 'x', elements: [
    { ref: 1, kind: 'field', label: "What's on your mind?", editable: 'contenteditable' },
    { ref: 2, kind: 'field', label: 'Notes', editable: 'textarea' },
    { ref: 3, kind: 'field', label: 'Search' },
    { ref: 4, kind: 'field', label: '', near: 'Add a comment…' },
  ] });
  assert.equal(g.sendLike('browser_type', { ref: 1, text: 'hi', submit: true }), true);
  assert.equal(g.sendLike('browser_type', { ref: 2, text: 'hi', submit: true }), true);
  assert.equal(g.sendLike('browser_type', { ref: 4, text: 'hi', submit: true }), true);
  assert.equal(g.sendLike('browser_type', { ref: 1, text: 'hi' }), false);
  assert.equal(g.sendLike('browser_type', { ref: 3, text: 'shoes', submit: true }), false);
});

test('F1: Enter, ctrl+Enter or a typed new line into a message box on the real screen is a send', () => {
  const g = createScreenGuard();
  const box = [{ text: 'Add a comment…', x: 400, y: 600, width: 200, height: 20 }, { text: 'Home', x: 20, y: 20, width: 40, height: 20 }];
  g.sawScreen(box);
  g.acted('computer_click', { x: 500, y: 610 }); // clicked the comment box
  g.sawScreen([{ text: 'nice photo!', x: 400, y: 600, width: 200, height: 20 }]); // the placeholder is gone once text is in it
  assert.equal(g.sendLike('computer_key', { keys: ['enter'] }), true);
  assert.equal(g.sendLike('computer_key', { keys: ['ctrl', 'Enter'] }), true);
  assert.equal(g.sendLike('computer_type', { text: 'nice\n' }), true);
  assert.equal(g.sendLike('computer_type', { text: 'nice' }), false);
  assert.equal(g.sendLike('computer_key', { keys: ['tab'] }), false);
  const s = createScreenGuard();
  s.sawScreen([{ text: 'Search', x: 400, y: 600, width: 200, height: 20 }]);
  s.acted('computer_click', { x: 500, y: 610 });
  assert.equal(s.sendLike('computer_key', { keys: ['enter'] }), false, 'a search box is not a message box');
  assert.equal(createScreenGuard().sendLike('computer_key', { keys: ['enter'] }), false, 'no click yet: nothing to judge by');
});

test('F1: the page script reports a hint, the text near a label-less button, and the kind of editor', () => {
  const svg = { getAttribute: (k) => (k === 'data-icon' ? 'paper-plane' : null), className: { baseVal: 'icon' }, querySelector: () => ({ textContent: 'Send' }) };
  const btn = fakeInput({ 'aria-label': null }, { tagName: 'BUTTON', querySelector: () => svg, parentElement: { innerText: 'Share' }, className: 'btn' });
  const area = fakeInput({}, { tagName: 'TEXTAREA' });
  const page = onPage({ all: [btn, area] }, () => pageScript('read', {}));
  assert.match(page.elements[0].hint, /paper-plane/);
  assert.match(page.elements[0].hint, /Send/);
  assert.equal(page.elements[0].near, 'Share');
  assert.equal(page.elements[1].editable, 'textarea');
});

// ---- LT-3 follow-up F2: more Urdu words, and Arabic letter forms ----

import { normaliseUrdu, sendHint } from '../src/server/screenSafety.js';

test('F2: the added Urdu words match, spelled with Urdu or Arabic letters, with or without a zero-width joiner', () => {
  for (const l of ['جمع کرائیں', 'آرڈر', 'چیک آؤٹ', 'چیک آوٹ', 'تصدیق کریں', 'ہٹائیں', 'اپ لوڈ', 'جواب', 'ووٹ']) assert.equal(sendLabel(l), true, l);
  // Arabic ي ك ه for Urdu ی ک ہ
  assert.equal(sendLabel('بھ\u064A\u062C\u064A\u06BA'.replace('\u06BA', 'ں')), true, 'بھیجیں with Arabic yeh');
  assert.equal(sendLabel('\u062E\u0631\u064A\u062F\u064A\u06BA'), true, 'خریدیں with Arabic yeh');
  assert.equal(sendLabel('\u0627\u067E \u0644\u0648\u0688'), true, 'اپ لوڈ');
  assert.equal(sendLabel('جمع\u200Cکرائیں'), true, 'zero-width non-joiner removed');
  assert.equal(sendLabel('\u062C\u0645\u0639 \u0643\u0631\u0627\u0626\u064A\u06BA'), true, 'جمع کرائیں with Arabic kaf and yeh');
  assert.equal(sendLabel('\u062A\u0635\u062F\u064A\u0642 \u0643\u0631\u064A\u06BA'), true, 'تصدیق کریں with Arabic yeh and kaf');
});

test('F2: normaliseUrdu turns Arabic yeh, kaf and heh into the Urdu letters and drops U+200C', () => {
  assert.equal(normaliseUrdu('\u064A\u0643\u0647\u200C'), '\u06CC\u06A9\u06C1');
  assert.equal(sendHint('\u0644\u0627\u0626\u0643'), true, 'a hint is normalised too: لائک with Arabic kaf');
});

// ---- LT-3 follow-up F3: more words ----

test('F3: vote, connect, join, accept, approve, merge, upload, message, transfer, withdraw, book and order are send-like', () => {
  for (const l of ['Vote', 'Connect', 'Join', 'Join group', 'Accept', 'Accept all', 'Approve', 'Merge pull request', 'Upload', 'Message', 'Transfer', 'Withdraw', 'Book now', 'Order', 'Order now']) assert.equal(sendLabel(l), true, l);
  for (const l of ['Voters', 'Joined 2020', 'Bookmarks', 'Ordered list', 'Messages and more notes about everything under the sun, long long long']) assert.equal(sendLabel(l), false, l);
});

// ---- LT-3 follow-up F4: a number that is not in the last read ----

test('F4: a browser number that is not in the last read is refused, with or without a reply number; one from the read goes ahead', () => {
  const g = createScreenGuard();
  assert.match(g.checkPanel('browser_click', { ref: 1 }), /Element 1 is not in the last read of the page \(no page has been read\)/);
  g.sawPage(PAGE);
  assert.match(g.checkPanel('browser_click', { ref: 41 }), /Element 41 is not in the last read of the page\. Read the page with browser_read/);
  assert.match(g.checkPanel('browser_type', { ref: 0, text: 'x' }), /not in the last read/);
  assert.match(g.checkPanel('browser_click', { ref: 'abc' }), /not in the last read/);
  assert.equal(g.checkPanel('browser_click', { ref: 2 }), null);
  assert.equal(g.checkPanel('browser_scroll', { direction: 'down' }), null, 'only click and type use numbers');
});

// ---- S-K1 follow-on: Tab moves the focus to an unknown field ----

test('S-K1: Enter right after Tab counts as a send when a message box is anywhere on the screen; a click puts the focus back', () => {
  const lines = [{ text: 'Search', x: 100, y: 50, width: 60, height: 20 }, { text: 'Write a message…', x: 700, y: 650, width: 200, height: 20 }];
  const g = createScreenGuard();
  g.sawScreen(lines);
  g.acted('computer_click', { x: 130, y: 60 }); // clicked the search box
  g.sawScreen(lines);
  assert.equal(g.sendLike('computer_key', { keys: ['enter'] }), false, 'Enter in the search box');
  g.acted('computer_key', { keys: ['tab'] }); // the focus moved somewhere Bunny cannot name
  g.sawScreen(lines);
  assert.equal(g.sendLike('computer_key', { keys: ['enter'] }), true, 'after Tab, with a message box on screen');
  assert.equal(g.sendLike('computer_type', { text: 'hi\n' }), true);
  g.acted('computer_click', { x: 130, y: 60 });
  g.sawScreen(lines);
  assert.equal(g.sendLike('computer_key', { keys: ['enter'] }), false, 'a click names the focus again');
  const none = createScreenGuard();
  none.sawScreen([{ text: 'Search', x: 100, y: 50, width: 60, height: 20 }]);
  none.acted('computer_key', { keys: ['shift', 'Tab'] });
  none.sawScreen([{ text: 'Search', x: 100, y: 50, width: 60, height: 20 }]);
  assert.equal(none.sendLike('computer_key', { keys: ['enter'] }), false, 'Tab with no message box anywhere');
});

// ---- Security LOW: no click yet in the run ----

test('Security LOW: with no click yet, Enter or a typed new line is a send if a message box or Send-like text is on the screenshot', () => {
  const g = createScreenGuard();
  g.sawScreen([{ text: 'Write a message…', x: 700, y: 650, width: 200, height: 20 }]);
  assert.equal(g.sendLike('computer_key', { keys: ['enter'] }), true);
  assert.equal(g.sendLike('computer_type', { text: 'hi\n' }), true);
  const h = createScreenGuard();
  h.sawScreen([{ text: 'Send', x: 700, y: 650, width: 60, height: 20 }]);
  assert.equal(h.sendLike('computer_key', { keys: ['ctrl', 'enter'] }), true);
  const plain = createScreenGuard();
  plain.sawScreen([{ text: 'Notes', x: 700, y: 650, width: 60, height: 20 }]);
  assert.equal(plain.sendLike('computer_key', { keys: ['enter'] }), false);
  assert.equal(plain.sendLike('computer_type', { text: 'no newline' }), false);
  assert.equal(createScreenGuard().sendLike('computer_key', { keys: ['enter'] }), false, 'nothing on screen yet');
});
