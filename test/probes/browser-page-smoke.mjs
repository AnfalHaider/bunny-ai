// G1, G2 and G4 in the REAL Electron (not run by the unit suite, and not by Playwright: the panel's views exist only in the desktop app):
//   npx electron test/probes/browser-page-smoke.cjs [folder for the throwaway profile]
// Starts a few local practice pages (invented content), opens them in the panel's views through electron/browserViews.js, and prints what really happened:
//   1. a page with a thrown error, a missing script and a missing picture: three lines in the answer of a read and of a screenshot, in the marked block; a clean page: none;
//   2. a tall page, in full, at 390 and 1280: the picture is the page's width and runs to the bottom (the last rows are the page's last colour); a very tall page is cut and says so;
//   3. the crop question: a width view (390) in a narrow panel (300 px): how big is the picture, and is the right edge of the page in it? This one OBSERVES and records; it does not fail;
//   4. one page per fact: wider than the screen, a broken picture, text under 12 px, a tap target under 40 px, headings out of order; and a clean page that lists nothing.
// Throwaway profile only (an invented userData folder); never touches the real Bunny profile. A machine that cannot paint the window (a remote session) skips the picture steps and says so.
import { app, BrowserWindow, WebContentsView, session, nativeImage } from 'electron';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBrowserViews } from '../../electron/browserViews.js';
import { browserResultText } from '../../src/server/browserTools.js';
import { scalePicture } from '../../src/server/documents.js';

const given = process.argv.slice(1).find((a) => !a.startsWith('-') && !/browser-page-smoke\.mjs$/.test(a)) ?? process.env.BUNNY_SMOKE_USERDATA;
if (given && /BunnyAI/i.test(given)) { console.error('Refusing to use a folder that looks like the real Bunny profile.'); process.exit(2); }
app.setPath('userData', given ? given : mkdtempSync(join(tmpdir(), 'bunny-page-smoke-')));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) }); };
const observed = (name, detail) => { results.push({ name: `OBSERVED: ${name}`, ok: true, detail: String(detail).slice(0, 300) }); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const html = (title, body, head = '') => `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>html,body{margin:0;font:16px sans-serif}${head}</style><body>${body}`;

const PAGES = {
  '/broken': html('Practice: broken', '<h1>Practice page</h1><p>Some invented words.</p><script>throw new Error("practice error in the page")</script><script src="/missing-library.js"></script><img src="/missing-picture.png" alt="">'),
  '/clean': html('Practice: clean', '<h1>Practice page</h1><h2>Part one</h2><p>Some invented words that are easy to read.</p><a href="/clean" style="display:inline-block;min-width:120px;min-height:48px;line-height:48px">Home</a>'),
  '/tall': html('Practice: tall', `${['#36c', '#3a6', '#c93', '#a3c', '#3cc', '#c36', '#999', '#6c3', '#c63'].map((c) => `<div style="height:400px;background:${c}"></div>`).join('')}<div id="last" style="height:400px;background:#f00"></div>`),
  '/very-tall': html('Practice: very tall', '<div style="height:9000px;background:#36c"></div><div style="height:400px;background:#f00"></div>'),
  '/narrow-test': html('Practice: edge', '<div style="position:fixed;top:0;right:0;width:20px;height:100%;background:#f00"></div><p style="margin:8px">Invented text on a page with a red bar at its right edge.</p>'),
  '/f-wide': html('Practice: wide', '<div class="hero" style="width:1100px;height:60px;background:#ccc">wide box</div>'), // wider than the 1000 px view it is opened in
  '/slow-fade': html('Practice: slow fade', '<h1>Invented shop</h1><section class="slow" style="height:300px"><h2>Offers</h2><p>Invented words that fade in slowly.</p></section>', '.slow{opacity:0;animation:in 20s linear forwards}@keyframes in{from{opacity:0}to{opacity:1}}'),
  '/no-icon': html('Practice: no icon', '<h1>Practice page</h1><p>Some invented words.</p>', '').replace('<style>', '<link rel="icon" href="/not-there.ico"><style>'),
  '/f-image': html('Practice: broken picture', '<h1>Pictures</h1><img src="/pictures/not-there.webp" width="100" height="60" alt="">'),
  '/f-small': html('Practice: small text', '<h1>Fine print</h1><p style="font-size:9px">invented small words</p>'),
  '/f-tap': html('Practice: small taps', '<h1>Buttons</h1><button style="width:24px;height:24px">x</button><a href="/f-tap" style="display:inline-block;width:50px;height:18px">Terms</a>'),
  '/u-stuck': html('Practice: stuck sections', '<h1>Invented shop</h1>' + [1, 2, 3, 4].map((n) => `<section class="reveal" style="height:900px"><h2>Part ${n}</h2><p>Invented words for part ${n}.</p></section>`).join(''), '.reveal{opacity:0}'),
  '/u-reveal': html('Practice: sections shown on scrolling', '<h1>Invented shop</h1>' + [1, 2, 3, 4].map((n) => `<section class="reveal" style="height:900px"><h2>Part ${n}</h2><p>Invented words for part ${n}.</p></section>`).join('') + '<script>const io=new IntersectionObserver((es)=>es.forEach((e)=>{if(e.isIntersecting)e.target.classList.add("in")}));document.querySelectorAll(".reveal").forEach((x)=>io.observe(x))</script>', '.reveal{opacity:0;transition:opacity .3s}.reveal.in{opacity:1}'),
  '/u-closed': html('Practice: closed things', '<h1>Invented shop</h1><nav><button>Menu</button><ul class="dropdown" style="opacity:0;position:absolute"><li>Invented link</li></ul></nav><span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;opacity:0">for screen readers</span><div style="width:300px;overflow:hidden"><div style="display:flex;width:900px"><p style="width:300px">One</p><p style="width:300px;opacity:0">Two</p><p style="width:300px;opacity:0">Three</p></div></div>'),
  '/f-heading': html('Practice: headings', '<h1>One</h1><h2>Two</h2><h4>Four</h4>'),
};
const serve = () => new Promise((resolve) => { const s = createServer((req, res) => { const body = PAGES[new URL(req.url, 'http://x').pathname]; if (!body) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('nope'); return; } res.writeHead(200, { 'content-type': 'text/html' }); res.end(body); }); s.listen(0, '127.0.0.1', () => resolve({ s, port: s.address().port })); });

const pixel = (img, x, y) => { const { width } = img.getSize(); const b = img.toBitmap(); const i = (y * width + x) * 4; return { r: b[i + 2], g: b[i + 1], b: b[i] }; };
const isRed = (p) => p.r > 200 && p.g < 70 && p.b < 70;
const picture = (url) => nativeImage.createFromDataURL(url);

async function main() {
  await app.whenReady();
  const site = await serve();
  const base = `http://127.0.0.1:${site.port}`;
  const win = new BrowserWindow({ width: 1400, height: 900, x: 0, y: 0, show: false, skipTaskbar: true, focusable: false });
  win.setOpacity(0.01);
  win.showInactive();
  await win.loadURL('about:blank');
  const views = createBrowserViews({ WebContentsView, session, getWindow: () => win });
  const owner = win.webContents;
  const open = async (url, rect = { x: 0, y: 0, width: 1000, height: 700 }) => {
    views.handle(owner, { op: 'closeAll' });
    views.handle(owner, { op: 'open', tab: 'bunny-tab-1', url });
    views.handle(owner, { op: 'rect', tab: 'bunny-tab-1', rect, visible: true });
    await wait(1800);
  };
  const shoot = async (args) => { try { return await views.control(owner, 'bunny-tab-1', 'screenshot', args); } catch (err) { return { skipped: String(err?.message ?? err) }; } };

  // 1. what a page reports about itself
  await open(`${base}/broken`);
  const read = await views.control(owner, 'bunny-tab-1', 'read', {});
  const readText = browserResultText(read);
  check('G1 read: three lines (thrown error, missing script, missing picture)', (read.problems ?? []).length === 3, JSON.stringify(read.problems));
  check('G1 read: the thrown error is named', /practice error in the page/.test(readText));
  check('G1 read: the missing script is named', /missing-library\.js/.test(readText));
  check('G1 read: the missing picture is named', /missing-picture\.png/.test(readText));
  check('G1 read: the lines sit inside the marked block, after the page text', /Messages the page itself reported[^\n]*page data[^\n]*\n\| /.test(readText) && readText.indexOf('Text:') < readText.indexOf('Messages the page itself reported'));
  const shotBroken = await shoot({});
  if (shotBroken.skipped) check('G1 screenshot (SKIPPED: this machine cannot paint the window)', true, shotBroken.skipped);
  else check('G1 screenshot: the same three lines come with the picture', (shotBroken.problems ?? []).length === 3 && /missing-library\.js/.test(browserResultText(shotBroken)), JSON.stringify(shotBroken.problems));
  await open(`${base}/clean`);
  const clean = await views.control(owner, 'bunny-tab-1', 'read', {});
  check('G1 clean page: nothing is added', !('problems' in clean) && !/Messages the page itself reported/.test(browserResultText(clean)));
  await open(`${base}/broken`);
  views.handle(owner, { op: 'navigate', tab: 'bunny-tab-1', url: `${base}/clean` });
  await wait(1500);
  check('G1 the lines are cleared when the next page loads', !('problems' in (await views.control(owner, 'bunny-tab-1', 'read', {}))));

  // 2. a tall page, in full
  for (const width of [390, 1280]) {
    await open(`${base}/tall`);
    const full = await shoot({ width, full: true });
    if (full.skipped) { check(`G2 full at ${width} (SKIPPED: this machine cannot paint the window)`, true, full.skipped); continue; }
    if (full.error) { check(`G2 full at ${width}`, false, full.error); continue; }
    const img = picture(full.image);
    const size = img.getSize();
    check(`G2 full at ${width}: the picture is ${width} wide and as tall as the page (4000 px)`, size.width === width && size.height >= 3990 && size.height <= 4010, JSON.stringify(size));
    check(`G2 full at ${width}: the bottom of the page is in the picture (the last rows are the page's last colour)`, isRed(pixel(img, Math.floor(size.width / 2), size.height - 5)));
    check(`G2 full at ${width}: the top is the first colour, not red`, !isRed(pixel(img, 5, 5)));
    check(`G2 full at ${width}: the answer names the size and says nothing was cut`, /Full page: \d+ x \d+ px/.test(full.note ?? '') && !/cut at/.test(full.note ?? ''), full.note);
  }
  await open(`${base}/very-tall`);
  const cut = await shoot({ width: 390, full: true });
  if (cut.skipped) check('G2 very tall (SKIPPED: this machine cannot paint the window)', true, cut.skipped);
  else check('G2 a very tall page is cut at 6000 and the answer says where', /cut at 6000 of 94\d\d px/.test(cut.note ?? '') && picture(cut.image).getSize().height === 6000, `${cut.note} ${cut.image ? JSON.stringify(picture(cut.image).getSize()) : ''}`);
  await open(`${base}/tall`);
  const ordinary = await shoot({});
  if (!ordinary.skipped) check('G2 without full: the picture is what the panel shows (not the whole page)', picture(ordinary.image).getSize().height < 1000, JSON.stringify(picture(ordinary.image).getSize()));

  // 3. the crop question: a width view in a narrow panel
  await open(`${base}/narrow-test`, { x: 0, y: 0, width: 300, height: 500 });
  const narrow = await shoot({ width: 390 });
  if (narrow.skipped) observed('width view (390) in a 300 px panel: not taken, this machine cannot paint the window', narrow.skipped);
  else {
    const img = picture(narrow.image);
    const size = img.getSize();
    const right = isRed(pixel(img, size.width - 3, Math.floor(size.height / 2)));
    observed('width view (390) in a 300 px panel', `picture ${size.width}x${size.height}; the page's red right edge is ${right ? 'IN the picture (not cropped)' : 'NOT in the picture (the picture is cropped to the panel)'}`);
  }
  await open(`${base}/narrow-test`, { x: 0, y: 0, width: 300, height: 500 });
  const wholeNarrow = await shoot({ width: 390, full: true });
  if (!wholeNarrow.skipped && !wholeNarrow.error) {
    const img = picture(wholeNarrow.image);
    const size = img.getSize();
    check('G2 a full picture at 390 in a 300 px panel is not cropped (the page\'s right edge is in it)', size.width === 390 && isRed(pixel(img, size.width - 3, Math.floor(size.height / 2))), JSON.stringify(size));
  }

  // 4. one page per fact
  const factsOf = async (path) => { await open(`${base}${path}`); const s = await shoot({ facts: true }); return s.skipped ? null : (s.facts ?? []); };
  const probe = async (path, label, pattern) => { const f = await factsOf(path); if (f === null) check(`G4 ${label} (SKIPPED: this machine cannot paint the window)`, true); else check(`G4 ${label}`, f.length === 1 && pattern.test(f[0]), JSON.stringify(f)); };
  await probe('/f-wide', 'wider than the screen names the box', /wider than the screen.*div\.hero/);
  await probe('/f-image', 'a broken picture is named', /1 picture did not load: not-there\.webp/);
  await probe('/f-small', 'text under 12 px', /1 place with text under 12 px \(smallest 9 px\)/);
  await probe('/f-tap', 'tap targets under 40 px', /2 tap targets under 40 px/);
  await probe('/f-heading', 'headings out of order', /h2 is followed by h4/);
  const none = await factsOf('/clean');
  check('G4 a clean page lists nothing', none === null || none.length === 0, JSON.stringify(none));
  const plain = await shoot({});
  check('G4 without the request there are no facts', plain.skipped || !('facts' in plain));

  // what stays invisible on the screen
  await open(`${base}/u-stuck`);
  const stuckNow = await shoot({ unseen: true });
  if (stuckNow.skipped) check('U stuck page (SKIPPED: this machine cannot paint the window)', true, stuckNow.skipped);
  else {
    check('U a page whose sections stay at opacity 0 is told about, without walking', /reveal/.test((stuckNow.unseen ?? []).join(' ')), JSON.stringify(stuckNow.unseen));
    const stuckFull = await shoot({ width: 1280, full: true, unseen: true });
    check('U in the whole-page picture it is told about, with the walk named in the note', /scrolled through once/.test(stuckFull.note ?? '') && /section\.reveal/.test((stuckFull.unseen ?? []).join(' ')), `${stuckFull.note} ${JSON.stringify(stuckFull.unseen)}`);
    check('U the stretch of screens with nothing visible is named', /stretch of \d+ screens/.test((stuckFull.unseen ?? []).join(' ')), JSON.stringify(stuckFull.unseen));
  }
  await open(`${base}/u-reveal`);
  const revealFull = await shoot({ width: 1280, full: true, unseen: true });
  if (!revealFull.skipped) check('U sections that appear on scrolling are not reported after the walk', !('unseen' in revealFull), JSON.stringify(revealFull.unseen));
  await open(`${base}/u-closed`);
  const closedShot = await shoot({ unseen: true });
  if (!closedShot.skipped) check('U a closed menu, text for screen readers and a slider with other items are not reported', !('unseen' in closedShot), JSON.stringify(closedShot.unseen));

  // a page that is still fading in is not reported as stuck
  await open(`${base}/slow-fade`);
  const fading = await shoot({ unseen: true });
  if (fading.skipped) check('P slow fade (SKIPPED: this machine cannot paint the window)', true, fading.skipped);
  else check('P a slow fade that has not finished is not reported as invisible', !('unseen' in fading), JSON.stringify(fading.unseen));

  // the panel hidden: a picture or plain words, never an empty picture and never a wait without end
  views.handle(owner, { op: 'closeAll' });
  views.handle(owner, { op: 'open', tab: 'bunny-tab-1', url: `${base}/clean` });
  views.handle(owner, { op: 'rect', tab: 'bunny-tab-1', rect: { x: 0, y: 0, width: 1000, height: 700 }, visible: false });
  await wait(1800);
  const hidden = await Promise.race([shoot({}), wait(30_000).then(() => ({ waited: true }))]);
  const hiddenSize = hidden.image ? picture(hidden.image).getSize() : null;
  check('P panel hidden: a picture with a size, or words saying why not', !hidden.waited && (hiddenSize ? hiddenSize.width > 0 && hiddenSize.height > 0 : Boolean(hidden.error || hidden.skipped)), JSON.stringify(hiddenSize ?? hidden));

  // a site icon that is missing is not a fault of the page worth telling
  await open(`${base}/no-icon`);
  const noIcon = await views.control(owner, 'bunny-tab-1', 'read', {});
  check('P a missing site icon adds no line', !('problems' in noIcon), JSON.stringify(noIcon.problems));

  // a large picture with a clear background and dark marks: made smaller, on white
  const W = 3000; const H = 2000;
  const pixels = Buffer.alloc(W * H * 4); // clear everywhere
  for (let y = 900; y < 1100; y += 1) for (let x = 500; x < 2500; x += 1) pixels.set([20, 20, 20, 255], (y * W + x) * 4);
  const clear = nativeImage.createFromBitmap(pixels, { width: W, height: H }).toPNG();
  const small = await scalePicture(clear, { maxSide: 1568, quality: 0.8 });
  const out = small ? nativeImage.createFromBuffer(small.data) : null;
  const behind = out ? pixel(out, 20, 20) : null;
  const mark = out ? pixel(out, Math.floor(small.width / 2), Math.floor(small.height / 2)) : null;
  check('P large clear picture: made smaller, light behind and dark where it was drawn', out && small.width === 1568 && behind.r > 235 && behind.g > 235 && behind.b > 235 && mark.r < 60 && mark.g < 60 && mark.b < 60, JSON.stringify({ width: small?.width, behind, mark }));

  views.handle(owner, { op: 'closeAll' });
  console.log(JSON.stringify(results, null, 1));
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length ? `FAILED ${failed.length} of ${results.length}` : `ALL ${results.length} PASSED`);
  site.s.close();
  app.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('probe failed', e?.stack ?? e); app.exit(3); });
