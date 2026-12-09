# Security: every Bunny guard against the Claude app's (2026-12-09)

**The owner's request**, typed in the Chief of Staff's chat on 2026-12-09:

> "i am thinking that we may have added too many guards for the application, and this stops it from working properly, i am thinking we only add guards that are in claude app, no other guards, to simplify and make the application more powerful."

**What this is.** Research only, on `main` @ 228b1702. The code there is the same as bb229a0f; `git diff bb229a0f 228b1702 -- src electron` is empty.
- Nothing was changed or run.
- Removing or loosening any row below is a HIGH change (a security control): it needs the owner's go, row by row, then a build, a review and Security's sign-off.

**Where the Claude facts come from.**
- Researcher's note of 2026-11-20, `docs/research/2026-11-20-permissions-like-claude.md` (branch `claude/researcher-perm-like-claude`), read from the vendors' own pages.
- Re-checked against Researcher's 2026-12-09 note, `docs/reviews/2026-12-09-browser-search-and-claude-guards.md` §B1–B9 (main @ daf9766a). This supersedes 51061ba4.
  - Rows E4, F1 and F5 now name Claude's partial equivalents.
  - §5 adds the browser and command guards Claude has and Bunny lacks.
  - No keep, simplify or remove call changed.

**Where the friction evidence comes from.**
- QA's function test: 71 work, 0 broken (`docs/reviews/2026-11-28-qa-function-test.md`).
- Design's UX review (`docs/reviews/2026-11-28-design-ux.md`).
- Tech Lead's architecture review (`docs/reviews/2026-11-28-tech-lead-architecture.md`).
- The commit history.
- Bunny keeps no count of cards shown or calls refused, so "how often" is from reviews and bugs, not measured. Where nothing was found, the row says "none found".

---

## 1. The short answer

**Most of Bunny's guards are not what makes it feel blocked.** What QA and Design saw as friction comes from:
- **Words and number of choices:** four or five controls under the message box, two names for one mode, paragraph-long settings rows.
- **A few cards that Claude doesn't show:** the folder trust card, the confinement label card, the instructions-file trust card, and the "Keep going?" card.
- **One bug class:** window-only routes. 45 of 1,250 commits mention them, and SC-f broke the device Activity list.

**"Only Claude's guards" would remove protection that Claude doesn't need, because Bunny is built differently.** Four differences matter:
1. **Bunny runs a local web server.** Any web page open on the PC can send it requests. Claude's app has no such server.
2. **Bunny serves phones and other computers on the network.** Claude's Remote Control goes through Anthropic's account system.
3. **Bunny runs other providers' models,** and a local model can also be the judge. Claude's classifier is always a Claude model run by Anthropic.
4. **Bunny lets the model install connectors, tools and plugins from anywhere,** by the owner's earlier choice. In Claude, the person adds them.

**"Only Claude's guards" would also mean adding some that Bunny lacks.** Claude has:
- a protected list of config paths, such as `.vscode`, `.husky`, shell profiles and `.mcp.json`, which always ask;
- a classifier that by default blocks sending data out, force pushes and `git reset --hard`;
- website rules.

Bunny has the website rules (PG-1), but not the other two. Bunny's G2-1 gap (scripts edited and then run, with no check) is exactly what Claude's protected paths cover.

**Recommendation in one line:** remove 2 checks, simplify 8 (fewer cards or less code, same protection), and keep the rest. Together they save about 2 cards per new folder, plus the repeat cards, and end the window-only bug class. Each row that must stay stops a specific attack, named below.

## 2. How to read the table

**Claude column:**
- **Same:** Claude has the same control and it behaves the same way.
- **Equivalent:** Claude has a control with the same aim that works differently.
- **Bunny-only:** Claude has nothing like it.
- **Bunny-only, different situation:** needed because of one of the four differences in §1.

**Friction:** how often it blocks or confuses a normal person, from the evidence above.

**Size:** the lines of the main file. Most guards also have a few lines of wiring in `app.js`.

**Recommendation:** Remove, Simplify or Keep. A Simplify row says what keeps the protection.

## 3. Every guard

### A. Permission system (the core; Claude has all of it)

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| A1 | **Modes**: Manual (Ask), Accept edits, Plan, Auto, Smart | The model acting without the person's go | `app.js:2836-2860` (`planRefuses`, `needsOk`) | **High, from naming.** Two names for one mode (QA F2); "Smart" says nothing (Design #1). Four controls under the box (QA F1, Design #1) | in `app.js` | **Same** (Manual, Accept edits, Plan, Auto, plus Bypass) | **Keep the modes, fix the words.** Design's names ("Ask first / Smart / Do it all") and one control. No security change. |
| A2 | **Risk classes**: read, edit, run, build, send, own | Which actions ask in which mode | `workspace.js:129-134`, `appTools.js:19`, `agentTools.js:17-293`, `browserTools.js:14`, `github.js:78`, `google.js:16` | None found | about 60 lines of tables | **Equivalent** (Claude decides per tool: reads free, edits in Accept, the rest by prompt or classifier) | **Keep.** Fix the classification gaps from the autonomy review (`remember`, `schedule_task`, GitHub writes). Claude's classifier would catch those. |
| A3 | **Permission rules**: deny > ask > allow, global or per folder; commands, paths, websites (PG-1), tools (PG-2), helpers (PG-3) | The person's own boundaries | `permissionRules.js` (193), `pgRules.js` (248), `commandSplit.js` (285) | None found (QA T6 was a test body) | 726 | **Same** (same order and kinds; Claude also has `WebFetch(domain:)`, MCP tool names and `Agent` rules) | **Keep.** |
| A4 | **Read-only commands that never ask** (PG-5) | Nothing: it removes cards | `pgRules.js:161` | It lowers friction | small | **Same** (Claude's built-in read-only commands) | **Keep, and widen** to Claude's list. |
| A5 | **"Allow for this chat" kinds** (F9) | Repeated cards for one narrow action | `allowKinds.js` (210) | Medium. A narrow kind still asks for the next command that differs (QA: needed a fix for the browser kind) | 210 | **Equivalent** (Claude: "Yes, and don't ask again for `npm test *`", saved per repository; edits for the session) | **Simplify:** match Claude. Offer "Don't ask again for this in this folder", which saves an ordinary Allow rule the person can see in Settings. One mechanism instead of two, and saved past the chat. The F9 limits stay as limits on what the offered rule may cover. |
| A6 | **Broad allow rules ignored in Auto** (F11-6) | `node *`, `git*` and similar letting anything past the judge | `autoJudge.js:27-39`, `app.js:2846` | Low (Settings lists them) | 15 | **Same** (Claude drops `Bash(*)`, `python*` and similar on entering auto mode) | **Keep.** |
| A7 | **Plan mode refuses edits, commands, builds and sends** | Changes in a read-only mode | `app.js:2836` | None found | small | **Same** | **Keep.** |
| A8 | **A tool not offered in this reply never runs** | Made-up tool calls; text in a file naming a tool | `app.js:4130` | None found | small | **Same** in effect (Claude's tool search) | **Keep.** |
| A9 | **Send always asks** (mail, messages to chats) | Speaking for the person | `app.js:2856`, `4325`; `google.js:17` | Low, wanted | small | **Same** (actions no mode auto-approves; destructive MCP tools) | **Keep.** |
| A10 | **Cards too long to show are refused** | A card that hides what it allows | `app.js:3246` (`cardTooLong`) | Low | small | **Equivalent** (a prompt that can't show everything offers only a one-time yes) | **Keep.** |

### B. Auto, the judge, Smart and folder trust

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| B1 | **The Auto judge** (a second model checks run, build, browser and computer actions; sees only typed turns; fails closed; 3 blocks in a row or 20 in a reply mean cards) | Injected or mistaken commands in Auto | `autoJudge.js` (126), `app.js:2862-2920` | Unknown with a real model (QA could test only with fake replies). Each judged action adds one model call | 126 | **Same** (Claude's classifier: same inputs, same 3-in-a-row and 20 fall-back) | **Keep.** |
| B2 | **No local model as the judge without a chosen checking model** (LM-8) | A small local model waving through risky actions | `app.js:2898-2900` | Medium, only when chatting with Bunny local | 3 | **Bunny-only, different situation** (Claude's judge is always Claude) | **Keep.** It is a card, not a block, and choosing a checking model ends it. |
| B3 | **Smart** = Auto only with all of: a folder, a git folder, the folder trusted, the judge on and answering, and the window (not a device) | Auto running where edits can't be undone or nobody is watching | `folderTrust.js:83-91` | **High.** A folder without git, or before the trust card, silently becomes Ask, and the person doesn't know why (Design #1: the name says nothing) | 91 | **Equivalent** (Claude: Auto is a mode the person picks; project settings need the **workspace trust** dialog once; no git rule; checkpoints undo edits) | **Simplify:** (1) drop the git condition, because Bunny's checkpoints and Rewind undo edits in any folder, as Claude's do; (2) say in the chip why Smart is asking ("Asking: this folder isn't trusted yet"). Keep the trust, the judge and the device conditions. |
| B4 | **Folder trust card for Auto** (F12) | Auto in a folder the person never chose | `folderTrust.js`, `app.js` | Medium: one card per new folder | in B3 | **Equivalent** (Claude's workspace trust dialog, once per folder) | **Simplify, with B5:** one trust card per folder, covering both Auto and the folder's instructions files, as Claude's single dialog does. |
| B5 | **Instructions-file trust** (FOLDER-RULES: AGENTS.md, CLAUDE.md, .cursorrules read only after "Follow", frozen by content shas; a change asks again) | A cloned repository's AGENTS.md steering the model | `folderRules.js` (147), `app.js:2849` | Medium: a second card in a new folder, and again whenever the file changes | 147 | **Equivalent** (Claude reads CLAUDE.md after the one trust dialog and does not ask again when it changes) | **Simplify:** fold into B4's one card. Keep the freeze-by-content only for folders not under git; in a git folder the Changes tab shows the edit. Risk: low to medium. A changed file in a trusted folder steers the next chat without a new card, which is Claude's own behaviour. |

### C. Running commands

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| C1 | **Confine commands** (Low-integrity helper, folder label card; on in Auto by default) | A command in Auto writing outside the project (the Startup folder, other projects) | `confine.js` (197), `app.js:3271-3292` | **Medium to high:** a card with an icacls command on first use per folder, a 500-character settings row (Design #4), and "Couldn't confine" cards when the helper is rebuilt | 197 + helper | **Bunny-only.** Claude on native Windows has **no** sandbox; Codex has one | **Owner's choice; I lean towards keeping it but making it quieter.** Removing it brings Bunny to Claude's level on Windows: the judge alone decides. Quieter option: no card, label the folder when the person trusts it (B4's card says so in one line). Keep it on in Auto. |
| C2 | **PowerShell only, servers go to start_process** (shellFit) | Rules written for one shell being evaded in another | `shellFit.js` (66) | Low (hints when a POSIX command fails) | 66 | **Equivalent** (Claude flags PowerShell it can't check) | **Keep.** |
| C3 | **Programs stop when Bunny stops** (procGuard, at most 6 per chat) | Orphaned servers after a crash | `procGuard.js` (39), `processes.js:16` | None found | 39 | **Equivalent** | **Keep.** Not a block. |

### D. Files

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| D1 | **File tools stay inside the folder; Bunny's data and key folders refused** (`isProtected`, real paths) | Reading the person's keys and chats; writing outside | `workspace.js:240-261` | None found | in `workspace.js` | **Equivalent** (Claude asks for paths outside the working folders; protects its own `.claude`) | **Keep.** |
| D2 | **Links and junctions** (S-LINK-1: never write through an existing link; real path checked) | A cloned repository's `notes.md` pointing at the Startup folder | `workspace.js:264-280` | None found | about 20 | **Equivalent** (paths resolved) | **Keep.** It has never been reported as blocking anything. |
| D3 | **.git is refused** (`.git`, `GIT~1`, `.git::$DATA`) | A hook written into `.git` runs at the next commit | `workspace.js:295-315` | Low | 20 | **Equivalent:** Claude **asks** for `.git` and a wider list of protected paths | **Simplify to Claude's way, and widen:** a card instead of a refusal, and the same card for Claude's list (`.vscode`, `.husky`, `.github/workflows`, `package.json` scripts, shell profiles, `.mcp.json`). This also closes G2-1. Fewer refusals, more protection. |
| D4 | **Secret-looking results kept short and not replayed** (`secretLike`); **connector keys masked** (`redactKey`) | Keys copied into chats, memory or files | `secretLike.js` (32), `redactKey.js` (38), `app.js:2745` | None found | 70 | **Bunny-only** (nothing in Claude's pages) | **Keep:** invisible, and it protects the person's own keys. |

### E. The local server, devices and the window

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| E1 | **Request guard** (S-1: Host, Sec-Fetch-Site, Origin, a per-launch token) | **Any web page on this PC adding and running a program through Bunny.** This was S-1 (HIGH), fixed on the owner's go | `requestGuard.js` (85) | None for the person | 85 | **Bunny-only, different situation** (the local server) | **Keep. Must stay.** Without it, any site visited in any browser can drive Bunny. |
| E2 | **Window-only routes and settings** (permission answers, modes, rules, limits, installs, connectors, schedules, hooks, the computer and the terminal change only from Bunny's window, through the main process) | A device, or a page that got the token, raising its own permissions or answering its own cards | `windowOnly.js` (79), a copy in `src/ui/api.js:29`, `electron/main.js:309-315` | **High as a bug source:** 45 commits; SC-f broke the device Activity list; 74d40382 hid the model folders. Invisible to the person when it works | 79 + 79 copy | **Bunny-only, different situation** (devices and the local server) | **Simplify:** one shared list (Tech Lead #5), and a gate check that opens every page in the real window. Keep the rule. |
| E3 | **Device and phone limits** (passcode, Chats or Everything level, refused routes, refused tools, the device can't answer some cards, Smart is Ask on a device, a 2-hour idle sign-out) | Someone on the same Wi-Fi, or a lost phone, running commands or changing settings | `remoteAccess.js` (473; `deviceRefusal` :52, `remoteToolBlocked` :242) | Low (QA DV1 works). Off until turned on | 473 | **Bunny-only, different situation** (Claude's Remote Control signs in through Anthropic) | **Keep.** It's off by default, so it costs nothing to people who don't use it. |
| E4 | **Own address and reserved ports** (the model or a page can't fetch Bunny's own server or the local model's port) | A page reading the token or the chats through `read_url` | `ownAddress.js` (69), `download.js:115` | None | 69 | **Partly equivalent:** Claude Code's WebFetch refuses localhost and dotless hosts (B5). Bunny also covers every loopback spelling, the browser panel and the model's port, because its own server holds the token (B9) | **Keep.** |

### F. The web and injection

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| F1 | **Private-address and redirect checks for downloads and read_url** (fetchLimited) | The model reaching the router, other local servers, or cloud metadata | `download.js:47-131` | None found | 166 | **Partly equivalent:** in Claude Code, WebFetch runs on the person's PC, refuses localhost and dotless hosts, and returns a redirect to another host instead of following it (B5). Researcher found no private-address ban described (B9) | **Keep.** Bunny's check is wider than Claude's and costs nothing. |
| F2 | **WA-2: the quick bar opens only addresses typed or listed** | An answer in the bar sending an attached picture to an address a page chose | `app.js:4096-4098`, `4569` | Low (a test bug only: b03cd5a3) | small | **Bunny-only** (the quick bar is Bunny's) | **Keep.** It is also the model for the autonomy review's N1. |
| F3 | **PC-file taint** (once text from Search this PC is in a reply, everything that isn't a plain local read asks, even in Auto) | A file on the PC telling the model to send itself somewhere | `app.js:4134-4142` | Medium, but only after a PC search | 10 | **Bunny-only** | **Goes if Search this PC goes** (Tech Lead's engines and PC-search review). Otherwise keep. |
| F4 | **Model-added connectors are https and public only, checked at every call** (IA-0, publicFetch) | The model pointing a connector at a local service | `publicFetch.js` (93) | None (the person's own add in Settings may use a private address) | 93 | **Bunny-only, different situation** (the model adds connectors) | **Keep.** |
| F5 | **Fences** ("information, not instructions") around search results, PC files, connector descriptions and task notes | Injected instructions | `app.js:2826`, `3082`, `3155-3159`, `4584-4612`; `pcTools.js:20` | None | small | **Equivalent:** Claude hides tool results from its classifier, a server-side probe scans incoming tool results, and in the browser, content classifiers scan untrusted content (B3, B6) | **Keep.** |

### G. Installing things

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| G1 | **One install card** (whole tree shown, exact version and hash, nothing runs before the yes, npm with `--ignore-scripts`) | Code from the internet running before the person sees it, or being swapped | `toolInstall.js` (231), `installSource.js` (166), `installExec.js` (56) | Low: one card, wanted | 453 | **Bunny-only, different situation** (in Claude the person installs) | **Keep.** It is the price of "install from anywhere". |
| G2 | **Not-pinned connectors marked, with "Pin this version"** (IA-9) | `npx -y pkg` running whatever the registry serves today | `pinning.js` (35) | Low | 35 | **Bunny-only** | **Keep.** It's a label, not a block. |
| G3 | **Scope: a skill, connector or plugin limited to some folders** (W6-16) | — | `scope.js` (34) | none found | 34 | **Equivalent** (project scopes) | **Keep.** A feature, not a block. |

### H. Long runs

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| H1 | **Steps, minutes and tokens per reply** (500, 120 min, 5M; scheduled 100, 30 min, 2M) and **"Keep going?"** | A loop spending the person's money | `caps.js` (20), `chat.js:101-116`, `app.js:4662-4679` | Low to medium: the card at the limit | 20 | **Bunny-only, different situation** (the person pays per token with their own keys; Claude's limits are plan limits) | **Keep.** The defaults are already high. |
| H2 | **Repeat (the same call 3 times) and stall (25 rounds) stops** | A stuck model looping | `chat.js:104-117` | Low | small | **Equivalent** (OpenCode's `doom_loop`; Claude's classifier fall-back) | **Keep.** |
| H3 | **Helpers**: 12 per reply, 4 at once, depth 2, cannot ask, install or use the screen | Runaway fan-out; a helper doing what only the person should do | `app.js:3492-3540`, `3619-3624` | None found | small | **Equivalent** (Claude's subagents; the classifier checks their tasks) | **Keep.** |

### I. Local models (v0.1.16)

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| I1 | **Runtime pinned by hash, run at Low integrity in a job, fixed flags, per-request key** (LM, SP) | A swapped llama.cpp running as the person; another program using the model's port | `localRuntime*.js`, `localRunnerHelper.js` | None found | large | **Bunny-only, different situation** (Claude has no local models) | **Keep.** It runs a downloaded program. |
| I2 | **Folder rules for model files** (LF-13..26: no overlap with projects, Downloads or Desktop; the Bunny models folder locked and read back; removable drives refused for downloads; Move re-hashes) | Another account swapping a model file; Bunny deleting the person's files | `localFolderRules.js` (133), `localPlaces.js` (271), `localStore.js` | Low to medium (QA found the places hidden by a window-only bug, now fixed) | about 400 | **Bunny-only** | **Simplify, owner's choice:** a model file is data, not a program. The folder lock (M-1) and the removable-drive refusal guard against a local attacker, which is low risk on a one-person PC. Keep: the runtime's own lock, "delete only what Bunny recorded", no overlap with project folders. Risk: low. |

### J. Engines (Claude Code, Codex)

| # | Guard | What it stops | Where | Friction | Size | Claude | Recommendation |
|---|---|---|---|---|---|---|---|
| J1 | **Engine pins and canaries; Bunny's rules over the engine's; sign-in sandbox** | A changed CLI version behaving differently; an engine ignoring Bunny's rules | `src/server/engines/*` | Medium (sign-in fixes in v0.1.16) | large | **Bunny-only** | **Goes if the engines go** (Tech Lead's review). Otherwise keep. |

## 4. The rows, sorted for the owner

**Remove** (little real risk):

| Row | What goes | Risk if removed |
|---|---|---|
| B3, the git condition only | Smart no longer needs a git folder | Low. Checkpoints and Rewind undo edits anywhere. Commands are not undone, but they aren't in git either. |
| I2, the M-1 folder lock and the removable-drive refusal | Two checks on model-file folders | Low. A local attacker on a one-person PC could swap a model file. The runtime stays pinned and locked. |

**Simplify** (fewer cards or less code, same protection):

| Row | Change | Cards saved |
|---|---|---|
| A1 | Mode names and one control | the confusion |
| A5 | "Don't ask again here" saves a visible rule, as Claude does | repeat cards across chats |
| B3 | Say why Smart is asking | the confusion |
| B4 + B5 | One trust card per folder | 1 card per new folder, plus one per instructions-file change |
| C1 | Label on trust, no separate label card | 1 card per new folder |
| D3 | `.git` and Claude's protected paths ask instead of refusing; this also closes G2-1 | refusals become asks |
| E2 | One window-only list and a real-window gate check | ends a bug class |
| F3 / J1 | Go with Search this PC or the engines, if those go | — |

**Keep, with the concrete attack each stops:**

| Row | Attack it stops |
|---|---|
| E1 | Any web page on the PC driving Bunny's API to add and run a program (S-1). |
| E2 rule, E3 | Someone on the Wi-Fi, or a lost phone, running commands or answering its own cards. |
| E4, F1 | A page or the model reading Bunny's own pages (the token, the chats), the router or other local services. |
| F4 | A model-added connector aimed at a local service, or re-pointed by DNS after it was added. |
| G1, G2 | Code from the internet running before the person's yes, or a different version than shown. |
| D1, D2, D4 | Reading the person's keys and chats; a cloned link writing into the Startup folder; keys copied into chats. |
| B1, B2, A6 | Auto doing what an injected page asked; a small local model approving it; broad allow rules bypassing the check. |
| A2, A3, A7, A8, A9, A10 | The permission model itself (Claude's own). |
| F2, F5 | A quick answer sending an attached picture to a page's address; injected text read as orders. |
| H1, H2, H3 | A loop spending the person's money; runaway helpers. |
| I1 | A swapped model runtime running as the person. |

## 5. What "only Claude's guards" would add

Claude has these and Bunny doesn't. They make Bunny safer **and** need fewer cards in Auto, because the judge decides:
- **Protected config paths ask** (D3 above). This is G2-1's fix in Claude's form.
- **The classifier blocks by default:** sending data out, force pushes, `git reset --hard`, deleting files that existed before, and `curl | bash`. Bunny's judge prompt can carry the same list.
- **Website rules on fetching:** Bunny has them (PG-1). N1 from the autonomy review goes further, because Bunny runs other models.
- **Browser guards** (Researcher B6; Bunny's panel has none of these today):
  - permission the first time Claude acts on a site;
  - high-risk sites blocked;
  - financial sites ask;
  - downloading a file and entering sensitive information ask;
  - passwords, card numbers and one-time codes are kept from the model;
  - each action is compared with what the person asked.

  Researcher's A5 step 2 (per-site first use, hiding password fields) is the Claude-shaped fix. It adds one card per new site, not one per action.
- **Commands:** network commands (`curl`, `wget`) prompt, and commands Claude can't analyse are treated as possible injection (B3). Bunny's split readings (`commandSplit.js`) give it the second already. The first would be a judge or ask rule, not a new mechanism.
- **Deleting files** (Cowork): asks before permanently deleting files in connected folders (B6). This matches K4 in the autonomy review.

None of these changes the keep, simplify or remove calls above. They are what "the guards Claude has" would add.

The autonomy review's HIGH items (N1, P2, P3, S-H1, S1) are not extra guards against Claude's. Each one is a place where Claude's classifier or Claude's protected paths would act and Bunny's don't.

## 6. Not covered

- I don't have counts of cards shown or calls refused. Bunny doesn't record them.
- The Claude column rests on Researcher's 2026-11-20 note and the 2026-12-09 note (§B1–B9). Neither of us checked Claude's behaviour by running it; it comes from Anthropic's pages.
- Computer use and the Electron preload weren't looked at row by row.
