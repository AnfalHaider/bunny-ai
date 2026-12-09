# Bunny's own browser and search, and what the Claude app actually guards

Researcher, 2026-12-09. For the owner's words (typed in the Chief of Staff's chat, 2026-12-09): "we only add guards that are in claude app, no other guards, to simplify and make the application more powerful ... give bunny AI its own browser and browser and search capabilities, like claude, i saw a free github repo for that somewhere."

Scope: part A (browser and search) and part B (Claude's guards). The owner's first sentence about removing the Claude Code and Codex engines is not part of this note.
Method: read-only. GitHub metadata and READMEs through the GitHub API (read 2026-12-09), vendor docs downloaded as text, Bunny's code at origin/main `7434bc79` (package version 0.1.16) read with `file:line`. Nothing installed, run or tested. Rule R4 applied: free only, no paid key, no billing account, no free tier we would outgrow. UNKNOWN where a page did not say.

## Short answers

1. **Bunny already has what Claude's built-in browser is, in shape:** a browser panel of real Electron views (`WebContentsView`) in a separate cookie partition (`electron/browserViews.js:1-20`), driven by the model with numbered links and fields. What it lacks is a **sturdy driver**: it clicks and types by firing synthetic DOM events through `executeJavaScript` (`electron/browserAgent.js:122-157,178`), which many sites ignore, and it has no accessibility-tree view, no waiting for the page, and no first-visit permission per site.
2. **No free project is a drop-in "Claude browser" for an Electron app.** The repos split into (a) browsers or extensions that are separate programs (BrowserOS, Nanobrowser), (b) Node or Python libraries that start their own Chrome (Playwright MCP, browser-use, Stagehand, agent-browser), and (c) servers or headless engines that are heavy or have no Windows build (Steel, Lightpanda). The repo the owner saw is most likely **browser-use** (123,000 stars), **Playwright MCP**, **agent-browser** or **BrowserOS** ("The browser built for your agents", 14,600 stars, AGPL): I cannot know which.
3. **Recommendation (size M):** keep Bunny's own panel and replace the driver with a **Chrome DevTools Protocol driver over Electron's own `webContents.debugger`**, using Playwright MCP's accessibility-snapshot design (Apache-2.0) as the model. Add per-site first-use permission like Claude's. No new download, no Python, no Node child, no second browser.
4. **Search:** Claude's own web search runs on Anthropic's backend and "is not configurable"; **no free, key-less, unlimited search API exists** for Bunny to copy. Keep the provider ladder, add a browser-driven fallback (open a results page in the panel like a person), and render JavaScript pages through a hidden view when `read_url` gets an empty shell (S each).
5. **Guards:** Claude's apps do not guard "less". The list in part B has about twenty separate mechanisms. What differs is the **defaults**: reads inside the folder are free, the Bash sandbox is off on native Windows, Auto is the starting mode, some documentation domains never ask, a prompt offers "don't ask again". Security should map Bunny against that list.

## Part A. Browser and search

### A1. What Claude has

**Built-in browser** (Claude Desktop, inside Cowork; [article](https://support.claude.com/en/articles/16607400.md)): a browser opens in a side panel next to the task; Claude "opens sites, reads pages, clicks, types, and fills forms while you watch"; it "has the same browsing capabilities as Claude in Chrome"; it does not touch your own tabs or logins. Windows, Mac and Linux (beta) on Pro, Max, Ultra; Team and Enterprise unless an owner turns it off. The first time you can "Import cookies" site by site (from Firefox on Windows; Chrome, Edge, Brave and Firefox on macOS and Linux); logins stay across sessions. A setting picks the preferred browser (built-in or Claude in Chrome). Safety: "asks for your permission before acting on a site for the first time", "high-risk sites are blocked", "every action runs through safety checks that compare what Claude is doing with what you asked for".
**Claude in Chrome** (extension, paid plans; [page](https://claude.com/claude-in-chrome)) works in the user's own signed-in Chrome.
**Web search:** "best for straightforward, factual queries that can be answered with one or two tool calls"; **Research** for "five or more tool calls over 1-3 minutes" ([when to use](https://support.claude.com/en/articles/11095361-use-web-search-in-claude.md)). In Claude Code, `WebSearch` "runs a query against Anthropic's web search backend and returns result titles and URLs", up to eight backend searches per call, with allowed or blocked domains; "**The search backend is not configurable**"; another provider comes in as an MCP server ([tools reference](https://code.claude.com/docs/en/tools-reference.md)).
**Web fetch:** a separate model call reads the page and returns an answer (Claude "doesn't see the full text" for most pages); the first 100,000 characters; a 15-minute page cache; redirects to a different host are returned, not followed; localhost and dotless hostnames are refused; a download times out after five minutes; some documentation domains never ask ([same page](https://code.claude.com/docs/en/tools-reference.md)).

### A2. What Bunny has today (origin/main `7434bc79`)

| Piece | What it does | Where |
|---|---|---|
| Browser panel | Each tab is a real `WebContentsView` laid over the panel, in the partition `persist:bunny-browser`; sandboxed, no Node, no preload; http(s) only; never Bunny's own port; asks for no camera or location; a download is stopped; a link that wants a new window becomes a new tab | `electron/browserViews.js:1-20,44,95` |
| Driving the page | The model gets `browser_open`, `browser_read`, `browser_click`, `browser_type`, `browser_scroll`, `browser_back`, `browser_screenshot`, `browser_inspect`, `browser_compare`, `browser_capture` | `src/server/browserTools.js:28-43` |
| How a click or key is made | An injected script numbers links, buttons and fields (`data-bunny-ref`), then fires `PointerEvent`, `MouseEvent`, `InputEvent`, `KeyboardEvent` objects at the element and calls `execCommand('insertText')`; these are **synthetic events** (not trusted input) | `electron/browserAgent.js:1-35,122-157,178` |
| Screenshot | `capturePage` | `electron/browserAgent.js:229` |
| Per-site hook | `siteAllows(details)` can cancel a request; what sets it: UNKNOWN (not read) | `electron/browserViews.js:95,113,289` |
| Web search | Providers tried in order until one returns relevant hits: Brave (only with the person's own key, header `X-Subscription-Token`), DuckDuckGo's HTML page, Bing's page, Wikipedia; a provider that refused rests a few minutes; the same query is answered from memory for two minutes; the source is named | `src/server/webSearch.js:1-14,70,93,117,140,168` |
| Why several | "DuckDuckGo's free page shows a check page after about ten searches in a few minutes" | `src/server/webSearch.js:3` |
| Reading a page | `read_url`: plain fetch of a public address (5 MB, no private addresses, redirects re-checked), tags stripped, cut to 12,000 characters; **no JavaScript is run**, so single-page apps return little; a GitHub repo link reads its README | `src/server/pluginImport.js:234-262`, `src/server/appTools.js:33,495` |
| Quick ask | only `web_search` and `read_url` | `src/server/app.js:129` |
| Computer use | Windows PowerShell screenshot, click, type, key, scroll, drag | `src/server/computer.js:2-6` |

Gaps against Claude's browser, from the table: trusted input and accessibility-tree reading (Playwright and Claude both read structure, not just numbered DOM nodes); a wait for the page to settle; a first-visit permission per site; a high-risk site block; hiding passwords and card fields from the model; cookie import; a browser that can render a page for `read_url`.

### A3. Free GitHub options (all read 2026-12-09)

| Project | What it is | Licence | Stars, last push, release | Windows | How it would sit in Bunny | Needs | Risks and fit |
|---|---|---|---|---|---|---|---|
| **Playwright MCP** ([microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp)) | MCP server that drives a browser through the page's **accessibility tree** ("No vision models needed"); options for CDP endpoint, a browser extension for a running Chrome or Edge, an isolated profile, allowed and blocked origins ("does not serve as a security boundary"), a secrets file, an idle timeout | Apache-2.0 | 40.8k; 2026-12-07; v0.0.86 (2026-11-18) | Yes (Node 20+) | As a stdio MCP server Bunny can already run (`src/server/mcpLocal.js`); but it launches its **own Chrome window**, not Bunny's panel. To use the panel it needs a CDP endpoint, and Electron's remote debugging port exposes **every** window, Bunny's own UI included | Node 20+, an installed Chrome or Edge, or its own download | `npx @playwright/mcp@latest` downloads code at run time (supply chain); two browsers; the README itself says coding agents increasingly prefer its CLI. **Best reference design, not a dependency.** |
| **browser-use** ([browser-use/browser-use](https://github.com/browser-use/browser-use)) | "The open-source browser agent": the model **writes Python** in a REPL over CDP; hosted cloud paths exist (a paid service; "$1 cloud credit") | MIT | 123k; 2026-12-09; 1.0.12 (2026-12-08) | Python | Not embeddable; would be a Python child process | Python, a capable model | The model writing code is the opposite of the owner's "fewer guards, simpler"; cloud upsell. **No** |
| **Stagehand** ([browserbase/stagehand](https://github.com/browserbase/stagehand)) | TypeScript SDK (`act`, `observe`, `extract`) over a local Chrome or Browserbase cloud | MIT | 26.3k; 2026-12-08; 3.7.4 | Yes | A library in Bunny's Node side; but its model calls need its own model config (the README example uses an OpenAI key); duplicates Bunny's agent loop | Node, a model | Useful ideas (`observe` returns real selectors so credentials need not reach the model). **Borrow ideas, not code** |
| **Nanobrowser** ([nanobrowser/nanobrowser](https://github.com/nanobrowser/nanobrowser)) | Open-source **Chrome extension** that acts in the user's own browser from a side panel; asks before it submits, sends, deletes or uploads; per-site rules; Ask or Auto; local models through Ollama or any OpenAI-compatible server | Apache-2.0 | 14.5k; 2026-12-04; v0.3.0 (2026-10-15) | Chrome (Edge needs a setting) | **Cannot be embedded** in Electron (it needs Chrome's extension APIs); only a reference for the Ask/Auto and per-site rule shape | A Chrome install | "Not supported: Firefox, Safari, other Chromium browsers". Closest in spirit to Claude in Chrome |
| **BrowserOS** ([browseros-ai/BrowserOS](https://github.com/browseros-ai/BrowserOS)) | A **Chromium fork** ("The browser built for your agents"): Claude Code, Codex, Cursor connect over MCP; imports logins from Chrome; each agent gets its own tab group | AGPL-3.0 | 14.6k; 2026-12-08; browserclaw v0.52.0 (2026-10-31) | Windows installer | It is a browser **application**, not a library | Its own install | AGPL (copyleft; Bunny's own licence: UNKNOWN to me); a second browser the person must run. Plausibly the repo the owner saw. **No for embedding** |
| **agent-browser** ([vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser)) | Native **Rust CLI**: `snapshot` returns an accessibility-style text tree with refs like `@e1`; `click @e1`; installs Chrome for Testing on first use | Apache-2.0 | 55.9k; 2026-12-09; v0.45.0 (2026-11-25) | npm or Homebrew; Windows: UNKNOWN (not stated in the lines read) | Bunny's agent would call it with `run_command` per step | A Chrome for Testing download | A second Chrome; every step is a process start. Good snapshot design. **Maybe as an optional tool** |
| **chrome-devtools-mcp** ([ChromeDevTools/chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp)) | Google's MCP server (Puppeteer) to control and inspect a live Chrome; performance traces, network, console | Apache-2.0 | 62.6k; 2026-12-09 | Node | Debugging and performance for coding agents, not general browsing | Chrome | Wrong job for a web-reading browser |
| **Steel browser** ([steel-dev/steel-browser](https://github.com/steel-dev/steel-browser)) | A self-hosted browser **API server** for agents (CDP, sessions) | Apache-2.0 | 8.1k; 2026-12-09; v0.5.7-beta | Docker or Node | Needs a service next to Bunny | Docker or Node | Heavy; beta. No |
| **Lightpanda** ([lightpanda-io/browser](https://github.com/lightpanda-io/browser)) | A headless browser written in Zig, "16x lighter" | AGPL-3.0 | 43k; 2026-12-09 | **No native Windows binary** ("Install it inside WSL") | Not possible without WSL | WSL | AGPL; no JS-heavy page guarantee. No |
| **Crawl4AI** ([unclecode/crawl4ai](https://github.com/unclecode/crawl4ai)) | Python crawler that turns pages into clean Markdown; a hosted API with "1,000 free credits every month" needs a key | Apache-2.0 | 88.7k; 2026-11-30; v0.9.6 | Python or Docker | Would improve `read_url`, but needs Python | Python, Playwright | The free hosted tier fails R4. The page-to-Markdown idea can be done with Mozilla Readability instead (S) |
| **SearXNG** ([searxng/searxng](https://github.com/searxng/searxng)) | Self-hosted **metasearch** over many engines; JSON results through `format=json` | AGPL-3.0 | 40.4k; 2026-12-06 | Python | A local service Bunny would have to install and run; public instances usually switch JSON off ("Requesting an unset format will return a 403") | Python | Heavy for a desktop app, and a metasearch engine is still scraping other engines. No |

Also seen in a GitHub search and **not read** (UNKNOWN): `h4ckf0r0day/obscura` (Apache-2.0, 39k, "headless browser for AI agents"), `citrolabs/ego-lite` (MIT, 27k), `lexmount/moli` (Apache-2.0, 25k), `jo-inc/camofox-browser` (MIT, 12.7k, stealth headless), `BetterWright/betterwright` (MIT, a policy-guarded Playwright browser).

### A4. Free search options

| Option | Free? (R4) | Notes |
|---|---|---|
| **Claude's own backend** | n/a | Anthropic-run; "not configurable"; not available to Bunny |
| **Brave Search API** | **Card required**; $5 of credits a month (about 1,000 searches at list price: my arithmetic) | Terms: no storing or caching results beyond transient, no AI training use; see my 2026-11-20 note. Keep as an **optional** provider with the person's own key (already in `webSearch.js:70`) |
| **DuckDuckGo HTML page** | Key-less, but it is scraping a page not meant as an API; a check page after about ten searches in minutes (`webSearch.js:3`) | Fragile; keep as one rung |
| **Bing HTML page** | Same; scraping | Fragile; terms UNKNOWN |
| **Wikipedia search** | Free, official API | Facts only (`webSearch.js:140`) |
| **Marginalia Search** | Key `public` works for tests; shared rate limit; results licensed **CC-BY-NC-SA 4.0** ([API](https://about.marginalia-search.com/article/api/)) | A small-web index, not general; non-commercial licence: only if Bunny's use is non-commercial (UNKNOWN) |
| **Mojeek API** | **No**: pay-as-you-go from £2 per 1,000; the free test credit needs a bank card ([API](https://www.mojeek.com/services/api.html)) | Fails R4 |
| **SearXNG** | Self-host, AGPL | Python service; JSON must be enabled |
| **Crawl4AI cloud search** | 1,000 free credits a month with a key | Fails "no free tier we would outgrow" |
| **A browser doing the search** | Free | Open a results page in the panel and read it like a person; a real browser view with a real user agent is blocked far less than raw HTTP scraping. This is what Claude's built-in browser would do for a search it cannot make through its backend |

**Finding:** there is no free, key-less, unlimited search API. Every free route is scraping or has a card, a quota or a licence limit. The honest design is a ladder with the person's own Brave key as the one dependable rung.

### A5. Recommendation and size

| # | Step | Size | Why |
|---|---|---|---|
| 1 | **A CDP driver for the panel over `webContents.debugger`** (Electron's own API, no extra port): accessibility-tree snapshots with refs (Playwright MCP and agent-browser show the design), **trusted** mouse and key input through `Input.dispatchMouseEvent` and `Input.dispatchKeyEvent`, wait for load and network idle, and keep the numbered-element tool shape so the model's prompts do not change | **M** | Fixes the main weakness (synthetic events and no structure) with nothing new to download |
| 2 | **First-visit permission per site** and a short **high-risk site block**, like Claude's; hide password and card fields from what the model reads | **S** | Matches Claude's browser guards and is cheap with the `siteAllows` hook that exists |
| 3 | **`read_url` through a hidden view** when the plain fetch returns almost no text, then extract the main text (Mozilla Readability, Apache-2.0: verify the licence at adoption) | **S to M** | Single-page sites work; the 12,000-character cut can then be a real article |
| 4 | **Search fallback in the panel:** when every provider fails, open a results page and read it; keep the ladder | **S** | Removes "search failed" as a dead end |
| 5 | **Cookie import** (Claude does it from Firefox on Windows) and a "stay signed in" panel | **M** | Optional; a security surface to review |
| 6 | Not adopting: browser-use (model writes code, Python), Lightpanda and BrowserOS (AGPL, separate browsers), Steel (a service), Crawl4AI cloud | n/a | Cost or licence |

An optional extra: allow **Playwright MCP** as a connector for people who want it (it is already an MCP server), without bundling it.

## Part B. What the Claude app and Claude Code actually guard

Source for each line is the linked page, read 2026-12-09. "Claude Code" includes the Code tab of the desktop app.

### B1. Permission modes and what asks

- **Modes:** `default` (shown as Manual), `acceptEdits`, `plan`, `auto`, `dontAsk` (CLI only), `bypassPermissions`; the desktop shows Manual, Accept edits, Plan, Auto, Bypass; cloud sessions Accept edits, Plan, Auto. Auto is the built-in starting mode for terminal and VS Code sessions from v2.1.283 ([permission modes](https://code.claude.com/docs/en/permission-modes.md)).
- **What runs without asking in Manual:** file reads inside the working directories, a built-in set of read-only commands, starting a subagent, fetches to a built-in list of documentation domains ([permissions](https://code.claude.com/docs/en/permissions.md)).
- **What asks in Manual:** Bash commands, file edits, WebFetch, WebSearch; "Yes, and don't ask again" saves a rule per repository (Bash, WebFetch domain) or per session (edits) ([permissions](https://code.claude.com/docs/en/permissions.md)).
- **What no mode auto-approves**, bypass included: explicit ask rules; tools that need the person (`AskUserQuestion`, MCP tools marked `requiresUserInteraction`); recognised critical `rm` or `rmdir`; connector tools an organisation set to ask; reads or writes outside the working directories when those blocks are turned on ([permission modes](https://code.claude.com/docs/en/permission-modes.md)).
- **Protected paths** (`.git`, `.vscode`, `.idea`, `.husky`, `.claude`, shell profiles, `.npmrc`, `.mcp.json` and more): prompted in Manual and Accept edits, decided by the classifier in Auto, denied in `dontAsk`, allowed only in bypass; an allow rule does not unlock them ([permission modes](https://code.claude.com/docs/en/permission-modes.md)).

### B2. Rules, scopes and policy

- Allow, ask, deny rules per tool (`Bash(npm run *)`, `WebFetch(domain:example.com)`); "evaluated in order: deny, then ask, then allow"; a deny at any scope wins ([permissions](https://code.claude.com/docs/en/permissions.md)).
- Scopes: user, shared project, project local, managed policy above all; project allow rules apply only after the workspace trust dialog ([settings](https://code.claude.com/docs/en/settings.md)).
- Organisation controls: managed settings, allowed modes, auto mode off switch (`disableAutoMode`), plugin and connector controls (same pages).

### B3. Auto mode (classifier) and prompt-injection defences

- A separate classifier model reviews actions that rules and the "read-only and edits in the working directory" shortcut do not already settle; broad code-execution allow rules are dropped on entering Auto; it blocks by default `curl | bash`, sending sensitive data out, production deploys, mass deletion, IAM changes, force push, `git reset --hard` and similar, merging unapproved PRs, disabling CI; 3 blocks in a row or 20 in total pauses Auto ([permission modes](https://code.claude.com/docs/en/permission-modes.md)).
- The classifier sees the person's messages and the tool calls but **not tool results**, so hostile page content cannot steer it; a separate server-side probe scans incoming tool results ([same page](https://code.claude.com/docs/en/permission-modes.md)).
- Claude Code security page: permission-based architecture, "fail-closed matching" for unmatched commands, "command injection detection" for commands it cannot analyse, network commands (`curl`, `wget`) prompt, WebFetch summaries by a separate model call, trust dialog for new folders and `.mcp.json` servers approval, WebDAV warning on Windows ([security](https://code.claude.com/docs/en/security.md)).

### B4. Sandbox

- Bash, PowerShell and Monitor commands can run in an OS sandbox with filesystem and network isolation (macOS Seatbelt, Linux and WSL2 bubblewrap); **"On native Windows, Claude Code runs commands unsandboxed"**; off by default ([sandboxing](https://code.claude.com/docs/en/sandboxing.md)).
- A "working directory boundary": file tools ask before reading or writing outside the start folder in Manual mode ([security](https://code.claude.com/docs/en/security.md)).

### B5. Web fetch and search limits

- WebFetch: the page is read by a separate model call; localhost and dotless hosts refused; redirects to another host are returned not followed; a domain safety check; 15-minute cache; 100,000 characters; five-minute download limit; `WebFetch(domain:…)` allow, ask or deny; `CLAUDE_CODE_DISABLE_WEB_FETCH=1` turns it off ([tools reference](https://code.claude.com/docs/en/tools-reference.md)).
- WebSearch: Anthropic's backend, allow or deny as a whole (same page).

### B6. Computer use and browser use

- **Browser (built-in and Chrome):** first-use permission per site; high-risk sites blocked (adult and pirated content are named); "Claude asks for permission before accessing financial sites"; confirmations for downloading a file and entering sensitive information; Claude "is designed not to see" passwords, card numbers and one-time codes the person types; content classifiers scan untrusted content; action screening compares each action with the request; red-teaming; org allow and block lists ([Chrome safety](https://support.claude.com/en/articles/12902428.md), [built-in browser](https://support.claude.com/en/articles/16607400.md)).
- **Computer use:** off until enabled in Settings; **per-app permission, per session**; fixed tiers (browsers and trading or crypto apps view-only; terminals and editors click-only; most others full); a denied-apps list; action review for prompt injection; Claude "can stop at any point"; not on Linux ([computer use](https://support.claude.com/en/articles/14128542.md)).
- **Cowork:** deletion protection (asks before permanently deleting files in connected folders; not covering computer use); isolated cloud execution; action screening in Auto; connector tools set to "Always allow" are not screened ([Cowork safety](https://support.claude.com/en/articles/13364135.md)).

### B7. Connectors, MCP and hooks

- Connectors reviewed against listing criteria before the directory; org admin controls; MCP tools can require the person's interaction; project `.mcp.json` servers need approval ([security](https://code.claude.com/docs/en/security.md), [permission modes](https://code.claude.com/docs/en/permission-modes.md)).
- Hooks: a `PreToolUse` hook can deny, force a prompt or allow, but "does not bypass permission rules"; exit code 2 blocks; `ConfigChange` hooks audit settings changes ([permissions](https://code.claude.com/docs/en/permissions.md), [security](https://code.claude.com/docs/en/security.md)).

### B8. What Claude's apps do not do (useful for "simplify")

- No Bash sandbox on native Windows; no network-domain list for ordinary commands there.
- Reads inside the working directory never ask; a built-in set of read-only commands never asks; documentation domains never ask.
- Auto is the starting mode in the terminal; a prompt offers "don't ask again" (saved per repository).
- Computer-use and browser approvals are per site or per app per session, not per action.
- In Chrome and the built-in browser a financial site "asks"; it is not blocked.

### B9. Guards I saw in Bunny that Claude's documents do not describe (for Security's mapping; not a recommendation to remove)

From reading code, each with its place; whether each earns its cost is Security's call:
- A model-found connector reaches only a **public https address**, re-checked per call against DNS rebinding (`src/server/publicFetch.js:1-9`).
- `read_url` and downloads refuse private, loopback, link-local and Bunny's own address, re-checked on every redirect (`src/server/appTools.js` comments at `readUrl`, `src/server/download.js`).
- Browser views refuse Bunny's own port by address, redirect and window.open, in a separate cookie partition (`electron/browserViews.js:1-20`).
- Device sign-in with passcode, per-device levels and idle sign-out (`src/server/remoteAccess.js:2-12`).
- The Auto judge limited to the person's typed words (`src/server/autoJudge.js:2-6`).
- Plugin imports never run hooks or scripts; model-installed plugins arrive switched off (`src/server/pluginImport.js:1-9`).
- Bunny's own data folder and secrets protected from the agent's file tools (`src/server/workspace.js:233-257`).
- A token budget, repeat and stall cards (`src/server/chat.js:101-118`).

Claude has equivalents for some of these (a classifier, a folder boundary, hostile-content defences) and none documented for others (a private-address ban on fetch is not described on the pages I read; Claude's fetch is done on Anthropic's side in the cloud for the web, and by the user's PC in Claude Code, where it "refuses localhost"). The **desktop** nature of Bunny (a local server, a phone on the home network) creates risks that a hosted Claude app does not have; "only Claude's guards" would leave those uncovered. That mapping is for Security.

## Not verified (UNKNOWN)

Which GitHub repo the owner saw; Bunny's licence (matters for AGPL); whether `agent-browser` runs on native Windows (the lines read gave install commands only); what feeds Bunny's `siteAllows` hook; the exact text of Claude in Chrome's per-site permission prompt (the safety articles list the behaviour, not the dialog); Marginalia's and Brave's rules for Bunny's kind of use; whether Mozilla Readability's licence and current version suit bundling (verify when adopting); the unread repos listed under A3. Page text was downloaded or read through the GitHub API on 2026-12-09; nothing was run.
