# v0.1.19 completeness pass (Tech Lead, 2026-12-21)

## Scope and method

- **What was read:** `origin/main`, read only, at ffcdd473 (checked again at 9f54b630: no change under `src/`, `electron/` or `README.md`).
- **Not covered:** the 0.1.19 pieces still on branches (rt3-*, leftovers-0119, engines-out-1, quickask-no-pcsearch).
- **No tests were run.**
- **Owner's ask (typed 2026-12-21, relayed by the Chief of Staff):** "imagine 0.1.19 is final build we cant leave anything out … the UI/UX all navigations everthing should be perfect."
- **How:**
  - Every `/api/...` route was matched against every page and Electron call.
  - Every control id in the pages was matched against the scripts, and every Settings nav entry against its section.
  - Every `say()`/`data-i18n` key was matched against the text tables, and every setting a page saves against the server's allow-list.
  - Code was searched for TODO/FIXME/"not built" and for swallowed errors on clicks.
  - README help text was compared with the code.
  - `docs/reviews/*.md` and `docs/plans/*.md` were checked for promised items.

## Checked and clean (no action)

- **Routes:** every route a page calls exists, with the right method; no page calls a missing route. The only routes no page calls are the two OAuth callbacks (`/api/account/google/callback`, `/api/connectors/oauth/callback`), which the browser reaches by redirect.
- **Controls:** every button and input with an id is wired, some by a built name (`mode-${m}`, `data-pane`, `data-view`).
- **Settings navigation:** every Settings nav entry opens a real section. Providers, Customize and Automation are their own pages.
- **Text keys:** every `say()`/`data-i18n` key used in the pages is defined (`i18n.js` + `i18n-agent.js`).
- **Saved settings:** every setting a page saves is on the server's allow-list (`settingKeys.js` + `src/shared/windowOnly.js`).
- **No TODO, FIXME or HACK** in `src/` or `electron/`.
- **Architecture review 2026-11-28:** changes 1 (A1 round retry, `chat.js:417-446`), 2 (E1 window sizing), 4 (A4 open-steps nudge in every chat, `app.js:4835`) and 5 (shared window-only list, `src/shared/windowOnly.js`) are built.
- **Live-test similar-issues audit:** E1, E2, E4 to E13 are built and released in 0.1.18. E3 is partly built (below).

## Blocker: must be true before 0.1.19 ships (in-flight pieces own them)

| # | What | Where | Proposed fix / owner |
|---|---|---|---|
| B1 | **engines-out-1 must hide every engine surface.** Anything left shows a control for an engine that is gone, and owner's words rule that out ("we cant leave anything out"). | <ul><li>**Composer:** engine chip and menu, `src/ui/index.html:219-220`; `engine-chip.js`, `engine-switch.js`.</li><li>**Settings → Engines:** nav entry `index.html:454` (its search words too); the section `settings.html:655-668` with `engines.js`; the licences row `settings.html:847-850`.</li><li>**Chat page:** the "(account)" chip branch in `renderPicker`, `chat.js` (LT-2 block); `pendingEngine` on a new chat, `chat.js:3287`.</li><li>**Folder instructions and project page text:** `folder-rules-ui.js:31,61,141` and `project-context.js:25-29` name Claude Code and Codex CLI.</li><li>**Help text:** `settings.html:547` ("…or switch engine"); `README.md:36,40` (what I am), `:161-171` (use case 12), `:257-270` (Engines section), `:340-345` (v0.1.15 engine items), `:364-373` (Switch a chat to another engine).</li><li>**Pictures:** `engine-chip-account.png`, `engine-switch-menu.png`, `engine-switch-confirm.png` and their `pictures.json` rows.</li></ul> | Builder C. <ul><li>The server code may stay this release (the plan: "code deleted next release"). Keep the device refusals in `remoteAccess.js:40-64` until the code goes, so no device can reach it meanwhile.</li><li>Every README image that remains needs a `pictures.json` row, and every removed one its row removed (the pictures check fails otherwise).</li></ul> |
| B2 | **quickask-no-pcsearch must change the README too.** Use case 6 is "Find my tax return (from the Quick ask bar)", with Search this PC notes. | `README.md:107-118` | Builder E: move the example to a chat ("in a chat, ask: find my tax return"), and drop the two v0.1.15 notes there (see S1). |

## Should fix in 0.1.19

| # | What | Where | Proposed fix |
|---|---|---|---|
| S1 | **The README's release notes are stale.** It says everything is in "the v0.1.14 build" unless labelled "🆕 v0.1.15 (not released yet)". v0.1.18 is out. | `README.md:28`; labels at `:112,117,167,335`; V0115 markers `:111-118,166-171,337-376` | One line: "This describes v0.1.19." Remove the "(not released yet)" labels and the V0115 markers, keeping the text. |
| S2 | **Turning phone access off can fail silently.** The person believes Bunny is closed to their network. | `chat.js:3043` `onTurnOff: … catch { /* it stays as it was */ }` | Show the error in the panel ("Couldn't turn off access: …. It is still on.") and leave the switch on. |
| S3 | **Removing a trusted folder can fail silently.** The person believes Auto no longer applies there. | `settings.html:1533` `catch { /* stays as it was */ }` | Write the message under the list, as `settings.html:1537` already does for reading. |
| S4 | **Stop on a running program can fail silently.** The program keeps running and nothing says so. | `chat.js:249` `.catch(() => {})` | On failure: `flashStatus('The program did not stop: …')`, and keep the Stop button. |
| S5 | **The hold-to-talk mic is likely dead in the desktop app.** Electron has `webkitSpeechRecognition` but not Google's speech service behind it, so it ends in `onerror` and "Listening failed." every time. UNVERIFIED on this PC: QA should hold the mic once in the installed app. | `index.html:192`; `chat.js:3854-3882` | If QA confirms: hide `#voice` when `window.bunnyDesktop` is present, or say "Voice input isn't available in the desktop app yet". A real fix (local speech-to-text) is a feature, not 0.1.19. |
| S6 | **A provider whose model list fails disappears from the picker with no word** (audit E3, still open). | `app.js:825-827` `catch { /* One dead provider must not empty the picker. */ }` | Return the provider with `listError: message`. The picker shows one grey line: "Groq: the model list could not be read (…). Try again." |
| S7 | **Helpers choose from a different list than the picker.** <ul><li>`helperModels` leaves out Bunny local (the picker includes `bunny-local`, `chat.js:4301`).</li><li>It does not skip resting (`coolingUntil`) models, so a helper can be given a model that is resting after a 402.</li><li>A Bunny-local-only person gets "No models are available." from `list_models`.</li></ul> | `app.js:3707-3711` vs `chat.js:4297-4302` | Add `m.providerId === 'bunny-local'` to the filter, and drop models with `coolingUntil > Date.now()`. Better: one shared `offeredModels()` used by both. |
| S8 | **A "check your work" nudge was promised in the architecture review (change 3) and never built.** A Code reply that edited files and ran nothing afterwards is not asked to run the project's checks. Claude Code does this habitually; it fits the owner's "function like claude". | `onReplyEnd`, `app.js:4832` | One nudge per reply: `savedAFile` (rt3 already tracks it) and no `run_command` after the last edit → "You changed files and ran no check. Run the project's tests or build once, then report." Behind the same `permissionNudges < 3` cap. |
| S9 | **Real-window checks never done** (the morning report's "not checked on this PC"): <ul><li>a choice between two real network adapters;</li><li>the native file dialogs (Attach, folder pick, model file) in the installed window.</li></ul> | morning report 2026-12-21:55 | QA, on the installed 0.1.19, with an invented profile. |

## Nice to have

| # | What | Where | Proposed fix |
|---|---|---|---|
| N1 | Stale code comment: "the real runtime is not built yet". Bunny local's runtime is built. | `src/server/localModels.js:199` | Fix the comment. |
| N2 | The pending register still lists the 2026-11-16 items (S-1, guard gaps, B-1) as open. All are long done. | `docs/plans/pending-register.md:5-16` | Librarian: close each with its sha, or move it to "Recorded decisions". |
| N3 | "Open in browser" fails silently. | `settings.html:1895` | Same one-line error pattern as S3. |
| N4 | In the browser page, a typed folder for a skill or plugin scope is checked, and a failure is swallowed before saving. | `customize.html:210` | Show the check's message and stop. Low impact: the PATCH still goes through the server. |
| N5 | The Spanish and French text tables ship unused (`language` is forced to `en`, `app.js:1114`). | `src/ui/i18n.js` | Leave as is (a stated choice), or move them out of the bundle. |
| N6 | The parity matrix's remaining Partial and Missing rows are features, not finishing work. Examples: sharing links, cloud runs, a research mode, a marketplace, line comments on diffs, a signed installer, macOS. | `docs/reviews/2026-11-28-parity-matrix.md:17-29` | Not for 0.1.19. The signed installer (SmartScreen warning) is the one users meet first; worth a Researcher look at cost. |

## Not changed by this pass

- Nothing in `src/` or `electron/` was edited; this file is the only change.
