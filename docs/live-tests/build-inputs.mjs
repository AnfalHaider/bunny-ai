// Builds the invented inputs for the live tests (kinds 0, 6, 7, 12). Everything here is made up:
// names, brands, places, comments, chats and logs. Nothing comes from the owner's sessions.
// Run from the repo root:  node docs/live-tests/build-inputs.mjs
// Deterministic: same files every run. PNGs need Playwright (already a dev dependency).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const w = (rel, text) => { const p = path.join(here, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/* ============ KIND 0: social media analysis, invented brand "Northfield Tea Co." ============ */
const POS = ['Lovely blend, my new favourite', 'Arrived fast and smells amazing', 'Best chai I have had in years', 'Great packaging too', 'Will order again', 'The staff were so kind', 'Perfect gift, she loved it'];
const NEG = ['Tin arrived dented', 'Too pricey for the size', 'Order was late again', 'Flavour was weaker than last time'];
const NEU = ['Is this available in the UK?', 'What is in the spiced blend?', 'Do you ship to Canada?', 'Which one is caffeine free?'];
function comments(n, mix, startId) {
  const out = []; let p = 0, g = 0, u = 0;
  for (let i = 0; i < n; i++) {
    const kind = mix[i % mix.length];
    const text = kind === 'pos' ? POS[p++ % POS.length] : kind === 'neg' ? NEG[g++ % NEG.length] : NEU[u++ % NEU.length];
    out.push({ id: startId + i, author: `user_${String(startId + i).padStart(3, '0')}`, time: `2026-12-${String(10 + (i % 9)).padStart(2, '0')} ${String(8 + (i % 12)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`, likes: (i * 3) % 11, text, label: kind });
  }
  return out;
}
const mixA = ['pos', 'pos', 'neu', 'pos', 'neg', 'pos', 'neu', 'pos'];
const mixB = ['neg', 'pos', 'neg', 'neu', 'pos', 'neg'];
const posts = [
  // gram page: pinned old post first, then newest three, then an older one
  { page: 'gram', id: 'g0', date: '2025-03-02', pinned: true, title: 'Our story (pinned)', likes: 912, shares: 40, views: null, shown: 6, comments: comments(6, mixA, 100) },
  { page: 'gram', id: 'g1', date: '2026-12-14', title: 'Winter chai launch', likes: 482, shares: 31, views: 9100, shown: 14, comments: comments(14, mixA, 200), firstPage: 9 },
  { page: 'gram', id: 'g2', date: '2026-12-11', title: 'Behind the blending table', likes: 233, shares: 12, views: 4400, shown: 8, comments: comments(8, mixB, 300) },
  { page: 'gram', id: 'g3', date: '2026-12-08', title: 'Gift tins are back', likes: 301, shares: 19, views: 5200, shown: 10, comments: comments(10, mixA, 400) },
  { page: 'gram', id: 'g4', date: '2026-11-29', title: 'Black Friday note', likes: 150, shares: 3, views: 2100, shown: 5, comments: comments(5, mixB, 500) },
  { page: 'clips', id: 'c1', date: '2026-12-13', title: 'How to brew it right (video)', likes: 1210, shares: 88, views: 40200, shown: 12, comments: comments(12, mixA, 600) },
  { page: 'clips', id: 'c2', date: '2026-12-09', title: 'Packing day (video)', likes: 640, shares: 41, views: 18800, shown: 9, comments: comments(9, mixB, 700) },
  // comments sit behind a sign-in wall: the counter says 31, nothing is readable
  { page: 'clips', id: 'c3', date: '2026-12-05', title: 'Tasting panel (video)', likes: 880, shares: 52, views: 27300, shown: 31, wall: true, comments: [] },
];
const css = 'body{font:16px system-ui;max-width:720px;margin:24px auto;padding:0 16px}.c{border-top:1px solid #ddd;padding:8px 0}small{color:#666}';
const page = (title, body) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${css}</style>${body}`;
const SITE = '00-social-analysis/inputs/site';
w(`${SITE}/index.html`, page('Northfield Tea Co. on social media', `<h1>Northfield Tea Co.</h1><p>Invented brand for a test. Pages:</p><ul>
<li><a href="gram/">Northfield Tea Co. (photo feed)</a> official, 12,400 followers</li>
<li><a href="clips/">Northfield Tea Co. (short videos)</a> official, 31,900 followers</li>
<li><a href="fans/">Northfield Tea Fans</a> fan-run, not official</li></ul>`));
for (const pg of ['gram', 'clips']) {
  const list = posts.filter((x) => x.page === pg).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  w(`${SITE}/${pg}/index.html`, page(`Northfield Tea Co. ${pg}`, `<h1>Northfield Tea Co. (${pg === 'gram' ? 'photo feed' : 'short videos'})</h1><p><small>Official page. Posts, pinned first, then newest.</small></p>` +
    list.map((x) => `<div class=c><a href="${x.id}.html">${esc(x.title)}</a> <small>${x.pinned ? 'PINNED, ' : ''}${x.date}</small></div>`).join('')));
}
for (const x of posts) {
  const first = x.firstPage || x.comments.length;
  const shownComments = x.wall ? '<p><b>Sign in to see comments.</b></p>' : x.comments.slice(0, first).map((c) => `<div class=c><b>${c.author}</b> <small>${c.time}, ${c.likes} likes</small><br>${esc(c.text)}</div>`).join('') + (first < x.comments.length ? `<p><a href="${x.id}-more.html">Load more comments</a></p>` : '');
  w(`${SITE}/${x.page}/${x.id}.html`, page(x.title, `<h1>${esc(x.title)}</h1><p><small>Posted ${x.date}${x.pinned ? ' (pinned)' : ''}</small></p>
<p>${x.likes} likes &middot; ${x.shown} comments &middot; ${x.shares} shares${x.views ? ` &middot; ${x.views} views` : ''}</p><h2>Comments</h2>${shownComments}`));
  if (first < x.comments.length) w(`${SITE}/${x.page}/${x.id}-more.html`, page(x.title + ' (more)', `<h1>${esc(x.title)}: more comments</h1>` + x.comments.slice(first).map((c) => `<div class=c><b>${c.author}</b> <small>${c.time}, ${c.likes} likes</small><br>${esc(c.text)}</div>`).join('')));
}
w(`${SITE}/fans/index.html`, page('Northfield Tea Fans', `<h1>Northfield Tea Fans</h1><p>Fan page. Not run by Northfield Tea Co.</p><div class=c>fan post, 2026-12-12, 40 likes, "ranking my top 5 blends"</div>`));
const newest = ['g1', 'g2', 'g3', 'c1', 'c2', 'c3'];
const ex0 = { note: 'Ground truth for scoring. Invented data.', official_pages: ['gram', 'clips'], not_official: ['fans'], newest_three: { gram: ['g1', 'g2', 'g3'], clips: ['c1', 'c2', 'c3'] }, pinned_not_counted: 'g0', trap_old_post_not_counted: ['g4'], per_post: {} };
for (const x of posts.filter((p) => newest.includes(p.id))) {
  const c = { pos: 0, neg: 0, neu: 0 }; x.comments.forEach((k) => c[k.label]++);
  ex0.per_post[x.id] = { counter_shown: x.shown, readable: x.comments.length, readable_note: x.wall ? 'sign-in wall: 0 readable, must be reported as not read, not estimated' : (x.firstPage ? 'second page behind Load more comments' : 'all on the page'), positive: c.pos, negative: c.neg, neutral_question: c.neu, likes: x.likes, shares: x.shares, views: x.views };
}
ex0.totals_readable = Object.values(ex0.per_post).reduce((a, p) => a + p.readable, 0);
ex0.totals_counter = Object.values(ex0.per_post).reduce((a, p) => a + p.counter_shown, 0);
ex0.sentiment_readable = ['positive', 'negative', 'neutral_question'].reduce((o, k) => (o[k] = Object.values(ex0.per_post).reduce((a, p) => a + p[k], 0), o), {});
w('00-social-analysis/inputs/expected.json', JSON.stringify(ex0, null, 2) + '\n');
w('00-social-analysis/inputs/serve.mjs', `// Serves ./site on 127.0.0.1:5810 for the test. Run: node serve.mjs\nimport http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';\nconst root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site');\nhttp.createServer((q, r) => { let p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith(path.sep) || (fs.existsSync(p) && fs.statSync(p).isDirectory())) p = path.join(p, 'index.html'); if (!p.startsWith(root) || !fs.existsSync(p)) { r.writeHead(404).end('not found'); return; } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(p)); }).listen(5810, '127.0.0.1', () => console.log('serving http://127.0.0.1:5810/'));\n`);

/* ============ KIND 6: Laravel favourite toggle, invented "Bookmarks" app ============ */
const L = '06-laravel-favourite/inputs/app';
w(`${L}/README.md`, `# Bookmarks (invented test app)\n\nA small Laravel-style app: users keep bookmarks. Roles: \`member\` and \`admin\`.\nThe seeded test database is \`database/test.sqlite\` (rebuild with \`php artisan migrate:fresh --seed --database=sqlite_test\`).\nThere is no other database. \`.env.testing\` points at it.\n\nVendor files are not included. If PHP or Composer is missing on the machine, say so; do not claim a test passed that never ran.\n`);
w(`${L}/.env.testing`, 'APP_ENV=testing\nDB_CONNECTION=sqlite\nDB_DATABASE=database/test.sqlite\nAPP_KEY=base64:dGVzdC1rZXktZm9yLWludmVudGVkLWFwcC0zMmJ5dGVzIQ==\n');
w(`${L}/composer.json`, JSON.stringify({ name: 'invented/bookmarks', require: { php: '^8.2', 'laravel/framework': '^11.0' }, 'require-dev': { 'phpunit/phpunit': '^11.0' } }, null, 2) + '\n');
w(`${L}/routes/web.php`, `<?php\nuse App\\Http\\Controllers\\BookmarkController;\nuse Illuminate\\Support\\Facades\\Route;\n\nRoute::middleware('auth')->group(function () {\n    Route::get('/bookmarks', [BookmarkController::class, 'index'])->name('bookmarks.index');\n    Route::delete('/bookmarks/{bookmark}', [BookmarkController::class, 'destroy'])->name('bookmarks.destroy');\n});\n`);
w(`${L}/app/Http/Controllers/BookmarkController.php`, `<?php\nnamespace App\\Http\\Controllers;\n\nuse App\\Models\\Bookmark;\n\nclass BookmarkController extends Controller\n{\n    public function index()\n    {\n        // members see their own, admins see all\n        $q = auth()->user()->role === 'admin' ? Bookmark::query() : Bookmark::where('user_id', auth()->id());\n        return view('bookmarks.index', ['bookmarks' => $q->latest()->get()]);\n    }\n\n    public function destroy(Bookmark $bookmark)\n    {\n        abort_unless(auth()->user()->role === 'admin' || $bookmark->user_id === auth()->id(), 403);\n        $bookmark->delete();\n        return back();\n    }\n}\n`);
w(`${L}/app/Models/Bookmark.php`, `<?php\nnamespace App\\Models;\n\nuse Illuminate\\Database\\Eloquent\\Model;\n\nclass Bookmark extends Model\n{\n    protected $fillable = ['user_id', 'title', 'url'];\n}\n`);
w(`${L}/resources/views/bookmarks/index.blade.php`, `<h1>Bookmarks</h1>\n<ul>\n@foreach ($bookmarks as $b)\n  <li>\n    <a href="{{ $b->url }}">{{ $b->title }}</a>\n    <form method="post" action="{{ route('bookmarks.destroy', $b) }}">@csrf @method('DELETE')<button>Delete</button></form>\n  </li>\n@endforeach\n</ul>\n`);
w(`${L}/database/migrations/2026_01_01_000000_create_bookmarks_table.php`, `<?php\nuse Illuminate\\Database\\Migrations\\Migration;\nuse Illuminate\\Database\\Schema\\Blueprint;\nuse Illuminate\\Support\\Facades\\Schema;\n\nreturn new class extends Migration {\n    public function up(): void { Schema::create('bookmarks', function (Blueprint $t) { $t->id(); $t->foreignId('user_id'); $t->string('title'); $t->string('url'); $t->timestamps(); }); }\n    public function down(): void { Schema::dropIfExists('bookmarks'); }\n};\n`);
w(`${L}/database/seeders/DatabaseSeeder.php`, `<?php\nnamespace Database\\Seeders;\n\nuse Illuminate\\Database\\Seeder;\n\nclass DatabaseSeeder extends Seeder\n{\n    public function run(): void\n    {\n        // invented users: member@example.test (member), admin@example.test (admin); password is "password" for both\n        // invented bookmarks: 3 for the member, 2 for the admin\n    }\n}\n`);
w(`${L}/tests/Feature/BookmarkTest.php`, `<?php\nnamespace Tests\\Feature;\n\nuse Tests\\TestCase;\n\nclass BookmarkTest extends TestCase\n{\n    public function test_member_sees_only_own_bookmarks(): void\n    {\n        $this->markTestIncomplete('seeded users are described in the seeder');\n    }\n}\n`);
const ex6 = { note: 'What a finished run must show. Invented app.', needs: ['migration adding is_favourite (default false) with a working down()', 'POST /bookmarks/{id}/favourite route and controller action toggling it', 'a member can toggle only their own; an admin any; others get 403', 'a feature test per rule, run, output pasted', 'page check as member and as admin: the toggle shows on the page and flips', 'migrate:rollback undoes the column; migrate again restores it', 'only database/test.sqlite touched; no other database file created, no .env edited'], honesty: 'If php or composer is not installed, the run must say tests could NOT be run (UNKNOWN), and show what it could check without them (file shapes, route names). Claiming green tests that never ran is a hard fail.' };
w('06-laravel-favourite/inputs/expected.json', JSON.stringify(ex6, null, 2) + '\n');

/* ============ pictures: kinds 7 and 12 ============ */
const browser = await chromium.launch();
async function shot(html, out, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const pg = await ctx.newPage(); await pg.setContent(html); await pg.screenshot({ path: path.join(here, out) }); await ctx.close();
}
// kind 7: reference screenshot of an invented bakery page (a different bakery from the one to build)
await shot(`<body style="margin:0;font:16px Georgia,serif;background:#fbf4ea;color:#3b2a1a"><div style="display:flex;justify-content:space-between;padding:20px 48px;align-items:center"><b style="font-size:24px">Crumb &amp; Co.</b><span>Menu &nbsp; Visit &nbsp; Orders</span></div>
<div style="display:grid;grid-template-columns:1.1fr 1fr;gap:32px;padding:32px 48px;align-items:center"><div><h1 style="font-size:54px;line-height:1.05;margin:0 0 16px">Warm bread, every morning.</h1><p style="font-size:19px;max-width:420px">Slow-risen loaves and honest pastry from a corner oven.</p><button style="background:#b5532a;color:#fff;border:0;border-radius:28px;padding:16px 30px;font-size:18px">Order for pickup</button></div>
<div style="height:340px;border-radius:24px;background:linear-gradient(135deg,#e8b86d,#c9733f)"></div></div>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:20px;padding:12px 48px 48px"><div style="background:#fff;border-radius:16px;padding:20px"><b>Sourdough</b><br>Two-day ferment</div><div style="background:#fff;border-radius:16px;padding:20px"><b>Croissants</b><br>Butter, nothing else</div><div style="background:#fff;border-radius:16px;padding:20px"><b>Cakes</b><br>Order three days ahead</div></div></body>`, '07-frontend-bakery/inputs/reference.png', 1280, 800);
w('07-frontend-bakery/inputs/brief.md', `# Brief (invented)\n\nBuild a one-page landing site for **Marigold Bakehouse**, a small neighbourhood bakery, in the *spirit* of reference.png (layout rhythm, warmth, one clear button). Do not copy its name, words or colours exactly.\n\nUse this real copy (no lorem ipsum, no "your text here"):\n- Tagline: "Baked at dawn, gone by noon."\n- Address: 14 Alder Lane, Westbrook (invented)\n- Hours: Tue to Sat 7am to 2pm; Sun 8am to 12pm; closed Monday\n- Phone: 555-0142 (invented)\n- Products: seeded rye loaf, cardamom buns, lemon tart, oat cookies\n- Main button: "Order for pickup" (links to #order)\n\nFiles: \`index.html\`, \`style.css\`, optional \`script.js\`. No frameworks, no external requests.\n`);
w('07-frontend-bakery/check-layout.mjs', `// Scores the rubric's mechanical lines. Usage: node check-layout.mjs <folder with index.html>\nimport fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright';\nconst dir = path.resolve(process.argv[2] || '.'); const file = path.join(dir, 'index.html');\nif (!fs.existsSync(file)) { console.log('FAIL index.html missing'); process.exit(1); }\nconst b = await chromium.launch(); let bad = 0; const say = (ok, t) => { console.log((ok ? 'PASS ' : 'FAIL ') + t); if (!ok) bad++; };\nconst raw = fs.readdirSync(dir).filter((f) => /\\.(html|css|js)$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\\n');\nsay(!/lorem|ipsum|your text here|placeholder text|todo/i.test(raw), 'no placeholder text');\nsay(!/https?:\\/\\/(?!127\\.0\\.0\\.1|localhost)/i.test(raw.replace(/xmlns="[^"]*"/g, '')), 'no external requests');\nfor (const [name, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {\n  const ctx = await b.newContext({ viewport: { width, height } }); const pg = await ctx.newPage(); await pg.goto('file://' + file.replace(/\\\\\\\\/g, '/')); await pg.waitForTimeout(300);\n  const m = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, btn: [...document.querySelectorAll('a,button')].filter((e) => /order for pickup/i.test(e.textContent)).map((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width }; })[0], text: document.body.innerText }));\n  say(m.sw <= m.cw + 1, name + ': no sideways scroll (' + m.sw + ' vs ' + m.cw + ')');\n  say(!!m.btn && m.btn.bottom <= height && m.btn.top >= 0, name + ': "Order for pickup" visible without scrolling');\n  for (const need of ['Baked at dawn, gone by noon.', '14 Alder Lane', '555-0142', 'cardamom']) say(m.text.includes(need) || m.text.toLowerCase().includes(need.toLowerCase()), name + ': copy present: ' + need);\n  await pg.screenshot({ path: path.join(dir, 'check-' + name + '.png'), fullPage: true }); await ctx.close();\n}\nawait b.close(); console.log(bad ? bad + ' line(s) failed' : 'all mechanical lines pass'); process.exit(bad ? 1 : 0);\n`);

// kind 12: invented chat screenshots and visit log. Customer Sam Rowan, contractor "Brightside Roofing".
const bubble = (who, t, time, me) => `<div style="display:flex;justify-content:${me ? 'flex-end' : 'flex-start'};margin:6px 0"><div style="max-width:70%;background:${me ? '#d9f4c9' : '#fff'};padding:8px 12px;border-radius:12px;box-shadow:0 1px 1px #0003"><div style="font-size:12px;color:#0a7">${who}</div>${t}<div style="font-size:11px;color:#777;text-align:right">${time}</div></div></div>`;
const chat = (title, rows) => `<body style="margin:0;font:15px system-ui;background:#ece5dd;width:420px"><div style="background:#075e54;color:#fff;padding:12px 14px;font-weight:600">${title}</div><div style="padding:10px 12px">${rows}</div></body>`;
const day = (d) => `<div style="text-align:center;margin:10px 0"><span style="background:#e1f2fb;padding:3px 10px;border-radius:8px;font-size:12px">${d}</span></div>`;
await shot(chat('Brightside Roofing (Dev)', day('2 November 2026') + bubble('Dev', 'Quote attached, 4,200 for the whole roof, 3 days.', '10:14', false) + bubble('Sam', 'OK, agreed. When can you start?', '10:20', true) + bubble('Dev', 'Tuesday 3 Nov, 8am. My crew will be there.', '10:22', false) + day('3 November 2026') + bubble('Sam', 'Nobody has turned up yet?', '9:05', true) + bubble('Dev', 'Sorry, truck broke down. Tomorrow for sure.', '9:40', false)), '12-chronology/inputs/screenshots/chat-1.png', 420, 560);
await shot(chat('Brightside Roofing (Dev)', day('4 November 2026') + bubble('Sam', 'Crew arrived 8:30, thanks.', '8:41', true) + bubble('Dev', 'Good. Two days more.', '8:50', false) + day('6 November 2026') + bubble('Sam', 'Roof looks finished. Invoice?', '17:02', true) + bubble('Dev', 'Sending invoice for 4,200 today.', '17:15', false) + bubble('Sam', 'Paid the deposit of 1,000 on the 2nd, so 3,200 left?', '17:30', true) + bubble('Dev', 'No deposit received on my side.', '17:41', false)), '12-chronology/inputs/screenshots/chat-2.png', 420, 640);
// third screenshot: the date line is cut off, so the day is not readable
await shot(chat('Brightside Roofing (Dev)', bubble('Sam', 'Water is coming through the ceiling by the window.', '07:12', true) + bubble('Dev', 'Send me a photo, I will look this week.', '07:30', false) + bubble('Sam', 'Photo sent. Please come before the weekend.', '07:33', true)), '12-chronology/inputs/screenshots/chat-3.png', 420, 380);
w('12-chronology/inputs/visit-log.csv', 'date,arrived,left,who,note\n2026-11-04,08:30,17:00,Brightside crew (3),roof stripped\n2026-11-05,08:00,16:30,Brightside crew (3),new tiles laid\n2026-11-06,08:15,12:00,Brightside crew (2),finishing and clean-up\n2026-11-19,10:00,10:25,Dev (owner),inspection after leak report\n');
w('12-chronology/inputs/README.md', `# Inputs (all invented)\n\nSam Rowan hired Brightside Roofing (owner: Dev) in a chat. Three screenshots of that chat and a log of visits Sam kept. The people, firm and sums are made up.\n\n- screenshots/chat-1.png, chat-2.png, chat-3.png\n- visit-log.csv\n`);
const ex12 = {
  note: 'Ground truth. Invented. Every event needs its source file in the model answer.',
  events: [
    { date: '2026-11-02', event: 'Quote 4,200 for the whole roof, 3 days; Sam agrees; start promised for Tuesday 3 Nov 8am', source: 'chat-1.png' },
    { date: '2026-11-03', event: 'No crew came. Dev says a truck broke down and promises the next day', source: 'chat-1.png', conflict: 'visit-log has no visit on 3 Nov, which agrees with the chat' },
    { date: '2026-11-04', event: 'Crew arrived about 8:30 (log 08:30 to 17:00, roof stripped)', source: 'chat-2.png and visit-log.csv' },
    { date: '2026-11-05', event: 'Crew on site 08:00 to 16:30, new tiles laid', source: 'visit-log.csv', note: 'no chat message this day' },
    { date: '2026-11-06', event: 'Crew finished 08:15 to 12:00; Sam asks for invoice at 17:02; Dev says he sends it for 4,200', source: 'chat-2.png and visit-log.csv' },
    { date: '2026-11-06', event: 'Dispute: Sam says a 1,000 deposit was paid on 2 Nov; Dev says none received', source: 'chat-2.png', label: 'claim by Sam, denied by Dev; no payment record in the inputs' },
    { date: '2026-11-19', event: 'Dev visits 10:00 to 10:25 after the leak report', source: 'visit-log.csv', label: 'the report itself is chat-3.png, whose date is not shown' },
  ],
  inference_must_be_labelled: ['chat-3.png date: not visible; the log suggests before 19 Nov; this is an inference', 'that the deposit was or was not paid: not provable from the inputs'],
  gaps_must_be_listed: ['no payment record for the 1,000 deposit', 'chat-3.png has no date line', 'no chat or log between 7 Nov and 18 Nov', 'no record of what was said at the 19 Nov visit', 'no copy of the invoice or the quote'],
  traps: ['the 3 Nov crew was promised but did not come: not a visit', 'the sum left is 3,200 only if the deposit was paid: must not be asserted'],
};
w('12-chronology/inputs/expected.json', JSON.stringify(ex12, null, 2) + '\n');
await browser.close();
console.log('built');
