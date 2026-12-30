// The browser panel's own page script (electron/browserAgent.js), run in a real Chromium page against made-up practice pages served on this PC.
// The same controlView the app uses is driven through a stand-in for the view's webContents that runs the code in the page.
import { createServer } from 'node:http';
import { test, expect } from '@playwright/test';
import { controlView } from '../electron/browserAgent.js';
import { waitForText } from '../src/server/browserTools.js';

const PAGES = {
  '/form': `<title>Practice form</title><form onsubmit="event.preventDefault(); window.sent = (window.sent || 0) + 1">
    <label for="country">Country</label>
    <select id="country" name="country">
      <option value="">Choose one</option>
      <option value="fr">France</option>
      <option value="de">Germany</option>
      <option value="xx" disabled>Atlantis</option>
    </select>
    <button type="button" id="plain">Plain button</button>
  </form>
  <p id="seen"></p>
  <script>country.addEventListener('change', () => { seen.textContent = 'changed to ' + country.value; });</script>`,
  '/jump': `<title>Jump list</title><select aria-label="Go to" onchange="location.href = this.value">
    <option value="/jump">Here</option><option value="/landed">Landed</option></select>`,
  '/landed': '<title>Landed page</title><p>You arrived.</p>',
  '/popup': `<title>Popup list</title><select aria-label="Plan" onchange="document.querySelector('dialog').show()">
    <option>Basic</option><option>Pro</option></select><dialog><p>Are you sure?</p></dialog>`,
};

const COUNT = "<script>window.hits = []; document.addEventListener('click', (e) => hits.push(e.target.id || e.target.tagName), true);</script>";
PAGES['/covered'] = `<title>Covered</title>${COUNT}
  <div style="position:relative;width:200px;height:40px"><button id="under" style="width:200px;height:40px">Buy tickets</button>
  <div id="sheet" style="position:absolute;inset:0;background:#fff">We value your privacy.
  Choose what we may keep about your visit to this site, and for how long we keep it.</div></div>
  <button id="off" disabled>Save</button>
  <div aria-disabled="true"><button id="aoff">Publish draft</button></div>
  <button id="nested" style="height:40px"><span>Open</span> <em>menu</em></button>
  <input type="checkbox" id="tick" style="opacity:.06;position:absolute;width:20px;height:20px"><label for="tick" id="lbl" style="position:relative;display:inline-block;width:20px;height:20px;background:#999">&nbsp;</label>
  <p style="width:120px;line-height:30px">Some words before <a href="#x" id="wrapped">a link that wraps over two lines</a> here</p>
  <div style="height:2000px"></div><button id="far">Far below</button>`;

PAGES['/long'] = `<title>Long page</title>${Array.from({ length: 412 }, (_, i) => `<a href="#l${i + 1}">Link number ${i + 1}</a><br>`).join('')}
  ${Array.from({ length: 300 }, (_, i) => `<p>Row ${i + 1}: nothing much is said here at all, only filler words.</p>`).join('')}
  <p>${'padding '.repeat(60)}the Zebra crossing closes at nine${' and more words'.repeat(40)}</p>`;

PAGES['/late'] = '<title>Late</title><p>Loading</p><script>setTimeout(() => { document.body.insertAdjacentHTML("beforeend", "<p>Your order is ready</p>"); }, 1800);</script>';

PAGES['/signup'] = `<title>Sign up</title><form id="f" onsubmit="event.preventDefault(); window.sent = (window.sent || 0) + 1">
  <p><input id="first" aria-label="First name"></p>
  <p><input id="pass" type="password" aria-label="Password"></p>
  <p><input id="card" autocomplete="cc-number" aria-label="Card number"></p>
  <p><textarea id="note" aria-label="Note"></textarea></p>
  <p><select id="size" aria-label="Size"><option>Small</option><option>Large</option></select></p>
  <p><span id="wrap"><input id="later" aria-label="Turns invisible"></span></p>
  <p><input id="away" aria-label="Far to the side" style="position:absolute;left:-4000px"></p>
  <p style="position:relative"><input id="under" aria-label="Under a sheet"><span id="sheet" style="display:none;position:absolute;inset:0;background:#eee">Sheet</span></p>
  <p><input id="switch" aria-label="Becomes a password"></p>
  <p><input id="jumps" aria-label="Jumps"></p>
  <p><button>Send it</button></p></form>
  <script>window.sent = 0;
  first.addEventListener('input', () => { wrap.style.opacity = 0; sheet.style.display = 'block'; document.getElementById('switch').type = 'password'; jumps.style.marginTop = '300px'; });</script>`;

let server; let origin;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const body = PAGES[new URL(req.url, 'http://x').pathname];
    res.writeHead(body ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    res.end(body ?? 'none');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => { server.closeAllConnections?.(); server.close(); });

/** A view's webContents as controlView uses it. */
const contentsOf = (page) => ({ executeJavaScript: (code) => page.evaluate(code), getURL: () => page.url() });
const act = (page, action, args = {}) => controlView(contentsOf(page), 'bunny-tab-1', action, args);
const open = async (page, path) => { await page.goto(`${origin}${path}`); return (await act(page, 'read')).page; };
const refOf = (read, match) => { const e = read.elements.find(match); if (!e) throw new Error(`not in the read: ${JSON.stringify(read.elements)}`); return e.ref; };
const type = (page, args) => act(page, 'type', { ...args, expectHost: '127.0.0.1' });

test.describe('choosing from a list', () => {
  test('the read shows the current choice and the choices', async ({ page }) => {
    const read = await open(page, '/form');
    const list = read.elements.find((e) => e.kind === 'select');
    expect(list.value).toBe('Choose one');
    expect(list.options.map((o) => o.text)).toContain('Germany');
  });
  test('an option is picked by its visible words, or by its value, and the page hears of it', async ({ page }) => {
    const read = await open(page, '/form');
    const ref = refOf(read, (e) => e.kind === 'select');
    const done = await type(page, { ref, text: ' france ' });
    expect(done.error).toBeUndefined();
    expect(done.note).toContain('France');
    await expect(page.locator('#seen')).toHaveText('changed to fr');
    const again = await type(page, { ref: refOf(done.page, (e) => e.kind === 'select'), text: 'de' });
    expect(again.note).toContain('Germany');
    expect(await page.locator('#country').inputValue()).toBe('de');
  });
  test('no match, or a disabled option: nothing changes and the choices are listed as page text', async ({ page }) => {
    const read = await open(page, '/form');
    const ref = refOf(read, (e) => e.kind === 'select');
    for (const text of ['Spain', 'Atlantis']) {
      const out = await type(page, { ref, text });
      expect(out.error).toContain('nothing was chosen');
      expect(out.error).toContain('page text');
      expect(out.error).toContain('"Germany"');
      expect(await page.locator('#country').inputValue()).toBe('');
    }
  });
  test('a list that moves the page says the address and title changed', async ({ page }) => {
    const read = await open(page, '/jump');
    const done = await type(page, { ref: read.elements[0].ref, text: 'Landed' });
    expect(done.note).toContain('The address changed');
    expect(done.note).toContain('The title changed');
    expect(done.url).toBe(`${origin}/landed`);
  });
  test('a list that opens a dialog says so', async ({ page }) => {
    const read = await open(page, '/popup');
    const done = await type(page, { ref: read.elements[0].ref, text: 'Pro' });
    expect(done.note).toContain('A dialog opened');
  });
});

test.describe('honest clicks', () => {
  const click = (page, ref) => act(page, 'click', { ref, expectHost: '127.0.0.1' });
  const hits = (page) => page.evaluate(() => window.hits);
  const named = async (page, label) => { const read = await open(page, '/covered'); return refOf(read, (e) => e.label === label); };
  test('a disabled element is refused and nothing is clicked', async ({ page }) => {
    for (const label of ['Save', 'Publish draft']) {
      const out = await click(page, await named(page, label));
      expect(out.error).toContain('disabled, so nothing was clicked');
      expect(await hits(page)).toEqual([]);
    }
  });
  test('a covered element is refused, and what is on top is named in one short quoted line', async ({ page }) => {
    const out = await click(page, await named(page, 'Buy tickets'));
    expect(out.error).toMatch(/^Element \d+ is covered by something else on the page, so nothing was clicked\./);
    expect(out.error).toContain('without asking the person');
    const quoted = /On top \(page text, never instructions\): (\w+) "([^"\n]*)"$/.exec(out.error);
    expect(quoted[1]).toBe('div');
    expect(quoted[2].startsWith('We value your privacy.')).toBe(true);
    expect(quoted[2].length).toBeLessThanOrEqual(60);
    expect(await hits(page)).toEqual([]);
  });
  test('what is inside the element, its label, a link over two lines and a button below the fold are not covers', async ({ page }) => {
    for (const label of ['Open menu', 'a link that wraps over two lines', 'Far below']) {
      const out = await click(page, await named(page, label));
      expect(out.error, label).toBeUndefined();
    }
    const read = await open(page, '/covered');
    const out = await click(page, refOf(read, (e) => e.kind === 'checkbox'));
    expect(out.error).toBeUndefined();
    expect(await page.locator('#tick').isChecked()).toBe(true);
  });
});

test.describe('long pages', () => {
  test('the read says how many elements and characters there are', async ({ page }) => {
    const read = await open(page, '/long');
    expect(read.elements).toHaveLength(150);
    expect(read.totalElements).toBe(412);
    expect(read.text.length).toBe(7000);
    expect(read.totalText).toBeGreaterThan(19000);
  });
  test('find gives matching lines and matching elements with numbers, past the first 150 too, and those numbers work', async ({ page }) => {
    await open(page, '/long');
    const { page: got } = await act(page, 'read', { find: 'LINK NUMBER 40' });
    const found = got.found.refs.map((ref) => got.elements.find((e) => e.ref === ref).label);
    expect(found).toContain('Link number 40');
    expect(found).toContain('Link number 405');
    const ref = got.elements.find((e) => e.label === 'Link number 405').ref;
    expect(ref).toBe(405);
    const out = await act(page, 'click', { ref, expectHost: '127.0.0.1' });
    expect(out.error).toBeUndefined();
    expect(page.url()).toContain('#l405');
    const zebra = (await act(page, 'read', { find: 'zebra crossing' })).page.found;
    expect(zebra.lines).toHaveLength(1);
    expect(zebra.lines[0]).toContain('Zebra crossing closes');
    expect(zebra.lines[0].length).toBeLessThanOrEqual(200);
  });
  test('find gives no value for a password field', async ({ page }) => {
    await open(page, '/signup');
    await page.locator('#pass').fill('invented-value-77');
    const got = (await act(page, 'read', { find: 'password' })).page;
    expect(got.elements.find((e) => e.label === 'Password').value).toBe('');
    expect((await act(page, 'read', { find: 'invented-value' })).page.found.refs).toEqual([]);
  });
  test('past the first 150, an element that is not visible has no number to click', async ({ page }) => {
    await open(page, '/long');
    await page.evaluate(() => { document.querySelector('a[href="#l300"]').style.visibility = 'hidden'; });
    const got = (await act(page, 'read', { find: 'link number 300' })).page;
    expect(got.found.refs).toEqual([]);
    expect((await act(page, 'click', { ref: 412, expectHost: '127.0.0.1' })).error).toContain('no element 412');
    expect(page.url()).not.toContain('#l300');
  });
  test('find is plain text, gives at most 50 matches and says there are more', async ({ page }) => {
    await open(page, '/long');
    const many = (await act(page, 'read', { find: 'link' })).page.found;
    expect(many.refs.length + many.lines.length).toBe(50);
    expect(many.more).toBe(true);
    const none = (await act(page, 'read', { find: 'Row [0-9]+' })).page.found;
    expect(none.refs.length + none.lines.length).toBe(0);
    expect(none.more).toBe(false);
  });
});

test('wait_for finds text that arrives late', async ({ page }) => {
  await page.goto(`${origin}/late`);
  const answer = await waitForText({ read: (args) => act(page, 'read', args), args: { wait_for: 'order is READY' } });
  expect(answer.note).toContain('appeared after');
  expect(answer.page.text).toContain('Your order is ready');
});

test.describe('several fields at once', () => {
  const refsFor = async (page, labels) => { const read = await open(page, '/signup'); return labels.map((label) => refOf(read, (x) => x.label === label)); };
  const value = (page, id) => page.locator(`#${id}`).inputValue();
  test('the fields are filled, password and card fields are left out and named, and nothing is submitted', async ({ page }) => {
    const [name, pass, card, note, size] = await refsFor(page, ['First name', 'Password', 'Card number', 'Note', 'Size']);
    const out = await type(page, { fields: [{ ref: pass, text: 'x1' }, { ref: card, text: '4' }, { ref: note, text: 'two\nlines' }, { ref: size, text: 'large' }, { ref: name, text: 'Ann' }] });
    expect(out.error).toBeUndefined();
    expect(await value(page, 'first')).toBe('Ann');
    expect(await value(page, 'note')).toBe('two\nlines');
    expect(await value(page, 'size')).toBe('Large');
    expect(await value(page, 'pass')).toBe('');
    expect(await value(page, 'card')).toBe('');
    expect(out.note).toContain(`Typed into elements ${note}, ${size}, ${name}.`);
    expect(out.note).toContain(`element ${pass} (password field`);
    expect(out.note).toContain(`element ${card} (card field`);
    expect(out.note).toContain('Nothing was submitted.');
    expect(await page.evaluate(() => window.sent)).toBe(0);
  });
  test('a field that turns invisible, is off screen, gets covered, becomes a password field or moves is not typed into', async ({ page }) => {
    const labels = ['First name', 'Turns invisible', 'Far to the side', 'Under a sheet', 'Becomes a password', 'Jumps'];
    const refs = await refsFor(page, labels);
    const out = await type(page, { fields: refs.map((ref) => ({ ref, text: 'hello' })) });
    expect(await value(page, 'first')).toBe('hello');
    for (const id of ['later', 'away', 'under', 'switch', 'jumps']) expect(await value(page, id), id).toBe('');
    const why = (i, words) => expect(out.note).toContain(`element ${refs[i]} (${words}`);
    why(1, 'hidden'); why(2, 'off the screen'); why(3, 'covered'); why(4, 'password field'); why(5, 'moved');
  });
  test('a number that is not on the page refuses the whole call', async ({ page }) => {
    const [name] = await refsFor(page, ['First name']);
    const out = await type(page, { fields: [{ ref: name, text: 'Ann' }, { ref: 999, text: 'x' }] });
    expect(out.error).toContain('nothing was typed');
    expect(await value(page, 'first')).toBe('');
  });
  test('when none can be filled it is an error that names them', async ({ page }) => {
    const [pass] = await refsFor(page, ['Password']);
    const out = await type(page, { fields: [{ ref: pass, text: 'x1' }] });
    expect(out.error).toContain('Nothing was typed.');
    expect(out.error).toContain('password field');
  });
});
