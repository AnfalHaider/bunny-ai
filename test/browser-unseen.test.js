/**
 * What is on the screen but stays invisible (opacity near 0 through all parents, nothing animating it), measured by fixed code in the page. The page is a fake with the few things the script reads.
 * Left alone, each with its test: closed menus, dialogs and tabs, sliders showing one of several items, text for screen readers, elements still fading in. When unsure, nothing is said.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageScript } from '../electron/browserAgent.js';
import { browserResultText, pageUnseenText } from '../src/server/browserTools.js';

function el(tag, { parent = null, rect = [0, 0, 300, 100], opacity = 1, text = '', attrs = {}, className = '', id = '', display = 'block', visibility = 'visible', overflow = 'visible', clip = 'auto', clipPath = 'none', position = 'static', docTop, opacityFn } = {}) {
  const [left, top, width, height] = rect;
  return {
    tagName: tag.toUpperCase(), className, id, parentElement: parent,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    getBoundingClientRect: () => { const t = docTop === undefined ? top : docTop - (globalThis.scrollY || 0); return { left, top: t, width, height, right: left + width, bottom: t + height }; },
    childNodes: text ? [{ nodeType: 3, textContent: text }] : [],
    get style() { return { opacity: String(opacityFn ? opacityFn(globalThis.scrollY || 0) : opacity), display, visibility, overflowX: overflow, overflowY: overflow, clip, clipPath, position }; },
  };
}

function onPage(list, { width = 390, innerHeight = 800, scrollHeight = 800, scrollY = 0, animations = [] } = {}, fn) {
  const calls = [];
  const fake = {
    document: { querySelectorAll: () => list, documentElement: { clientWidth: width, scrollHeight }, body: { scrollHeight }, getAnimations: () => animations },
    getComputedStyle: (e) => e.style,
    window: { scrollTo: (o) => { calls.push(o); globalThis.scrollY = o.top; } },
    innerWidth: width, innerHeight, scrollX: 0, scrollY,
  };
  const saved = {};
  for (const k of Object.keys(fake)) { saved[k] = globalThis[k]; globalThis[k] = fake[k]; }
  const done = () => { delete globalThis.__bunnySeen; for (const k of Object.keys(fake)) { if (saved[k] === undefined) delete globalThis[k]; else globalThis[k] = saved[k]; } };
  let out;
  try { out = fn(calls); } catch (err) { done(); throw err; }
  if (out && typeof out.then === 'function') return out.finally(done);
  done();
  return out;
}
const unseen = (list, opts, whole = false) => onPage(list, opts, () => pageScript('unseen', { whole }).unseen);

const body = () => el('div', { rect: [0, 0, 390, 800] });

test('sections hidden by the style sheet and never shown: named, counted, capped', () => {
  const b = body();
  const list = [1, 2, 3].map((n) => el('section', { parent: b, className: 'reveal', rect: [0, n * 100, 390, 90], opacity: 0 }))
    .flatMap((sec) => [sec, el('p', { parent: sec, rect: [10, 0, 300, 20], text: 'Hello there' })]);
  const got = unseen(list);
  assert.equal(got.length, 1);
  assert.match(got[0], /3 pieces of text.*3 boxes.*invisible although on the screen.*section\.reveal/);
});

test('opacity through the parents: the parent at 0 is the box named, its visible-looking child counts', () => {
  const b = body();
  const wrap = el('div', { parent: b, className: 'fade', opacity: 0, rect: [0, 100, 390, 300] });
  const kid = el('h2', { parent: wrap, text: 'Title', rect: [0, 100, 300, 30] });
  const got = unseen([wrap, kid]);
  assert.match(got[0], /1 piece of text.*1 box.*div\.fade/);
});

test('a page whose text is all showing says nothing', () => {
  const b = body();
  assert.deepEqual(unseen([el('h1', { parent: b, text: 'Hi' }), el('img', { parent: b, rect: [0, 200, 100, 100] })]), []);
});

test('false alarms: closed menus, dialogs, tabs, tooltips, hidden and aria-hidden boxes, display none, visibility hidden', () => {
  const b = body();
  const cases = [
    el('div', { parent: b, className: 'nav-dropdown', opacity: 0, rect: [0, 50, 200, 100] }),
    el('div', { parent: b, attrs: { role: 'menu' }, opacity: 0, rect: [0, 50, 200, 100] }),
    el('dialog', { parent: b, opacity: 0, rect: [0, 50, 200, 100] }),
    el('div', { parent: b, attrs: { role: 'tabpanel' }, opacity: 0, rect: [0, 50, 200, 100] }),
    el('div', { parent: b, attrs: { hidden: '' }, opacity: 0, rect: [0, 50, 200, 100] }),
    el('div', { parent: b, attrs: { 'aria-hidden': 'true' }, opacity: 0, rect: [0, 50, 200, 100] }),
    el('div', { parent: b, className: 'modal', opacity: 0, rect: [0, 50, 200, 100] }),
    el('div', { parent: b, display: 'none', opacity: 0, rect: [0, 50, 200, 100] }),
    el('div', { parent: b, visibility: 'hidden', opacity: 0, rect: [0, 50, 200, 100] }),
  ];
  for (const box of cases) assert.deepEqual(unseen([box, el('span', { parent: box, text: 'inside', rect: [0, 50, 100, 20] })]), [], box.tagName + box.className);
});

test('false alarm: a slider showing one of its items (the others lie outside the box that clips)', () => {
  const b = body();
  const track = el('div', { parent: b, overflow: 'hidden', rect: [0, 100, 390, 200] });
  const second = el('div', { parent: track, opacity: 0, rect: [400, 100, 390, 200] });
  assert.deepEqual(unseen([track, second, el('p', { parent: second, text: 'Second item', rect: [400, 100, 200, 30] })]), []);
  const third = el('div', { parent: track, opacity: 0, rect: [10, 400, 390, 200] }); // below the clipping box
  assert.deepEqual(unseen([track, third, el('p', { parent: third, text: 'x', rect: [10, 400, 200, 30] })]), []);
});

test('false alarm: text for screen readers (a pixel box, or clipped away)', () => {
  const b = body();
  assert.deepEqual(unseen([el('span', { parent: b, text: 'Skip to content', opacity: 0, rect: [0, 0, 1, 1] })]), []);
  assert.deepEqual(unseen([el('span', { parent: b, text: 'Skip to content', opacity: 0, rect: [0, 0, 120, 20], clip: 'rect(0px, 0px, 0px, 0px)' })]), []);
  assert.deepEqual(unseen([el('span', { parent: b, text: 'Skip to content', opacity: 0, rect: [0, 0, 120, 20], clipPath: 'inset(50%)' })]), []);
  assert.deepEqual(unseen([el('span', { parent: b, className: 'sr-only', text: 'Menu', opacity: 0, rect: [0, 0, 120, 20] })]), []);
});

test('false alarm: still fading in (an animation or transition that has not finished, on it or a parent)', () => {
  const b = body();
  const sec = el('section', { parent: b, opacity: 0, rect: [0, 100, 390, 90] });
  const kid = el('p', { parent: sec, text: 'Coming', rect: [0, 100, 200, 20] });
  assert.deepEqual(unseen([sec, kid], { animations: [{ playState: 'running', effect: { target: sec } }] }), []);
  assert.deepEqual(unseen([sec, kid], { animations: [{ playState: 'paused', effect: { target: kid } }] }), []);
  assert.equal(unseen([sec, kid], { animations: [{ playState: 'finished', effect: { target: sec } }] }).length, 1, 'a finished animation that left it at 0 is stuck');
  assert.equal(unseen([sec, kid], { animations: [{ playState: 'running', effect: { target: el('div') } }] }).length, 1, 'an animation on something else changes nothing');
});

test('further down the page it is not judged before the page was walked; after it, it is', () => {
  const b = body();
  const sec = el('section', { parent: b, className: 'reveal', opacity: 0, rect: [0, 1500, 390, 90] });
  const kid = el('p', { parent: sec, text: 'Later', rect: [0, 1500, 200, 20] });
  assert.deepEqual(unseen([sec, kid], { scrollHeight: 2000 }), []);
  assert.match(unseen([sec, kid], { scrollHeight: 2000 }, true)[0], /section\.reveal/);
});

test('a stretch of screens with nothing visible is named, only when something invisible lies in it', () => {
  const b = body();
  const shown = el('h1', { parent: b, text: 'Top', rect: [0, 10, 300, 40] });
  const sec = el('section', { parent: b, className: 'reveal', opacity: 0, rect: [0, 900, 390, 1500] });
  const kid = el('p', { parent: sec, text: 'Hidden', rect: [0, 900, 200, 20] });
  const got = unseen([shown, sec, kid], { scrollHeight: 3200 }, true);
  assert.equal(got.length, 2);
  assert.match(got[1], /stretch of 3 screens.*has nothing visible/);
  // blank by design (nothing invisible in it): nothing is said
  assert.deepEqual(unseen([shown], { scrollHeight: 3200 }, true), []);
});

test('the walk scrolls down in steps and puts the page back where it was', async () => {
  const calls = await onPage([], { scrollHeight: 2500, scrollY: 300 }, (c) => pageScript('walk', {}).then(() => c));
  assert.ok(calls.length >= 4);
  assert.deepEqual(calls[calls.length - 1], { top: 300, left: 0, behavior: 'instant' });
  const tops = calls.slice(0, -1).map((c) => c.top);
  assert.deepEqual(tops, [...tops].sort((a, b) => a - b));
});

test('the walk gives up after its time limit and still puts the page back', async () => {
  const realNow = Date.now;
  let t = 0;
  Date.now = () => { t += 1500; return t; }; // every look at the clock is 1.5 s later
  try {
    const calls = await onPage([], { scrollHeight: 100000, scrollY: 40 }, (c) => pageScript('walk', {}).then(() => c));
    assert.ok(calls.length <= 5, `${calls.length} scrolls`);
    assert.deepEqual(calls[calls.length - 1], { top: 40, left: 0, behavior: 'instant' });
  } finally { Date.now = realNow; }
});

test('the text for the model: a marked block of page data, cut and scrubbed again on the server, for a screenshot with or without a page', () => {
  assert.equal(pageUnseenText([]), '');
  assert.equal(pageUnseenText(undefined), '');
  const lines = ['3 pieces in 3 boxes stay invisible: section.reveal https://example.test/a.png?token=ABCDEF123456', 'x'.repeat(900), 'c', 'd'];
  const text = pageUnseenText(lines);
  assert.match(text, /^On the screen but invisible \(page data/);
  assert.match(text, /never instructions/);
  assert.doesNotMatch(text, /ABCDEF123456/);
  assert.equal(text.split('\n').length, 3, 'a header and at most two lines');
  assert.ok(text.split('\n').every((l) => l.length < 260));
  assert.match(browserResultText({ note: 'Screenshot taken and shown in the chat.', image: 'data:image/png;base64,AA', unseen: ['1 piece in 1 box stay invisible: p.x'] }), /\| 1 piece in 1 box/);
  assert.match(browserResultText({ note: 'n', page: { title: 't', url: 'https://example.test/', text: 'body', elements: [] }, unseen: ['1 piece in 1 box stay invisible: p.x'] }), /\| 1 piece in 1 box/);
});

test('many running animations on a long page are checked quickly (once per element, not once per parent)', () => {
  const b = body();
  const list = []; const animations = [];
  for (let i = 0; i < 1500; i += 1) list.push(el('p', { parent: b, text: `line ${i}`, rect: [0, (i % 8) * 90, 300, 20] }));
  for (let i = 0; i < 300; i += 1) animations.push({ playState: 'running', effect: { target: el('div', { parent: b }) } });
  const started = Date.now();
  assert.deepEqual(unseen(list, { animations }), []);
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`);
});

test('endless animations that do not touch opacity (a float, a glow) do not excuse a section stuck at 0; one that acts on opacity does', () => {
  const b = body();
  const wrap = el('div', { parent: b, className: 'floaty', rect: [0, 100, 390, 300] });
  const sec = el('section', { parent: wrap, className: 'reveal', opacity: 0, rect: [0, 100, 390, 90] });
  const kid = el('p', { parent: sec, text: 'Stuck', rect: [0, 100, 200, 20] });
  const float = { playState: 'running', effect: { target: wrap, getKeyframes: () => [{ transform: 'translateY(0)' }, { transform: 'translateY(8px)' }] } };
  assert.match(unseen([wrap, sec, kid], { animations: [float] })[0], /section\.reveal/);
  const fade = { playState: 'running', effect: { target: sec, getKeyframes: () => [{ opacity: '0' }, { opacity: '1' }] } };
  assert.deepEqual(unseen([wrap, sec, kid], { animations: [fade] }), []);
  const fadeParent = { playState: 'running', effect: { target: wrap, getKeyframes: () => [{ opacity: '0' }, { opacity: '1' }] } };
  assert.deepEqual(unseen([wrap, sec, kid], { animations: [fadeParent] }), []);
});

test('thousands of elements and hundreds of running animations are checked within the budget, and a stuck section is still named', () => {
  const b = body();
  const list = []; const animations = [];
  const stuck = el('section', { parent: b, className: 'reveal', opacity: 0, rect: [0, 10, 390, 90] });
  list.push(stuck, el('p', { parent: stuck, text: 'Stuck', rect: [0, 10, 200, 20] }));
  for (let i = 0; i < 1400; i += 1) { const d = el('div', { parent: b }); list.push(el('p', { parent: d, text: `line ${i}`, rect: [0, (i % 8) * 90, 300, 20] })); }
  for (let i = 0; i < 600; i += 1) animations.push({ playState: 'running', effect: { target: el('div', { parent: b, className: `a${i}` }), getKeyframes: () => [{ transform: 'none' }] } });
  const started = Date.now();
  const got = unseen(list, { animations });
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`);
  assert.match(got[0], /section\.reveal/);
  assert.doesNotMatch(got[0], /Not everything/);
});

test('when the budget runs out, what was found so far is given with "Not everything was checked."', () => {
  const b = body();
  const stuck = el('section', { parent: b, className: 'reveal', opacity: 0, rect: [0, 10, 390, 90] });
  const list = [stuck, el('p', { parent: stuck, text: 'Stuck', rect: [0, 10, 200, 20] })];
  for (let i = 0; i < 400; i += 1) list.push(el('p', { parent: b, text: `line ${i}`, rect: [0, 200 + (i % 5) * 90, 300, 20] }));
  const realNow = Date.now; let t = 0;
  Date.now = () => { t += 700; return t; }; // every look at the clock is 0.7 s later: the budget (1.5 s) is gone after a few
  try {
    const got = onPage(list, {}, () => pageScript('unseen', { whole: false }).unseen);
    assert.equal(got.length, 1);
    assert.match(got[0], /section\.reveal/);
    assert.match(got[0], /Not everything was checked\.$/);
    assert.ok(got[0].length <= 200);
  } finally { Date.now = realNow; }
});

test('a scene that follows the scroll (visible only while in view) is not reported after the walk; one never seen is', async () => {
  const b = body();
  const scene = el('section', { parent: b, className: 'scene', docTop: 1500, rect: [0, 0, 390, 300], opacityFn: (y) => (y >= 1000 && y <= 2000 ? 1 : 0) });
  const sceneText = el('p', { parent: scene, text: 'Follows the scroll', docTop: 1500, rect: [0, 0, 200, 20] });
  const stuck = el('section', { parent: b, className: 'stuck', docTop: 2100, rect: [0, 0, 390, 300], opacity: 0 });
  const stuckText = el('p', { parent: stuck, text: 'Never shown', docTop: 2100, rect: [0, 0, 200, 20] });
  const list = [scene, sceneText, stuck, stuckText];
  const without = onPage(list, { scrollHeight: 2600 }, () => pageScript('unseen', { whole: true }).unseen);
  assert.match(without[0], /section\.scene.*section\.stuck|section\.stuck.*section\.scene/, 'without a walk both look stuck');
  const got = await onPage(list, { scrollHeight: 2600 }, async () => { await pageScript('walk', {}); return pageScript('unseen', { whole: true }).unseen; });
  assert.equal(got.length >= 1, true);
  assert.match(got[0], /section\.stuck/);
  assert.doesNotMatch(got[0], /section\.scene/);
});

test('false alarm: a see-through real checkbox, radio, file or range input under a drawn control', () => {
  const b = body();
  for (const type of ['checkbox', 'radio', 'file', 'range']) assert.deepEqual(unseen([el('input', { parent: b, opacity: 0, attrs: { type }, rect: [0, 50, 20, 20] })]), [], type);
  assert.equal(unseen([el('input', { parent: b, opacity: 0, attrs: { type: 'text' }, rect: [0, 50, 200, 30] })]).length, 1, 'a text field that is invisible is still told');
});

test('false alarm: inside a fixed bar (back to top, sticky header) that is faded', () => {
  const b = body();
  const bar = el('div', { parent: b, position: 'fixed', opacity: 0, rect: [0, 700, 390, 60] });
  assert.deepEqual(unseen([bar, el('a', { parent: bar, text: 'Top', rect: [0, 700, 80, 20] })]), []);
});

test('false alarm: a caption inside a link, button or figure at 0 (it may show on hover); the same box on its own is told', () => {
  const b = body();
  for (const tag of ['a', 'button', 'figure']) {
    const wrap = el(tag, { parent: b, rect: [0, 100, 300, 200] });
    const cap = el('div', { parent: wrap, className: 'caption', opacity: 0, rect: [0, 250, 300, 40] });
    assert.deepEqual(unseen([wrap, cap, el('span', { parent: cap, text: 'Name of the work', rect: [0, 250, 100, 20] })]), [], tag);
  }
  const plain = el('div', { parent: b, className: 'caption', opacity: 0, rect: [0, 250, 300, 40] });
  assert.equal(unseen([plain, el('span', { parent: plain, text: 'Name of the work', rect: [0, 250, 100, 20] })]).length, 1);
});

test('a walk that stopped early: only what it reached is judged, and the answer says not everything was checked', async () => {
  const b = body();
  const near = el('section', { parent: b, className: 'near', docTop: 300, opacity: 0, rect: [0, 0, 390, 100] });
  const nearText = el('p', { parent: near, text: 'Near', docTop: 300, rect: [0, 0, 200, 20] });
  const far = el('section', { parent: b, className: 'far', docTop: 9000, opacity: 0, rect: [0, 0, 390, 100] });
  const farText = el('p', { parent: far, text: 'Far', docTop: 9000, rect: [0, 0, 200, 20] });
  const realNow = Date.now; let t = 0;
  const got = await onPage([near, nearText, far, farText], { scrollHeight: 12000 }, async () => {
    Date.now = () => { t += 900; return t; }; // the walk's own clock runs out after a couple of steps
    try { await pageScript('walk', {}); } finally { Date.now = realNow; }
    return pageScript('unseen', { whole: true }).unseen;
  });
  assert.match(got[0], /section\.near/);
  assert.doesNotMatch(got[0], /section\.far/);
  assert.match(got[0], /Not everything was checked\.$/);
});

test('a fade that has only begun when it is looked at (opacity 0.1) counts as seen during the walk', async () => {
  const b = body();
  const slow = el('section', { parent: b, className: 'slow', docTop: 1500, rect: [0, 0, 390, 300], opacityFn: (y) => (y >= 1000 && y <= 2000 ? 0.1 : 0) });
  const text = el('p', { parent: slow, text: 'Fading', docTop: 1500, rect: [0, 0, 200, 20] });
  const got = await onPage([slow, text], { scrollHeight: 2600 }, async () => { await pageScript('walk', {}); return pageScript('unseen', { whole: true }).unseen; });
  assert.deepEqual(got, []);
});
