# Engines and Search this PC: what removing them would simplify (Tech Lead, 2026-12-09)

The owner asked this on 2026-12-09, typed in the Chief of Staff's chat: "i am thinking that adding claude and codex engines are not required and are complicating the whole application including the system search option in quick ask, research thoroughly, then get back to me, with all possible improvements".

**How this was done:**
- This is a read-only review of `main` at 228b1702. Nothing was run.
- File and line references are at 228b1702.
- Line counts come from `wc -l`, and commit counts from `git log` on main, which has 1,255 commits.

## The short answer

| Question | Recommendation | Risk |
|---|---|---|
| Claude Code and Codex engines | **Remove them, in two releases.** The first hides them and moves the chats; the second, one release later, deletes the code. Nothing outside Code chats depends on them: Quick ask, schedules, helpers, Chat mode and devices never run an engine (`app.js:4490`). | HIGH: it touches permission paths, device refusals and the window-only list, and deletes data in the profile (the downloaded programs and the Claude sign-in). It needs the owner's go and Security's review. |
| Search this PC in Quick ask | **Keep it in chats, and remove it from the Quick ask bar.** Most of its complexity is the bar's own copy of the rules. | MEDIUM: rules for PC file text are removed, not loosened, but Security should still sign. |

**What removing the engines loses:**
- **Using a Claude subscription:** Claude Code signed in with a Claude account is the only way Bunny uses a Claude Pro or Max subscription instead of an API key.
- **Codex's own sandbox.**
- **Claude Code's own agent loop:** today it finishes long jobs more reliably than Bunny's (see my 2026-11-28 review, items A1 to A4).
- **The engine switch.**

If the owner values the subscription, that's the one reason to keep them. Fixing A1 to A4 in Bunny's own loop narrows the gap in how well long jobs finish, but not the subscription.

---

## 1. The Claude Code and Codex engines

### What exists only because of them

| Area | What | Size |
|---|---|---|
| Server | `src/server/engines/`, 21 files. This covers download, pins, unpacking, the store and rollback, sign-in, the bridge and approval servers, the hook script, the local endpoint with its `translate/` modules, staging and copy-back, handover, the sandbox seed, and a stand-in engine. | 3,939 lines (264 KB), including `pins.json` (64 lines) and the Codex schema |
| `app.js` | **Engine routes** (`999-1015`): status, record, download, cancel, rollback, sign-in, the sign-in code paste, sign-out, remove. | about 97 lines that mention engines, about 16 KB (about 4% of the file's 398 KB) |
| | **Engine settings check** (`1032-1063`). | |
| | **The switch route** (`2348-2381`) and the PATCH guards (`2397-2401`). | |
| | **The handover to Bunny's engine** (`3006-3018`). | |
| | **The engine turn** (`4489-4560`). | |
| | **Device refusals** (CE-6, `262-270`, `5129-5135`). | |
| | **The third answer, "Allow for this chat"** (Codex's `acceptForSession`, `1920`, `3258-3268`). | |
| Other server modules | **Session field:** `sessions.js:144`, `307-311` (`session.engine`). | small |
| | **Device rule:** `remoteAccess.js:40-49` (`ENGINE_PATH`, `ENGINE_REFUSED_MESSAGE`). | |
| | **Window-only list:** `windowOnly.js:20, 41, 55, 71-72`, and the copy of the same list in `src/ui/api.js:34, 55, 69, 85-86`. | |
| | **Folder instructions for engines:** `folderRules.js:137-146` (`ENGINE_LEAD_IN`, `engineBlock`), and `projectContext.js:138` (`engineBlock`). | |
| | **Which engine made a checkpoint:** `checkpoints.js:37`. | |
| Pages | `src/ui/engines.js` (Settings, Engines), `engine-chip.js`, `engine-switch.js`. | 542 lines |
| | The Engines section in `settings.html:655-668`. | |
| | About 29 lines in `chat.js` (about 4 KB, 1.6%): the chip, the switch card, the switch divider, `pendingEngine`, and `loadEngines()` at every chat open (`4332, 4411, 4904`). | |
| Settings | `engine`, `engines` (download state, sign-in mode and on/off for each engine) and `useBunnyEngine`, all window-only. Each chat also stores `session.engine`. | 3 keys plus 1 chat field |
| Downloads and pins | Engine pins in `pins.json`, the gate step "engine pins" (`scripts/gate.mjs:96`, `scripts/engine-pins.mjs`) and `scripts/canary-engines.mjs`. | 169 lines of scripts, 1 gate step |
| Claude sign-in | `record-browser.cmd` and `browser-address.txt` in `<profile>/engines/claude-code/account/home`, and the code-paste route (`service.js:166-282`). Security's T4 and SB-1 items are about this. | in `service.js` |
| Tests | 23 unit test files (`engine-*`, `canary-pins`, `project-context-engines`), plus 4 e2e specs (`engine-chip`, `engine-switch`, `engine-switch-ui`, `engines`). | 3,493 lines of unit tests, 759 lines of e2e |
| Pictures and docs | `docs/images/engine-switch-confirm.png`, `engine-switch-menu.png`, and `docs/spikes/cli-engines/` | |
| Work spent | 84 of 1,255 commits mention engines (6.7%), and 54 commits touched `src/server/engines/` since it started on 2026-11-19. | |

### Code in `engines/` that other features use: move it, don't delete it

| Module | Used by | Where it should go |
|---|---|---|
| `engines/unpack.js` | `installSource.js:13`, `npmSource.js:10`, `pypiSource.js:12` (plugin installs) and `localRuntimeInstall.js:18` (Bunny local) | `src/server/unpack.js` |
| `engines/process.js` (`killTree`, `minimalEnv`) | `localRuntime.js:20`, `localModelsReal.js:23` (Bunny local) | `src/server/process.js` |
| `engines/staging.js` (`runsLater`) | `allowKinds.js:14` | into `allowKinds.js` |
| `engines/handover.js` (`holdsPcText`) | `projectContext.js:13` (the rule for PC file text) | `pcService.js` (and see 3.6) |
| `engines/handover.js` (`buildHandover`) | the move of existing engine chats to Bunny's engine (below) | keep it for the moving release, then delete it |

### What removal would simplify

- **The chat route:** the engine branch (`app.js:4489-4560`) goes. Every Code-chat message then runs one loop instead of choosing between three.
- **The permission prompt:** it goes back to two answers (`app.js:1920`, `3258-3268`).
- **The window-only list, in both copies:** it loses 3 route entries, the `engine` chat setting and the checks of chat bodies for `engine` (`windowOnly.js:20, 41, 55, 71-72`).
- **The device rules lose a whole class:** CE-6 (`remoteAccess.js:40-49`, `app.js:262-270`, `5129-5135`).
- **Folder instructions have one consumer:** `ENGINE_LEAD_IN`, `ENGINE_LEAD_IN_REPLACES` and both `engineBlock` functions go. ONE-INSTRUCTIONS existed to give every engine one set.
- **Chats lose a field:** `session.engine`, with `restrictedFor`, `handoverPending`, `ctxHash` and `rulesFixed`, goes along with its PATCH guards (`app.js:2397-2401`, `sessions.js:307-311`).
- **The gate gets shorter:** one step fewer, 23 fewer unit test files and 4 fewer e2e specs. (By eye, the e2e specs are about 5% of the 14-minute e2e run; I didn't time it.)
- **Supply chain:** Bunny no longer downloads two pinned outside programs, and there's no Claude sign-in token in the profile. Security's T4 and SB-1 questions go away.
- **Opening a chat is a little faster:** `loadEngines()` (one `/api/engines` request) is no longer called at every chat open (`chat.js:4332, 4411, 4904`).

### Who depends on the engines

- **Nobody outside Code chats.** `app.js:4490` says it: "schedules, Quick ask and Chat mode stay on Bunny's own engine". Helpers run Bunny's loop (`app.js:3495-3560`), and devices are refused (CE-6).
- **The only users affected** are people who:
  - downloaded an engine;
  - set it as the default for new Code chats (`settings.engine`), or switched a chat to it.

### What happens to existing engine chats after the update

The switch already has a path back to Bunny's engine, with a handover built from the chat (`app.js:3010-3018`, `engines/handover.js`). The moving release reuses it. On first start it:

1. **Moves each chat.** For every chat whose `engine.id` is `claude-code` or `codex`, it sets `engine = { id: 'bunny', from: <old>, handoverPending: true }` and adds a divider: "(Claude Code is no longer part of Bunny; this chat continues on Bunny's engine.)".
   - The transcript and checkpoints stay, because the engine's steps were stored in Bunny's chat.
   - The engine's own session id is dropped.
2. **Clears the settings.** It deletes `engine`, `engines` and `useBunnyEngine` from the settings, and new Code chats start on Bunny's engine.
3. **Offers a clean-up in Settings.** That covers the downloaded programs and the Claude sign-in in `<profile>/engines/`: "Claude Code and Codex were removed. Their downloaded files and Claude sign-in are still on this PC. Remove them". It's done on the person's click and isn't automatic, because it deletes their data and a sign-in.
   - The sign-out command needs the engine program, so the clean-up runs it first (`service.js:279`), then removes the folder (`service.js:282`).

### The safest order

1. **Release N (hide and move):**
   - a fixed switch in code, `ENGINES_RETIRED = true` (not a setting a person or device can change), turns off the chip, the switch, the engine choice in Settings and the engine branch in the chat route;
   - the chats are moved as above, and the clean-up is offered;
   - the code stays, so going back is a one-line change and a release.
   - Also in this release: drop Search this PC from Quick ask (part 2), since it's independent.
2. **Release N+1 (delete):**
   - after one release with no need to go back, delete `src/server/engines/` except the moved modules, the three page modules, the Settings section, the tests, the e2e specs, the gate step and the canary script;
   - remove the engine entries from both window-only lists and from the device rules;
   - remove the third permission answer;
   - keep the moving code for one more release, for copies that skipped N.
3. **Why not one direct delete:** every installed copy updates within hours (AGENTS.md). If something was missed, such as a chat that can't be moved, two releases give a cheap way back. Going back after a direct delete means shipping about 4,000 lines again.

---

## 2. Search this PC in Quick ask

### What it adds

| Area | What | Size |
|---|---|---|
| Server, shared with chats | `pcSearch.js` (147 lines), `pcService.js` (146), `pcExclusions.js` (145), `pcTools.js` (125), `pcActivity.js` (61), `pcFake.js` (29), and `electron/pc-open.js` (26) | 679 lines |
| `app.js` | 52 lines that mention PC search, about 9.4 KB | |
| Bar-only, in `app.js` | the `barPc` gate (`2989-2992`) | (see 3.4) |
| | the "chose Search this PC" system line (`3042`) | |
| | the Quick-ask rule that turns web look-ups off once file text is read (`4079-4081`) | |
| | Bunny's own first look-up and retry (`4594-4620`) | |
| | the first-search notice (`4597-4602`) | |
| | the bar's tool list (`4620`) | |
| Bar-only, in Electron | `quick-ask-answer.js`: `pcFlag` (`85`), the PC retry body (`131`), the notice relay (`160`), and its own sentences for Search this PC being off (`187-188`) | |
| | `quick-ask-logic.js:18`, the + menu entry | |
| | about 75 lines of `quick-ask/bar.js` | |
| Settings | `pcSearchEnabled`, `pcSearchAfter`, `pcSearchExcluded` and `pcSearchNoticeShown` | all window-only |
| | `pcSearchBarAuto` | bar only |
| Tests | 12 `pc-*` unit test files (1,132 lines), and the PC parts of 9 `quick-ask-*` files | |
| | e2e: `search-pc.spec.js` and `search-pc-bar.spec.js` | |
| Work spent | 33 commits mention it, and 8 touched the `pc*` modules | |

### Why it keeps causing bugs

**The bar has its own rules.**
- In a chat, PC file text in the reply makes every tool that isn't a plain local read ask first (`app.js:4138`, with the exceptions in `PC_TAINT_FREE` at `app.js:131`).
- The bar can't ask, so it has a second rule: web look-ups turn off (`app.js:4081`).
- On top of that comes Bunny's own search-and-retry (`4603-4612`), which runs `search_pc` itself, plus a `force` mode and a "searches by itself" setting.
- Each one is its own path for QA and Security to test.

**The notice crosses three processes.**
- The server sends a `notice` event with `pcNotice: true` (`app.js:4600`).
- The main process reads it out of the response stream and cleans the text (`quick-ask-answer.js:160`).
- It goes through IPC to the bar, which draws it.
- **History:** it was added as F8-4 (82f62503). It then needed a follow-up fix (d74c7739), because the cleaning range was written with raw control characters.

**PC file text is recognised by its wording.**
- `holdsPcText` (`engines/handover.js:44-52`) decides a message holds PC text by matching step titles ("Searched this PC", "Read 1 file: …") and the words "FILE CONTENT".
- If a title changes, the rule silently weakens.
- This is the same "errors recognised by their wording" class as R4 in my 2026-11-28 review.

**The bar keeps its own copy of the default (B1, v0.1.15).**
- Search this PC is on unless the person saved "off" (4c92af41, F8). The bar's own check, in the main process, still read "on only if saved as true", so the bar refused PC search for everyone who never touched the switch.
- The fix was 065b7e4f, which changed `!== true` to `=== false`, now at `quick-ask-answer.js:187`.
- It's another case of the bar repeating a rule the server already holds. Without PC search in the bar, the check at `quick-ask-answer.js:187-188` goes, with nothing to drift.

### The options

| Option | What's left | Lost | Risk |
|---|---|---|---|
| **Keep it in chats only (recommended)** | The two tools in a chat, under the normal permission cards and the chat rule for PC text | Asking "where's my tax PDF" from the bar. The bar can offer "Ask in Bunny" with the question filled in. | MEDIUM (needs Security's review) |
| Remove it everywhere | nothing | the feature (finding files with the Windows index) | MEDIUM |
| Leave it as it is | everything | nothing | the bugs keep coming |

---

## 3. Every improvement that follows

1. **One chat loop.** Delete `app.js:4489-4560` and the switch route `2348-2381`. A Code-chat message then always runs `streamChat`, so the autonomy fixes from 2026-11-28 (A1 retry, A2 context size, A3 check-your-work nudge, A4 Chat-mode nudge) cover every chat, with no engine exceptions.
2. **Permissions and devices:**
   - the permission prompt goes back to two answers (`app.js:1920`, `3258-3268`);
   - CE-6 goes (`remoteAccess.js:40-49`, `app.js:262-270`, `5129-5135`);
   - the window-only list loses its engine entries in both copies.
   - After that, merging the two copies of the list (2026-11-28, R3) is smaller.
3. **Folder instructions and project context:** drop `ENGINE_LEAD_IN`, `ENGINE_LEAD_IN_REPLACES` and `engineBlock` (`folderRules.js:137-146`), and `projectContext.js:138`. The freezing of followed files (`app.js:436-449`) stays, for Bunny's engine.
4. **A simpler Quick ask path.** Once the bar has no PC search, it has only `web_search` and `read_url`. Removed:
   - `barPc` (`app.js:2990`), the "chose" line (`3042`), the PC retry (`4594-4620`) and the bar's PC tools (`4620`);
   - the bar's rule that turns web look-ups off (`4081`);
   - in Electron: `pcFlag`, the PC retry body, the notice relay and the "off" sentences (`quick-ask-answer.js:85, 131, 160, 187-188`);
   - the + menu entry (`quick-ask-logic.js:18`) and the `pcSearchBarAuto` setting.
   - The bar then simply never runs a local action.
5. **The first-search notice in one place:** it becomes a chat card only. `pcSearchNoticeShown` stays.
6. **Mark PC text with a flag, not its wording.** Record `pcTainted: true` on every message that `pc.runTool` adds file text to. Then `holdsPcText` reads only flags, and moves to `pcService.js`. That also clears the import from `engines/`.
7. **Move the shared helpers out of `engines/` first.** That's `unpack.js`, `process.js`, `runsLater` and `holdsPcText`, as in the table in part 1. These are move-only commits, LOW risk, and they can land before any decision. They make either outcome cleaner.
8. **A shorter gate:** drop the "engine pins" step (`scripts/gate.mjs:96`), 23 unit test files, 4 e2e specs, `scripts/canary-engines.mjs` and the engine part of `pins.json`.
9. **Less in Settings:** the Engines section goes (`settings.html:655-668`, `engines.js`), as do 3 setting keys plus `pcSearchBarAuto`. The Quick ask section no longer explains file search.
10. **A smaller profile and less to secure:**
    - no `<profile>/engines/` (two programs and a Claude sign-in);
    - no `record-browser.cmd`, so Security's T4 is closed by deletion;
    - no outside programs downloaded and pinned at release time.

## Not covered

- Nothing was run, so the gate time saved is an estimate.
- I didn't check how many installed copies have an engine downloaded: there's no data on use.
- I didn't read Claude's or OpenAI's terms on using a subscription through a third-party app. That's a question for the Researcher, if the subscription is why the owner would keep the engines.
