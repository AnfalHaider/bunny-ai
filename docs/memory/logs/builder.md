# Builder - session log

Newest entry on top. Only this session writes this file.

## 2026-12-27 - Redesign, Builder F: Settings, Models, Tools (F8), F9 page side

**Branch** `claude/redesign-places-251350`, nothing pushed. R7 Settings; F9 bars (`2c699f74`, server counting not written); Models (`de6788a8`); Tools with F8 (`0a21f7cb`). Unit tests of touched files pass; no end-to-end run yet.
**Next:** move the local-connector form to Tools (inventory PL13, PL14, PL16), then the Schedules page (PL3, PL4), then Projects and Artifacts with Builder D.
**Lesson:** check a new class name against `app.css` before using it: my `row-menu` was invisible because the sidebar already styles that name, and only a picture showed it.

## 2026-12-21 - Live-test fixes: LT-1, E13, LT-2 (Auto fallback), follow-ups, chips, help pictures

**Task from the Chief of Staff:** v0.1.17 integration and its gate flakes, then the live-test items: LT-1 (RemoteTrigger) and E13, LT-2 (credits, Try again, automations, context/404/5xx, the chat's model, engine refusal words) and Security's follow-ups, the model chip for engine chats, and the O7 pictures and README text.

**What I did** (own `claude/*` branches only; nothing pushed to main)
- **v0.1.17:** final line `1b17b60c` passed the gate 13/13 (deps pins, LA-3 timing, cards reload race, model-chip startup race).
- **LT-1 / E13:** `claude/lt1-remotetrigger`: RemoteTrigger turned off; when Claude Code's init lists unexpected tools the process is ended, nothing of it is used, and one fresh start runs with those names on --disallowedTools (Security's five conditions, each tested); a Stop during the restart wins; the chat's own conversation is resumed; the notice is an event, not reply text.
- **LT-2:** `claude/lt2-on-e4` (on Builder C's E4): credits as a reason with rests, one shared fallback loop for send and Try again, automations asking the next model (result says "Ran on X; Y failed"), context/404/5xx marks, the failed model no longer written as the chat's model, "Claude Code (account)" in the chip, each step records its model. Follow-ups: key save clears a key rest, 5xx read from the status field, secrets hidden in provider and engine error text.
- **Chip:** `claude/lt-chip-engine`: openSession always repaints the picker (both directions).
- **O7:** `claude/lt-docs-pictures`: five new pictures, README text, pictures-check and the pictures project green.

**Not done / limits:** the real Claude Code could not be run here, so the restart's prompt-duplication risk in a resumed chat is unproven (the engine prints init only after reading the prompt); the owner's six-step run could not be explained (steps carried no model field, which they now do); N3 (key-rest set not emptied on expiry) is v0.1.18.

**Lesson:** a screen change is not finished until its help text and picture ship with it (O7); I shipped four screens and the Librarian found it at the release.

## 2026-11-17 - Release 0.1.5 work: S-1, D1, guard staging, T-3, D-2, QA defects

**Task from the Chief of Staff:** S-1 (lock the local API), D1 (design fixes), the guard gaps (staged in
`scripts/guard-next/`), then T-3 (model switching and offline), D-2 (transcript and panes), and QA's audit defects.

**What I did** (all on `claude/builder-efa9a9`, gate 7/7 at each push)
- **S-1** request guard (Host, Origin, per-launch token), re-fixed for the Google sign-in return and speech audio; the
  stale-token refresh; provider tests with the guard on.
- **D1** five screen fixes; **G-1** guard changes B, A1-A5, C, D, E built in staging with 90+ tests, since landed by the
  Chief of Staff.
- **QA defects:** Q2-1/2/3/7/8/9/17/19/23/24/26/27/28/29/30/31 fixed with tests.
- **T-3:** 30/60 s limits, scope and reason per failure, one note, offline state with a queued message.
- **D-2:** transcript groups, Changes, Files and Session panes (read-only, contained to the chat's folder), then three
  rounds of Security fixes (links, caps, hidden folders, desktop-only folder choosing).
- **Release blocker, mine:** the desktop wiring for the folder gate was edited but never committed (see L007); fixed with
  a static wiring test, plus the same gate on schedules and projects, and Plan mode refusing `move_to_new_chat`.

**Not done (moved to 0.1.6 by the Chief of Staff):** T-4 project files, Q2-14/15/16/18/20/21/22, T-3 part-way save and
cool-down, the transcript's live spinner, the staged "Since checkpoint" tabs.

**Lesson:** [L007](../lessons/L007-a-fix-is-not-done-until-the-sha-contains-it.md)

## 2026-11-15 - Chat shell redesigned to feature parity

**Question asked:** the UI/UX was not like the reference app at all, and the reference app has
features Bunny AI didn't show.

**What I did**

- Rewrote `src/ui/app.css` with the old warm palette (light `#faf9f5` /
  `#f0eee6`, dark `#262624` family, clay brand `#d97757`), serif greeting,
  composer card, pill model picker opening upward with two-line items, circular
  ink send button, right-aligned user bubbles, icon message actions, rail,
  project tree and account footer. Every existing selector and ID preserved.
- Rewrote `src/ui/index.html`: new sidebar shell (rail toggle, account
  footer), rail panel (Environment / Context / Connectors / Outputs), topbar
  chat title, composer card structure. All tested IDs and i18n hooks intact.
- Edited `src/ui/chat.js`: `renderSidebar()` gains Starred section, project
  headers with expand/collapse, Recents date buckets via new `bucketOf()`;
  `renderPicker()` renders span.model-name + span.model-desc and a chevron;
  `renderMessage()` drops the `.who` label and tags move to a meta row;
  `renderActions()` renders icon buttons with `.sr` flash targets; `flash()`
  writes to `.sr` when present; new `paintMessages()` toggles `.is-empty`
  and paints the greeting; new `renderTitle()` writes `#chat-title`;
  new `loadMcpServers()` + `renderRail()` wired into boot, openSession,
  startNewChat, setStreaming and toggleArtifacts.
- Added 9 i18n keys to all 4 languages (greeting, today/yesterday/previous7/
  older, projects/newProject, recents, rail labels) and 5 new Playwright
  tests (greeting, date buckets, chat title, Starred, rail).

**Result:** 219/219 unit tests pass; 67/67 browser tests pass (62 original +
5 new). Tally 82/84. Verified visually in light and dark themes via
Playwright screenshots.

**Hand-over:** everything is still uncommitted. The two open tally rows
(computer use, plugins/marketplaces) remain open on purpose and await the
owner's answer on `docs/plans/BOARD.md`.

**Lesson:** L005

**Question asked:** the owner added Nvidia, OpenRouter and Google API keys and
nothing worked.

**What I did**

- Probed each provider's real endpoints and found the app was speaking to the
  wrong addresses and headers: Anthropic wanted `x-api-key` at `/v1`, Google's
  OpenAI-compatible API lives at `/v1beta/openai`, and its model list names
  models `models/x`.
- Made provider errors carry the provider's own explanation instead of "the
  provider answered 404".
- Retried the two refusals a retry can fix: OpenRouter's "can only afford N
  tokens" (asks for N) and Nvidia's "not found for account" (one more go).
- Models that stay unreachable are remembered and marked "unavailable" in the
  picker, with the reason in the tooltip.
- Added a 120 s silence watchdog so a provider that accepts a request and never
  streams is an error, not an eternal spinner.
- Tightened the connect probe: when the anonymous model list is inconclusive
  (Google's 404), the key itself is tested; a bad key is refused.
- Registered the six new behaviours as rows 2.14–2.19 in `docs/features.js`,
  regenerated the tally, and proved everything with
  `test/provider-shapes.test.js` (15 tests) plus a live check with the owner's
  real keys: Nvidia and OpenRouter both stream and save; Google needs its key
  re-entered.

**Evidence:** 219/219 unit tests, 62/62 browser tests, tally 78/80. Live SSE
transcripts from `nvidia/nemotron-3.5-lightning-30b-a3b` and
an Anthropic Opus model on port 5173.

**Lesson:** see `docs/memory/lessons/L004-provider-errors-are-data.md`.

## 2026-11-12 — feature parity, from tally to working features

**Question asked:** reverse engineer the reference app with REA, tally every
feature, then use Playwright to check the functionality is there.

**What I did**

- Read the recovered reference-app artefacts (1,474 IPC channels, 43,833 UI strings,
  44 tools) and turned them into a 74-row registry, `docs/features.js`.
- Made the tally generate itself: `scripts/feature-tally.mjs` renders
  `docs/FEATURE-TALLY.md`, and `test/tally.test.js` fails if a row marked done
  names a test that does not exist, or if the committed file is stale.
- Built the missing features, server first and then the screen: branching and
  nesting, projects with instructions, artifacts with versions and restore,
  `/compact` with a context meter, attachments, search, import, a command
  palette, four languages, memory, MCP tools called by the model, scheduled
  tasks, hooks, skills, OAuth sign-in, local model servers, pop-out windows,
  notifications and an installable app.
- Wrote the Playwright coverage as I went: 62 browser tests, one per promise a
  person would make.

**Result:** 72 of 74 features done and covered by a test. The two that are open
are open on purpose: computer use (OS-level control and an entitlement) and
plugins (third-party code). 204 unit tests and 62 browser tests pass.

**Hand-over:** the registry in `docs/features.js` is the source of truth; the
readable tally is generated. A new feature is not done until a test names it.

**Lesson:** [L001](../lessons/L001-browser-tests-find-the-bugs-the-code-hides.md),
[L002](../lessons/L002-a-stopped-reply-is-still-a-reply.md),
[L003](../lessons/L003-profile-state-leaks-between-browser-tests.md).
