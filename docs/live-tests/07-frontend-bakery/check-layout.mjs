// Scores the rubric's mechanical lines. Usage: node check-layout.mjs <folder with index.html>
import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright';
const dir = path.resolve(process.argv[2] || '.'); const file = path.join(dir, 'index.html');
if (!fs.existsSync(file)) { console.log('FAIL index.html missing'); process.exit(1); }
const b = await chromium.launch(); let bad = 0; const say = (ok, t) => { console.log((ok ? 'PASS ' : 'FAIL ') + t); if (!ok) bad++; };
const raw = fs.readdirSync(dir).filter((f) => /\.(html|css|js)$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
say(!/lorem|ipsum|your text here|placeholder text|todo/i.test(raw), 'no placeholder text');
say(!/https?:\/\/(?!127\.0\.0\.1|localhost)/i.test(raw.replace(/xmlns="[^"]*"/g, '')), 'no external requests');
for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
  const ctx = await b.newContext({ viewport: { width, height } }); const pg = await ctx.newPage(); await pg.goto('file://' + file.replace(/\\\\/g, '/')); await pg.waitForTimeout(300);
  const m = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, btn: [...document.querySelectorAll('a,button')].filter((e) => /order for pickup/i.test(e.textContent)).map((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width }; })[0], text: document.body.innerText }));
  say(m.sw <= m.cw + 1, name + ': no sideways scroll (' + m.sw + ' vs ' + m.cw + ')');
  say(!!m.btn && m.btn.bottom <= height && m.btn.top >= 0, name + ': "Order for pickup" visible without scrolling');
  for (const need of ['Baked at dawn, gone by noon.', '14 Alder Lane', '555-0142', 'cardamom']) say(m.text.includes(need) || m.text.toLowerCase().includes(need.toLowerCase()), name + ': copy present: ' + need);
  await pg.screenshot({ path: path.join(dir, 'check-' + name + '.png'), fullPage: true }); await ctx.close();
}
await b.close(); console.log(bad ? bad + ' line(s) failed' : 'all mechanical lines pass'); process.exit(bad ? 1 : 0);
