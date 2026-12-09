# Simplify and strengthen Bunny: engines, Search this PC, guards, browser

The Chief of Staff wrote this summary on 2026-12-09 from three read-only research files. No code has changed. Spot-checked in the code by the Chief of Staff:
- the browser driver uses synthetic page events (`electron/browserAgent.js:122-157`);
- engine code is about 3,000 lines in `src/server/engines/`;
- engines are wired into `app.js:104-105`.

**Your request:** "i am thinking that adding claude and codex engines are not required and are complicating the whole application including the system search option in quick ask, research thoroughly, then get back to me, with all possible improvements, also i am thinking that we may have added too many guards for the application, and this stops it from working properly, i am thinking we only add guards that are in claude app, no other guards, to simplify and make the application more powerful. also i am thinking we give bunny AI its own browser and browser and search capibilities, like claude, i saw a free github repo for that somewhere, please throrughly research first then update me."

## 1. Claude Code and Codex engines: you're right, remove them

- **What they cost:**
  - about 3,900 lines of engine code and 540 lines of screens, plus a Settings section;
  - 23 unit-test files and 4 end-to-end test files;
  - a gate step and download pins.
  84 of 1,255 changes touched them, and they were behind several of the hardest bugs: the sign-in paste box, record-browser.cmd and T4.
- **Nothing outside Code chats uses them.** Quick ask, schedules, helpers, ordinary chats and phones never run an engine.
- **What you lose:**
  - running chats on your Claude subscription;
  - Codex's sandbox;
  - Claude Code's own agent loop;
  - the engine switch.
  Bunny's own engine becomes the only engine. Its weak spots are retries, context sizing and checking its work, which is phase A of the last review. That has to land first or alongside.
- **How:** two releases.
  - **First release:** engines are hidden, existing engine chats move to Bunny's engine through the existing hand-over, and a button offers to delete the downloaded engine programs and the Claude sign-in, only if you click it.
  - **Next release:** the code is deleted.
  - A few shared parts (unpacking, process running) move out first, because Bunny local and plugin installs use them.
- **Risk:** HIGH, because it touches permission paths, device rules and data in your profile. It needs your go and a Security review.

Full detail: [2026-12-09-tech-lead-engines-pcsearch.md](2026-12-09-tech-lead-engines-pcsearch.md)

## 2. Search this PC: keep it in chats, take it out of the Quick ask bar

The bar has its own second copy of the rules, its own search-and-retry, and a notice passed across three processes. Each of those caused a bug: B1 in v0.1.15, the Starting-line relay, and the pcNotice fix. In ordinary chats it's simple and useful.
- **Risk:** MEDIUM, needs Security.
- **Bonus:** replace "recognise PC text by its wording" with a plain flag.

## 3. Guards: "only Claude's" would make Bunny less safe, but fewer cards is right

**Claude has about 20 guards, and Bunny has nearly all of them.** The difference is mostly defaults and wording.

**Where the friction actually comes from:**
- confusing mode names;
- too many choices;
- four cards Claude doesn't show;
- the window-only bug class (45 commits).

**Bunny-only guards that must stay,** because Bunny is built differently from Claude. Each stops a real attack:
- **The request guard:** without it, any web page open on your PC could drive Bunny and run a program (S-1).
- **Phone and device limits:** without them, someone on your Wi-Fi or with a lost phone could run commands.
- **Own-address and private-address checks:** without them, a page could read Bunny's token and chats, or your router.
- **Install cards:** without them, code from the internet would run before your yes.
- **The local-model check card:** a small local model is a weak judge.

**Remove** (low risk):
- Smart mode's "must be a git folder" condition. Checkpoints undo edits anywhere.
- The model-folder lock and the USB-drive refusal for downloads.

**Simplify** (same protection, fewer cards):
- one mode control with clear names;
- "Don't ask again here" saves a visible rule, as Claude does;
- one trust card per folder instead of two;
- confinement set at trust time, with no separate card;
- `.git` and protected config files ask instead of refusing, which also closes the script-edit gap G2-1;
- one shared list of window-only pages, plus a real-window gate check.

This saves about **2 cards per new folder**, plus the repeat cards.

**Add what Claude has and Bunny lacks:** Claude's classifier blocks these by default:
- sending data out;
- force pushes;
- `git reset --hard`;
- deleting files that already existed;
- `curl | bash`.

Bunny's Auto check can carry the same list. That means fewer cards in Auto, and safer.

Full detail: [2026-12-09-security-guards-vs-claude.md](2026-12-09-security-guards-vs-claude.md)

## 4. Bunny's own browser and search, like Claude

**Bunny already has the right shape.** Its browser panel uses real browser tabs with their own cookies (`electron/browserViews.js`). The weak part is **how the AI drives it**: clicks and typing are faked inside the page, with no page structure, no waiting, and no per-site permission. That's why it feels weaker than Claude's browser.

**The free GitHub options:**

| Repo | Licence | What it is | Fit for Bunny |
|---|---|---|---|
| **Playwright MCP** (Microsoft) | Apache-2.0, 40.8k stars | AI drives a browser through page snapshots | **Best design to copy.** It launches its own Chrome rather than Bunny's panel, so copy its method instead of embedding it. |
| **browser-use** | MIT, 123k stars | The most popular AI browser agent | The model writes Python. Not a fit for an Electron app. |
| **agent-browser** | Apache-2.0, 56k stars | A command-line browser for agents (Rust) | Possible, but a second browser. |
| **BrowserOS** | AGPL | A whole Chromium-based "browser built for agents" | A separate browser, and AGPL. |
| Stagehand, Nanobrowser, Steel, Lightpanda, Crawl4AI | various | | A Chrome extension, a paid service, no Windows support, or Python. Not a fit. |

The repo you saw is most likely **browser-use**, **Playwright MCP**, **agent-browser** or **BrowserOS**. Tell me if one of those rings a bell.

**Recommendation:** keep Bunny's panel and replace its driver with one built on Electron's own browser-debugging connection (Chrome DevTools Protocol), modelled on Playwright MCP. That gives:
- real page snapshots;
- real clicks and typing;
- waiting for pages to load;
- a first-visit permission per site, as Claude does;
- a short list of blocked high-risk sites.

Plus two more pieces:
- **Reading pages:** when a plain fetch gets an empty shell, read it through a hidden browser tab instead.
- **Search:** fall back to searching inside the browser.

| Piece | Size |
|---|---|
| New driver | M |
| Per-site permission and blocked list | S |
| Better page reading | S–M |
| Browser search fallback | S |

**On search:** Claude's search is Anthropic's own service and can't be reused. No free, key-less, unlimited search service exists. Keep Bunny's chain (your own Brave key if you add one, then DuckDuckGo, Bing and Wikipedia) and add the in-browser fallback.

Full detail: [2026-12-09-browser-search-and-claude-guards.md](2026-12-09-browser-search-and-claude-guards.md)

## 5. Recommended order

1. **v0.1.17, resilience** (from the last review): retries, context sized per model, open-steps nudge everywhere. This makes Bunny's engine strong enough to be the only one.
2. **Guards, simplified:** the Remove and Simplify rows above, plus Claude's block-by-default list, plus the five safety items from the autonomy review. Design draws the new cards first.
3. **The browser:** the new driver, per-site permission, better page reading and the search fallback.
4. **Engines out:** hidden in one release, deleted in the next. Search this PC comes out of the Quick ask bar.

Each step needs your go. The guard and engine changes are HIGH.
