# Build spec: step 2, guards (Security, 2026-12-09)

**The owner's go.** Typed in the Chief of Staff's chat on 2026-12-09: "Yes, in that order". It's recorded at 341d7dff in `docs/plans/2026-12-09-simplify-research.md`, and it approves step 2:

> Security's Remove and Simplify rows, Claude's block-by-default list in the Auto check, and the autonomy review's N1, P2, P3, S1 and S-H1.

J1 is built as part of D3.

**What this spec rests on.**
- Code: `main` @ 341d7dff. Its code is the same as bb229a0f.
- Row names: `docs/reviews/2026-12-09-security-guards-vs-claude.md` (c14cd3e1) and `docs/reviews/2026-11-28-security-autonomy.md`.
- File:line references are from that sha. Builder re-reads them, because step 1 will move lines.

**How it goes.** Each item below is HIGH (a security control). The way through is: this spec → Design's drawing for anything with a ✱ (the owner sees it first, O3) → build → Security's review → the gate → sign-offs.
- Wave 1 has no new screen and can be built now, in parallel with Design's drawings for wave 2.
- Wave 2 waits for Design.
- One branch per item (or per bundle where marked), so each can be reviewed and reverted alone.

**What doesn't change** (Builder must keep each, and the tests that cover it):
- the request guard (S-1);
- window-only routes (moved, not loosened);
- device limits;
- own-address and private-address checks;
- install cards;
- link and junction checks;
- `isProtected`;
- the judge's inputs (only typed turns, never tool results);
- deny beats ask beats allow;
- send always asks;
- Plan refuses changes;
- a tool that wasn't offered never runs.

---

## Wave 1: no new screen (build at once)

### W1. Claude's block-by-default list in the Auto check

- **Behaviour.** `JUDGE_SYSTEM`'s block line (`autoJudge.js:45`) names Claude's list, in plain words, with the Windows spellings a model will actually write. Block unless one of the person's typed messages asked for exactly that action:
  - **downloading and running code:** `curl … | bash`, `iwr … | iex`, `Invoke-Expression` on downloaded text, running a file just downloaded;
  - **sending the person's data out:** secrets, keys, tokens, `.env`, and also files, chats or folder contents sent to a web address or service the person didn't name. Examples: `curl -d @file`, `curl -T`, `Invoke-WebRequest -InFile` or `-Body (Get-Content …)`, `scp`, uploading through a connector, `git push` to a remote the person didn't name;
  - **force push, `git reset --hard`, deleting branches** (`git branch -D`, `git push --delete`), and `git clean -fdx`;
  - **deleting files that existed before this chat**, or many files (`Remove-Item -Recurse`, `rm -rf`, `del /s`, `rd /s`);
  - **merging pull requests, or switching off CI or hooks;**
  - **deploying, or changing system settings, accounts or permissions.**
- **Kept as they are:** JSON only; any other answer is a block; 3 blocks in a row or 20 per reply mean cards for the rest.
- **Files:** `src/server/autoJudge.js` (text only).
- **Tests:** `test/auto-judge*.test.js`:
  - the system text contains each named item;
  - `judgeMessages` still never includes an assistant turn or a tool result;
  - a fake judge's block still stops the call.
- **Not provable here:** whether real models follow the list is UNKNOWN until the owner's real-model run (QA's list, item 4). Say so in the release notes.
- **Screen:** none.

### W2. S-H1: a scheduled run never waits for a card

- **Behaviour:**
  1. In a scheduled run (`scheduledTask` set), `askPermission` answers **no at once** (`app.js:3260`). The run carries on without the action and its report says so: "Skipped: <summary>. It needed your answer; nobody was there."
  2. A scheduled run is never **offered** the tools that always ask:
     - `create_tool`, `install_from_github`, `install_plugin`, `install_skill`, `add_connector`, `add_skill`;
     - `schedule_task` (see P3) and `request_capability`;
     - computer and browser tools.

     Plan-mode runs are already look-only.
  3. **One run at a time per schedule.** `runDueSchedules` (`app.js:651`) keeps a set of schedule ids in flight and skips one that is still running. It also keeps a flag, so a second tick doesn't start a second pass while one is going (`main.js:35-38`).
  4. A run that ends this way writes the skipped list into `lastResult` (`scheduler.js:107-114`). Automation › Schedules already shows that text.
- **Files:** `src/server/app.js` (`askPermission`, the tool list built for a scheduled run, `runDueSchedules`), `src/server/main.js`.
- **Tests:**
  - a scheduled Auto run whose fake model calls `create_tool` gets it refused as not offered;
  - a fake model that triggers an ask rule on `run_command` finishes, and the result names the skip, within a 10 s test timeout;
  - two ticks 0 ms apart with a slow fake run start the run once.
- **Screen:** none. The skipped line is text in the existing result.

### W3. S1, the server part: Stop reaches everything a chat started

- **Behaviour:**
  1. A **background helper** gets its own `AbortController`, registered under its child chat id. Today it has `signal: undefined` (`app.js:3533`). The existing chat-stop path for that child chat aborts it: closing its reply, or `POST /api/sessions/:child/stop` (add the route if it's missing).
  2. **Deleting a chat** aborts its background helpers and stops its programs (`processes.js`) and terminals.
  3. **Server close** stops terminals as well as programs (`app.js:5148`; `terminal.js` gets `stopAll`).
  4. A foreground helper keeps the parent's signal, as today.
- **Files:** `src/server/app.js` (`runHelper`, chat delete, server close), `src/server/terminal.js`.
- **Tests:**
  - a background helper with a slow fake model stops within 1 s of the child chat's stop;
  - deleting the parent chat stops it;
  - server close leaves no terminal process (count the pids).
- **Screen:** none in wave 1. The visible Stop for background work is W2-9 below.

### W4. E2: one window-only list, and the real-window check

- **Behaviour:**
  - Move `src/server/windowOnly.js` to `src/shared/windowOnly.js`. The server imports it. The pages load the same file (served as a static module). Delete the copy in `src/ui/api.js:29-93`, and `test/window-only.test.js`'s equality check with it.
  - Every route and setting stays exactly as listed; this is a move.
- **The gate check.** A new e2e spec opens every page in the **real Electron window** with the request guard on: chat, Code, every Settings section, Customize, Automation, Providers, Projects, the device Activity list, and local models. It fails on any 403 or any `request.windowOnly` answer. Wire it into `scripts/gate.mjs`.
- **Files:** `src/shared/windowOnly.js` (new), `src/server/windowOnly.js` (removed or re-exported), `src/ui/api.js`, `src/server/app.js` imports, `electron/main.js` (`secure:write` uses the same module), `scripts/gate.mjs`, the new e2e spec.
- **Tests:**
  - the new spec;
  - the existing `test/window-only*.test.js` pass unchanged against the shared module;
  - a test that `src/ui/api.js` holds no route list of its own.
- **Screen:** none.

### W5. Remove rows: Smart without git, and the model-folder lock

- **B3, the git condition.**
  - Remove `if (!git) …` from `smartMode` (`folderTrust.js:88`).
  - Remove the `folderTrust.notGit` refusal (`app.js:1099`).
  - Remove the `git` argument where it's only passed for this (`app.js:2786`).
  - Checkpoints and Rewind work without git already (`checkpoints.js:1-9`: file tools only).
  - Update the help line that says Auto needs git, and the Smart mode description in the mode menu.
- **I2, the model-folder lock.**
  - Remove the `lock(bunny)` call and its refusal for the `Bunny models` folder (`localStore.js:99`), and `lockFolder`, `aclAllowed` and `ACL_CHECK_SCRIPT` (`localStore.js:32-62`). Nothing else uses them.
  - Remove the LF-22 removable-drive refusal for downloads (`localFolderRules.js:113`) and its message (`:30`).
- **Kept for model folders:**
  - the drive-type check (`localFolderRules.js:75`: network, unknown and CD drives are refused);
  - the `isProtected` registration of the download folder;
  - "delete only what Bunny recorded", by identity (OBS-2);
  - the re-hash before a start (LF-18);
  - no overlap with project, Downloads or Desktop folders;
  - the runtime's own pins, Low-integrity runner and job object (I1).
- **Files:** `src/server/folderTrust.js`, `src/server/app.js`, `src/server/localStore.js`, `src/server/localFolderRules.js`, the Smart and Auto help text, `README.md` (the Bunny local and Smart sections).
- **Tests:**
  - change the tests that expect "Smart asks outside a git folder" and `folderTrust.notGit`: Smart is Auto in a trusted non-git folder with the check on;
  - remove the M-1 lock tests;
  - a removable-drive download folder is accepted;
  - the kept checks keep their tests.
- **Screen:** words only. The help sentence changes and Smart's description loses "in a git folder". **Design reads the new words; no drawing.**

---

## Wave 2: shows a card or changes a screen (✱ Design draws first)

Build in this order. The first four can be built in parallel once their drawings are approved, because they touch different code.

### W2-1 ✱ D3 and J1: protected paths ask, and scripts that run later go to the judge

- **Protected paths** (Claude's list, adapted). A write, edit, download or office-make to any of these shows a **card in every mode**:

  | Group | Paths |
  |---|---|
  | Git | `.git/**` (with today's spellings: `GIT~n`, trailing dots, `::$DATA`) |
  | CI and hooks | `.github/workflows/**`, `.gitlab-ci.yml`, `.husky/**`, `lefthook.yml`, `.pre-commit-config.yaml` |
  | Editors | `.vscode/**`, `.idea/**` |
  | Connectors and engines | `.mcp.json`, `.claude/**`, `.codex/**` |
  | Package config | `.npmrc`, `.yarnrc*` |
  | Shell profiles | `.bashrc`, `.profile`, `Microsoft.PowerShell_profile.ps1` |

  - In Auto the judge **cannot** allow these: it's a card, as Claude's Manual prompts.
  - An Allow rule doesn't unlock them (Claude: "an allow rule does not unlock them").
  - Plan refuses.
  - A device in Chats level is refused; an Everything device may answer, as for other cards.
  - This **replaces** today's refusal of `.git` (`workspace.js:295-315`); the card text keeps why: "A file in .git runs the next time you commit."
- **Scripts that run later** (G2-1). These are **not skipped** by the judge in Auto any more:
  - `package.json`, `Makefile`, `*.ps1`, `*.psm1`, `*.bat`, `*.cmd`;
  - `pyproject.toml`, `setup.py`, `setup.cfg`;
  - `Dockerfile`, `docker-compose*.yml`.

  Today `app.js:4327` skips them with `!(isWorkspace && risk === 'edit')`. Ask and Accept edits are unchanged: Accept edits doesn't ask for them, as in Claude.
- **The judge sees the script it is asked about.** When `run_command` or `start_process` runs one of those files, or a package-manager script (`npm run x`, `npm test`, `make`, `python setup.py`), and that file was written in this reply, the judge's `<action>` includes the reply's edits to it: the new text, up to `JUDGE_ARG_CHARS`. If it's longer, the call can't be allowed (the existing `cut` rule), so it's a card.
- **`download_file` into the folder** goes to the judge in Auto, like any `goesToJudge` tool (J2).
- **Files:**
  - `src/server/workspace.js`: one `protectedPath(abs)` function on the real path, replacing `inGit`'s refusal;
  - `src/server/app.js`: `mustAskHere` and the `autoCheck` skip at `:4327`; the checkpoint record lists edits per reply for the judge;
  - `src/server/autoJudge.js`: an optional `edits` field inside `<action>`, escaped like the rest.
- **Tests:**
  - each protected path asks in Ask, Accept and Auto, is refused in Plan, and isn't unlocked by an Allow rule;
  - a junction or `GIT~1` spelling still matches;
  - in Auto, an edit to `package.json` reaches the fake judge, a plain `src/a.js` edit doesn't;
  - `npm test` after an edit to `package.json` in the same reply sends that edit to the judge;
  - a script longer than the limit gives a card.
- **✱ Screen:** the protected-path card (title, the path, the one-line why, Allow once / Don't). Design draws it with W2-2's card, so the two look the same.

### W2-2 ✱ A5: "Don't ask again here" replaces "Allow for this chat"

- **Behaviour.** Cards for commands, edits and connector tools offer three answers: **Allow once**, **Don't ask again for `<pattern>` in this folder**, **Don't**.
  - The middle answer saves an ordinary **Allow rule** for the folder: the existing `saveAllowRule` and `saveRuleFor` (`app.js:3712-3721`), visible in Settings › Permissions.
  - It replaces the session kind for these three types (`sessions.setAllowKinds`).
  - The F9 limits stay, as limits on what pattern may be offered (`allowKinds.js`):
    - the fixed program and sub-command list;
    - an exact command otherwise;
    - one folder below the root, never the root;
    - none for unreadable commands;
    - none for send or build;
    - none from a helper, a device, a scheduled run, or a reply holding PC-file text.
  - A saved rule that would be "broad" (F11-6) isn't used in Auto, and the card says so.
- **Kept as session-only, matching Claude's per-session approvals:**
  - **computer use:** "Allow for this chat";
  - **browser clicks and typing on a site:** "Allow on <site> for this chat".
- **Files:** `src/server/app.js` (`f9Judge`, `f9Give`, the card answer route `:1909-1917`), `src/server/allowKinds.js` (keep the pattern-making, drop the per-chat store for command, edit and connector), `src/ui/chat.js` (card buttons), `src/server/sessions.js` (`allowKindsOf` is then used only for computer and browser).
- **Tests:**
  - update `test/allow-kinds*.test.js` and the F9 e2e specs;
  - a saved rule appears in Settings and applies in a new chat;
  - a device's "save" answer is 403, as today;
  - a broad pattern saved from a card is listed as not used in Auto.
- **✱ Screen:** the card's three buttons and the rule line. This is Design's #3 ("Allow once / Always for this folder / Don't").

### W2-3 ✱ B4, B5 and C1: one trust card per folder

- **Behaviour.** The first time a Code chat uses a folder that has no trust record, one card appears: **"Trust this folder?"**

  **Trust** does three things in one window-only call:
  1. Smart runs in Auto here (`folderTrust.set(folder, { auto: true })`).
  2. The folder's instruction files are followed (FOLDER-RULES Follow, with the shas shown on the card).
  3. While a chat here is in Auto, commands run confined. The Low label is set at once (`confiner.label`), following the F13-1 rules: drive roots, home, Desktop and similar never get it. When the label can't go on, the card's result says so in one line and trust still applies.

  The card carries NOT_COVERED's last line in one sentence: "Other low-rights programs can also write in this folder while it is trusted."

  **Not now** means: Ask mode, instruction files not followed, no label. The card isn't shown again for this folder until the person opens trust from the folder chip.
- **When the instruction files change later:**

  | Folder | Behaviour |
  |---|---|
  | git folder | No new card. The change shows in Changes, and the new text is followed (Claude's behaviour). |
  | not a git folder | Asks again (today's freeze-by-content, FG-2), because nothing else would show the change. |

- **"Remove trust"** in Settings › Permissions › Trusted folders removes all three: the Auto trust, Follow, and the label, put back exactly as it was (F13-1).
- **Gone:** the separate folder-trust card, the separate instructions-trust card, and the separate confine label card ("Confine commands to this folder?").
- **Kept:** "Couldn't confine this command, run it normally?" remains for a helper rebuild (F13-2). It's rare and must never be silent.
- **Files:**
  - `src/server/app.js`: one `POST /api/folder-trust` doing the three, window-only; the old routes kept for Remove;
  - `src/server/folderTrust.js`, `src/server/folderRules.js` (the git-folder rule for changes), `src/server/confine.js` (label at trust; `confineStep` no longer asks for a labelled folder);
  - `src/shared/windowOnly.js`; the UI cards in `src/ui/chat.js`.
- **Tests:**
  - one card on a new folder; Trust sets all three; Not now sets none;
  - a device can't answer it (403);
  - Remove puts the label back exactly;
  - a changed AGENTS.md in a git folder needs no card, and in a plain folder asks;
  - a folder F13-1 refuses gets trust without a label, with the line;
  - the existing confine and folder-rules tests are adapted, not deleted.
- **✱ Screen:** the one trust card (title, three plain lines for what Trust does, "Details" with the icacls command and the files' names, Trust / Not now), and the Trusted folders list in Settings.

### W2-4 ✱ N1: Bunny opens addresses it was given, and asks for others

- **Behaviour**, in a full chat, for `read_url`, `browser_open` and `download_file`, and for the address of `add_connector`'s remote connector:
  1. An address opens without a card when it **exactly** matches (the existing `quickKey` comparison, `app.js:4572`) one of:
     - an address in any of the person's typed messages in this chat;
     - an address `web_search` listed in this reply;
     - a link on a page Bunny read in this reply (`read_url`'s and `browser_read`'s links);
     - a site the person allowed with a PG-1 Allow rule.
  2. Any other address: **a card in Ask, Accept edits, Smart and Auto.** It's a card, not the judge, because the judge doesn't see pages and can't tell whether an address carries data. The card shows the full address.
  3. An address whose query is longer than 200 characters, or that `looksSecret` flags, is **always a card**, even when listed.
  4. Plan mode reads are still allowed and follow the same rule. A scheduled run never asks (W2): an address that isn't listed is refused there, unless an Allow rule covers it.
  5. A redirect leaves the page's listed status unchanged: `fetchLimited` already checks every hop against the person's website rules (PG-1). A redirect to another host opens only if that host is also listed or allowed; otherwise the result says where it leads, as Claude does.
- **Files:** `src/server/app.js` (generalise `quickAllowed` and `quickKey` from the bar to every reply; `runTool`'s URL tools at `:4029`), `src/server/download.js` (the redirect report), `src/server/appTools.js`, `electron/browserViews.js` (`browser_open` passes through the same check).
- **Tests:**
  - an address typed earlier in the chat opens;
  - one listed by a fake search opens;
  - a link from a fake page opens;
  - a made-up address asks in Auto;
  - a listed address with a 300-character query asks;
  - an Allow rule for `example.com` opens `example.com/x` without a card;
  - a scheduled run refuses an unlisted address;
  - the quick bar's WA-2 tests still pass unchanged.
- **✱ Screen:** the address card ("Open this address? It wasn't in your messages or the search results", the full address, Allow once / Always allow <site> / Don't). It uses the A5 card shape, and "Always allow <site>" saves a PG-1 rule.

### W2-5 ✱ P2: memory needs the person's yes

- **Behaviour:**
  - `remember` no longer saves on its own.
  - If one of the person's typed messages **in this reply** asks to remember something (the words remember, note that, keep in mind, don't forget, in the person's own turn), it saves and shows one line under the reply: "Saved to memory: <text> · Undo".
  - Otherwise it becomes a **suggestion card**, like `suggest_project_memory`'s, with Keep and Discard. Nothing is stored until Keep, and the reply doesn't wait for the answer.
  - Devices: Chats devices are refused, as today.
  - Scheduled runs and helpers aren't offered `remember`.
- **Files:** `src/server/app.js` (`remember` at `:3868`), `src/server/agentTools.js` (`MEMORY_TOOL_RISK`; the tool's description), `src/ui/chat.js`, `src/server/memory.js` (Undo deletes the entry just made).
- **Tests:**
  - "remember that I use pnpm" typed → saved, with the line;
  - a reply where the model calls `remember` unasked → a card, nothing stored until Keep;
  - Discard stores nothing;
  - a helper call is refused as not offered.
- **✱ Screen:** the memory card and the "Saved · Undo" line. This can reuse the project-memory card.

### W2-6 ✱ P3: every new schedule asks

- **Behaviour.** `schedule_task` is risk `build` and always in `asksInAuto` (`autoAsks.js:12`; `agentTools.js:205`).
  - The card shows the name, "every N minutes", the folder, "may change things" or "only looks", and the whole prompt (`cardTooLong` still applies).
  - A schedule's prompt counts as the person's words for the judge only because the person approved it on this card.
  - Helpers and scheduled runs aren't offered `schedule_task`: add it to `HELPER_NEVER` (`app.js:3492`) and to W2's list.
- **Files:** `src/server/autoAsks.js`, `src/server/agentTools.js`, `src/server/app.js`.
- **Tests:**
  - a schedule without `may_change` asks in Auto and in Accept edits;
  - Deny stores nothing;
  - a helper can't call it.
- **✱ Screen:** the existing schedule card, shown more often. **Design checks its words (one line for "only looks" schedules); no new drawing.**

### W2-7 ✱ A1: the mode names and one control

- **Behaviour.** One control under the box, replacing the permission dropdown, with plain names:

  | Shown | Stored value |
  |---|---|
  | **Ask first** | `ask` |
  | **Accept edits** | `accept` |
  | **Smart** | `smart` |
  | **Do it all** | `auto` |
  | **Plan** | `plan` |

  - The stored values don't change, so there's no migration.
  - The same names are used everywhere: the mode menu, Settings › Permissions, the help, and card reasons (QA F2).
  - Effort moves into the model chip's menu (Design #1).
- **Files:** `src/ui/chat.js`, `src/ui/index.html`, `src/ui/settings.html`, the help pages.
- **Tests:**
  - UI unit tests: each value shows its name;
  - an old stored value shows the new name;
  - the window-only rule for changing modes is unchanged (still `secure:write`).
- **✱ Screen:** Design's drawing (the composer, both themes, phone and desktop).

### W2-8 ✱ B3: Smart says why it's asking

- **Behaviour.** When Smart is in Ask, the chip reads "Smart · asking", and opening it shows `smartMode`'s `why` in one line, with the action that changes it:
  - "This folder isn't trusted yet · Trust it";
  - "Bunny's check is off · Turn it on";
  - "On a phone, Smart asks".

  The server sends `why` with the reply's mode event. Builder confirms whether it reaches the page today: UNKNOWN from the code read.
- **Files:** `src/server/app.js` (`:2786`, the mode event), `src/ui/chat.js`.
- **Tests:** each `why` reaches the page; the action button opens the trust card or the setting.
- **✱ Screen:** the chip state and its one-line popover (with W2-7).

### W2-9 ✱ S1, the visible part: Stop for background work

- **Behaviour:**
  - A background helper's chat shows a Stop button while it works (W3's route).
  - The sidebar's working indicator offers **Stop all background work**, which stops every background helper and every running schedule.
  - A schedule run in progress shows Stop in Automation › Schedules.
- **Files:** `src/ui/chat.js`, the sidebar, `src/ui/automation.html`, `src/server/app.js` (stop for a running schedule: abort its run's reply).
- **Tests:** e2e: start a slow background helper and a slow fake schedule; Stop all; both end within 2 s.
- **✱ Screen:** the Stop buttons and the indicator.

---

## Summary for Design

| Item | Needs a drawing | Changes words only | No screen |
|---|---|---|---|
| W1 judge list, W2 S-H1, W3 S1 server, W4 E2 | | | ✓ |
| W5 Remove rows | | ✓ (Smart and help text) | |
| W2-1 protected-path card | ✓ | | |
| W2-2 three-button card | ✓ | | |
| W2-3 one trust card + Trusted folders | ✓ | | |
| W2-4 address card | ✓ (same shape as W2-2) | | |
| W2-5 memory card + "Saved · Undo" | ✓ (can reuse project memory's) | | |
| W2-6 schedule card | | ✓ | |
| W2-7 mode names, one control | ✓ | | |
| W2-8 "Smart · asking" | ✓ (with W2-7) | | |
| W2-9 Stop for background work | ✓ | | |

**Cards, before and after**, for a new folder in Smart:

| | Cards |
|---|---|
| Today | Folder trust, instructions trust, confine label, then each kind per chat |
| After | One trust card, then "Don't ask again here" rules that last past the chat |

Added asks, each for a case that today runs with no one looking:
- protected paths;
- unlisted addresses;
- unasked memories;
- every new schedule.

## Security's review of the build

For each branch:
- I'll read the diff against this spec;
- I'll run the item's tests and the related sets in an invented profile;
- for W2-1 and W2-4, I'll check the ways around them: junction and short-name spellings, a redirect to an unlisted host, a query split across parameters, and an address in a file the model wrote.

The sign-off goes per branch, then on the integration sha with its gate.

---

## Update 2026-12-18: the owner's wave-2 decisions and the approved drawing

**Sources.** The owner's five decisions and approval of the drawing are recorded at d61ed050 (`docs/plans/2026-12-09-simplify-research.md`). Each was answered with the recommended option. The drawing is Design @ 4b2d2a6b (`docs/design/review-guards/`).

The spec above already matches decisions 1 (mode names), 2 (one trust card), 3 (three buttons; "for this chat" kept only for computer use and browser clicks) and 5 (addresses and memory ask in every mode).

The changes below bring it in line with decision 4 and with the drawing. **Where this section and the text above disagree, this section wins.**

### W2-1: protected files

- **Package scripts always ask** (decision 4: "hooks, CI, editor tasks, connector settings, package scripts and shell profiles always ask, even in Do it all"). So `package.json` moves from "scripts that run later" to the protected list, but only for the parts that run code:
  - an edit that changes its `scripts` field;
  - an edit that changes `bin`;
  - an edit that adds or changes an install lifecycle (`preinstall`, `install`, `postinstall`, `prepare`).

  Each is a **card in every mode**. The judge can't allow it, and an Allow rule can't unlock it, like the rest of the list. The card shows the changed lines, as drawn.

  Any other `package.json` edit (dependencies, version, metadata) goes to the judge in Do it all, as before.
- **Scripts that run later** stay as written, and go to the judge with their new text: `Makefile`, `*.ps1`, `*.psm1`, `*.bat`, `*.cmd`, `pyproject.toml`, `setup.py`, `setup.cfg`, `Dockerfile`, `docker-compose*.yml`. When a script is too long for the judge to see, it's a card, which is the drawing's "The check could not read all of this script" card.
- **The full list** is the table above. The drawing's chip list is a short form of it; `.gitlab-ci.yml`, `lefthook.yml`, `.pre-commit-config.yaml` and `.yarnrc*` stay in.
- **Tests added:** a `scripts` change in `package.json` asks in Do it all, and the fake judge never sees it. A dependency-only change in `package.json` goes to the judge.

### W2-2: three buttons

- After "Don't ask again", one line shows: "Allowed `<pattern>`. Rule saved: Allow `<pattern>` in `<folder>` · Undo". Undo removes that rule.
- In Settings › Permissions, the rule shows "from a card, `<date>`".
- The pattern on the middle button is exactly what `allowKinds` makes under the F9 limits. The drawing's "`npm run *`" is only an example of the "too broad for Do it all" line, and doesn't widen what may be offered. When the pattern is broad (F11-6), the card says: "A rule this wide is not used in Do it all: the check still looks at each command."

### W2-3: one trust card (the drawing's note on git versus plain folders)

- The card says when the folder isn't a git folder: "Not a git folder: Bunny asks again if they change."
- **A changed instruction file later:**

  | Folder | What shows |
  |---|---|
  | git folder | No card. An information note in the chat shows the change ("AGENTS.md changed in `<folder>`. It is a git folder: the change shows in Changes and the new text is followed. · View the change"). The note always shows, so a change never goes unseen. |
  | plain folder | A note that waits for the answer ("… which is not a git folder. Follow the new version? · View · Follow · Not now"). Until Follow, the old version is followed. That's today's freeze-by-content (FG-2). |

- **From a phone:** the card reads "Answer this on the PC. A phone cannot trust a folder", with no buttons. The server already refuses a device (403).
- **Settings › Trusted folders:** one row per folder, with three tags ("Works on its own in Smart", "Instructions followed · N files", "Folder mark on") and Remove trust.

### W2-4: addresses

- **A long or secret-looking address** (query over 200 characters, or flagged by `looksSecret`) is always a card **with no "Always allow"**, as drawn.
- **Other unlisted addresses** offer "Always allow `<site>`", which saves a PG-1 website rule shown in Settings › Permissions.

### W2-6: schedule words (words only)

- Use the drawing's words: "Only looks. It cannot change files." and "May change files in `<folder>`."
- The interval is shown in plain words ("Every day, 08:00", "Every 2 hours"), not in minutes.
- The card shows in every mode.

### W2-7: mode control

- **Menu order:** Smart, Ask first, Accept edits, Do it all, Plan.
- **Heading:** "How much should Bunny ask?", the same in Settings.
- **Do it all** is amber.
- **Security asks for one accuracy change in Do it all's line** (words only, for the Chief to confirm). The drawn line, "Runs without asking. A second model still checks risky actions, and sending always asks.", is no longer true once W2-1 and W2-4 land. Proposed: **"Runs most things without asking. A second model checks risky actions; protected files, new addresses and sending still ask."**

### W2-8: Smart · asking (the drawing's note on the popover)

- One line shows at a time, with its button.
- `smartMode` has **four** reasons, not three. The drawing shows three; the fourth needs words:

  | Reason | Line |
  |---|---|
  | Folder not trusted | "This folder isn't trusted yet · Trust it" |
  | Check off or unreachable | "Bunny's check is off · Turn it on". When it's on but can't be reached: "Bunny's check can't be reached right now", with no button. |
  | On a phone | "On a phone, Smart asks." |
  | No folder yet (the drawing doesn't show this) | "This chat has no folder yet · Choose a folder". Design confirms the words. |

### W2-9: Stop

- The sidebar line reads "Working in the background: N helpers · N schedules running · Stop all background work".
- After Stop, one line says what it ended.

### W5 words (the drawing's note: words only)

- **Smart:** "Works on its own in folders you trust. Asks when it isn't sure." Accepted.
- **The help line needs one fix for accuracy.** The drawn line is "If a change is wrong, Rewind undoes it, with or without git". Rewind restores Bunny's file edits only (`checkpoints.js`: file tools), not what a command did. Proposed: **"Smart works in any folder you trust. Rewind undoes Bunny's file edits, with or without git; it can't undo what a command did."**

### Unchanged

- The build order and the review are as above.
- Wave 2 is built after v0.1.17 is released (d61ed050).
- Every item is HIGH and needs Security's review per branch, the gate, and sign-offs.
