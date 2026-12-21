# UI/UX audit for 0.1.19, pass 1 (code only)

Design session, 2026-12-21. Base: `origin/main` at ffcdd473 (0.1.18 plus the live-test folders). The 0.1.19 branches (`engines-out-1`, `leftovers-0119`) are **not** merged in yet; findings about the Engines section are left out because that section is being deleted.

**What this pass is, stated plainly.** Read-only, from the code, with no server or browser running (Builder B's gate holds the PC). Every finding below was checked against the code path named; nothing is a guess. A finding that needs a screen to judge is listed under "Pass 2", not here. **This pass cannot say that every screen is perfect.** It finds what the code proves wrong. The screenshot walk (every page, tab, menu, dialog, empty/error/loading state, desktop and phone, light and dark, invented profile) is pass 2 and starts when the Chief says the PC is free.

Severity: **blocker** breaks a task, loses data or traps the person. **should** is clear friction or an inconsistency a person will notice. **nice** is polish. No blocker was proven from the code alone; pass 2 may add some.

## Findings, ranked

### 1. Ten native `confirm()` dialogs, including the one that approves a program (should, high impact)
**Where:** `chat.js:1139` (Delete chat), `:1142` (second question for a chat's own branch), `:1226` (Delete project), `:2432` (Undo), `:3744` (Delete artifact), `:4241` (discard branch); `automation.html:309` (Add connector: "runs a program on your computer"); `customize.html:432`; `providers.html:267` (Remove provider); `settings.html:1201` (Remove tool). Also `window.prompt('The full path of a folder')` at `customize.html:208`.
**What is wrong:** each is the system's grey box, outside Bunny's themes (it ignores dark mode and the app font), with buttons named OK/Cancel. The branch question (`chat.js:1142`) is worse: the text says "OK: also delete that branch… Cancel: keep the branch", so Cancel means *carry on and delete the chat*, not *stop*. The connector box (`automation.html:309`) is the consent for running a program, shown as an unformatted wall of text with `\n`s.
**How Claude does it:** every destructive step is an in-app dialog with the action named on the button ("Delete chat") and Cancel always meaning stop.
**Fix:** one shared confirm dialog (the app already has the modal shell, `askText` at `chat.js:2833`): title, one or two plain lines, buttons "Cancel" (default, focused) and the named action, red for destructive ones. The branch question becomes a tick box inside the Delete chat dialog ("Also delete the branch bunny/notes and everything on it", off by default), so it is one decision, not two OK/Cancel boxes. The connector dialog shows the program in a code block under "This connector runs a program on your computer". Words for each dialog are in Pass 2's drawing.

### 2. "Add a provider" and the "No models available" chip leave the chat for a full page (should)
**Where:** `chat.js:423` (`location.href = './providers.html'`), `:5001`, `:5003` (`<a href="./providers.html">`). Elsewhere the same page opens inside the Settings window (`SETTINGS_PAGES`, `chat.js:4412`).
**What is wrong:** the person's first action on a new install replaces the chat with a different page whose only way back is the link "← Back to chat" (`providers.html:51`). Anything typed in the box or attached is at risk (whether a draft survives is UNKNOWN; pass 2 checks it). The same page opens two different ways depending on the door.
**How Claude does it:** settings open over the chat and close back to it.
**Fix:** call `openSettings('providers')` from all three places. The Settings window already hosts that page.

### 3. A settings change that fails to save says nothing and leaves the switch flipped (should)
**Where:** `settings.html:890-898` (`save` ends the "Saved" promise with `() => {}`), `:929-936` (the `.pref` handler awaits `save` with no `catch`).
**What is wrong:** if the request fails (server restarting, a phone whose session ended), no error shows, the "Saved" mark does not appear, and the switch or list stays on the new value, so the page says on while the server has off. The only hint is a missing "Saved".
**How Claude does it:** a change that fails is undone and says so.
**Fix:** on failure put the control back to its old value and show "Not saved: <reason>" in the same slot the "Saved" mark uses (`--bad`, `role="alert"`), for a few seconds.

### 4. Editing a message has no keyboard path and no error path (should)
**Where:** `chat.js:1800-1828`.
**What is wrong:** the edit box has no Esc (cancel) and no Ctrl+Enter / Enter (save and resend); the Save handler has no `try/catch`, so if the request fails nothing is shown and the person is left in the edit box with no explanation. Retry on an assistant message is wrapped (`:1756-1762`), so the two behave differently.
**How Claude does it:** Esc cancels, Enter saves, a failure shows an error and keeps the text.
**Fix:** Esc = Cancel, Ctrl/Cmd+Enter = Save and resend (shown as a hint under the box), wrap the save in the same error path as the other actions.

### 5. No dialog traps focus (should)
**Where:** no trap or `inert` anywhere in `src/ui` (0 matches); `aria-modal` appears in only 5 places. The Settings window, the command palette, `askText` (`chat.js:2833`), the import dialog and every confirm card are plain backdrops.
**What is wrong:** with a dialog open, Tab walks into the chat behind it; a keyboard or screen-reader user can type into the composer while "in" Settings. Esc handling exists (`chat.js:4844-4846`) and is good; focus containment is the gap.
**How Claude does it:** focus stays inside the open dialog and returns to the button that opened it.
**Fix:** one helper used by every backdrop: focus the first control on open, keep Tab inside, restore focus on close, mark the page behind `inert`.

### 6. Two different buttons share one icon (should)
**Where:** `chat.js:1779` (Retry, icon `retry`) and `:1788` ("Rewind here", also icon `retry`). Both sit in the same row under an assistant reply when files changed.
**What is wrong:** same picture, different meaning (ask again vs put the files back). Only the hover text tells them apart, and a rewind changes files on disk.
**Fix:** give Rewind its own icon (an arrow looping back over a file) and keep Retry as it is.

### 7. Colours that skip the tokens (should)
**Where:** `app.css:1806` uses `var(--danger, #c0392b)` but `--danger` does not exist, so the project Delete link is always #c0392b and never follows the theme. `app.css:1915-1916`: the sidebar status tags "needs you" (#9a6b00 on a 20% yellow) and "ready" (#1f8a5b on a 16% green) are fixed colours with no dark-theme version. In dark mode the first is dark brown on a dark tinted ground; I expect low contrast but **did not measure it (UNKNOWN)**; pass 2 measures it.
**Fix:** `--danger` becomes `--bad` (the token everything else uses); the two status tags take `--warn-text` and `--ok`-text tokens, the same ones the Automation line already uses.

### 8. Empty states are one grey line with no way on (nice → should on a new install)
**Where:** `automation.html:201` "Nothing is remembered yet.", `:238` "No MCP servers yet.", `:329` "No schedules yet."
**What is wrong:** no explanation of what the thing is for and no action beside it; "MCP servers" is jargon for most people.
**How Claude does it:** an empty state says what the area is for in one sentence and offers the main action ("Add a connector").
**Fix:** one sentence plus the existing add button moved beside it; say "connectors" in the title as the nav already does.

### 9. The first run has no introduction (should)
**Where:** a grep for onboarding/welcome/getting started in `src/ui` finds nothing. A new install shows the greeting plus one button, "Add a provider" (`chat.js:5003`), and a picker that reads "No models available".
**What is wrong:** nothing says what Bunny is, that a local model needs no key, or what the three ways to get started are (an API key, a local model, a sign-in). The first choice is hidden behind a page with many provider rows.
**How Claude does it:** a short first screen: sign in, then straight to a chat that works.
**Fix:** drawn in pass 2 (a short card in the empty chat with the two ways to start that exist today: "Use a model on this PC (no key)" and "Add an API key"), replacing the single button.

### 10. Touch targets on the phone are 32 px (nice → should)
**Where:** `app.css:2341-2349` (`@media (pointer: coarse)`: chips, mode tabs, switches at 32 px).
**What is wrong:** below the 44 px comfortable size; the chip row under the message box is the densest, and a wrong tap there changes the permission mode.
**Fix:** 44 px hit areas (padding, not larger visuals) on the chips, mode tabs and switch labels.

### 11. No list of keyboard shortcuts (nice)
**Where:** nothing in `chat.js` or `index.html` lists them (a palette opens on Ctrl+K, `chat.js:4836`). Quick ask's key is shown in Settings.
**Fix:** a "Keyboard shortcuts" row in Settings → About, or `?` in the palette. Low effort, not urgent.

## Already good (builders should not change these)
- Message actions: copy, edit, retry, branch, read aloud, save as artifact, all with `aria-label`s and an `sr` label (`chat.js:1747-1797`).
- Escape closes menus, pickers, Settings, palette and import (`chat.js:804-812`, `:4844-4846`).
- The "Saved" mark beside a changed setting, and Settings waits for saves in flight before it closes (`settings.html:876-898`).
- Reduced-motion and `prefers-color-scheme` are both honoured; the icon buttons in `index.html` all carry labels.
- A coarse-pointer block already exists, so phone work is a size change, not a new mechanism.
- Fallback and retry messaging in chats (the LT-2 work) reads clearly.

## Pass 2: the screenshot walk (starts when the PC is free)
Invented profile, `BUNNY_FAKE_UPSTREAM=1`, one browser and one server, 4 combinations (light/dark, 1100/390). Planned screens, so nothing is missed:
1. **Shell:** sidebar (Chat/Code switch, New chat, Incognito, Artifacts, Search, Projects, Recents, Import, Archived, profile menu), top bar and its panel buttons (Export, tasks, terminal, changes, browser, files, checklist, pop-out), empty chat, chat with replies, tool groups, long code block, a table, an error, a stopped run, a retry card.
2. **Composer and pickers:** model picker (Auto, search, hidden models), mode, effort, folder, branch chips, attach, voice, slash menu, drafts, queued messages.
3. **Permission cards**, plan mode, question cards, rewind/undo cards, the trust and set-up cards for folders.
4. **Every Settings tab** (Profile, Appearance, Memory and instructions, Quick ask, Capabilities, Providers and abilities, Models, Customize, Automation, Permissions, Code chats, Desktop app, Usage and data, About) plus settings search, the phone list-and-page pattern, and each "Saved" and failure mark.
5. **Pages:** providers (add, connect, disconnect, Bunny local setup), customize (connectors, skills, plugins, discover), automation (memory, MCP, schedules, hooks), sign-in, offline page.
6. **Panes:** Changes, Files, Session, browser, terminal, artifacts list and viewer.
7. **Dialogs:** every one from finding 1, rename, import, palette, projects.
8. **Phone/device mode:** the chat top bar menu, devices chip, Settings list, device-access refusals.
9. **States:** loading, empty, error and offline for each of the above; contrast measured on the state colours (finding 7).
Findings from the walk join this list with a number, a picture and the same four fields.

---

## Pass 2 (pictures, 2026-12-21)

Source: QA's 177 pictures of the build at `2a1aee88` (3 widths, light and dark; `C:/bunny-pictures/out/qa21/o8/pages`), plus the three redrawn help pictures at `2501f53c`. Looked at, not clicked through: no real window, no states that need a model or a folder.

Checked and good: first-run card in both themes and three widths (matches the drawing: numbered steps, step 1 dark primary, steps 2 and 3 dimmed, "Hide this", message box disabled with "Connect a model to start…"); sign-in and offline pages; Settings pages' dark theme; the three redrawn pictures (file names back in mono, tasks now every 480/120/1440 min).

| # | Severity | Where | What | Fix |
|---|---|---|---|---|
| 12 | should | Customize, all three tabs (`w375-*-customize-skills`, `w1280-dark-customize-connectors`) | The connector safety paragraph (about 8 lines at 1280, 14 at 375) sits above the tabs on Connectors, Skills and Plugins. On the phone the Skills list starts about 380 px down; the tabs touch the paragraph with no gap. | Show it only on Connectors, shorter, with the rest behind a "How connectors are checked" link; add spacing above the tabs. |
| 13 | should | Schedules list, `automation.html:340` and the add form ("Every 60 min") | Raw minutes: "every 1440 min". Claude's tasks say "Daily" or "Every hour". | `every 60 min` → "every hour", 1440 → "every day", multiples of 60 → "every N hours", otherwise "every N min". Same text in the picture alt. |
| 14 | should | First-run card on the phone (`w375-*-chat`) | The message box covers step 3 and "Hide this"; nothing shows the card scrolls. | Bottom padding on the empty chat equal to the message box height. |
| 15 | should | First-run card in Code mode (`w1280-light-code-mode`) | Step 2 says "(optional)" while the message box shows "No folder" and asks to change code in the folder. | In Code mode, drop "(optional)" and make step 2 the primary button once step 1 is done. |
| 16 | should | Settings → Permissions (dark and light) | Five paragraphs of explanation between the heading and the rules. | Keep the first paragraph; move the rest behind "How rules work". |
| 17 | nice | Settings → Capabilities | The Brave key box is about 160 px wide, its placeholder is cut ("Paste your Brave Search k"); the paragraph above it is 6 lines. | Full-width box; shorten. |
| 18 | nice | Settings → Models | "Try another model when yours is busy" is a 4-line paragraph with host names; "Now: 30 seconds, or 60 for reasoning…" is right-aligned under the select. | Two lines; move the host list behind "What does Bunny check?". |
| 19 | nice | Automation page | "Add a memory" and "Remember" (also "Add a schedule" and "Add schedule") do the same thing, one above the other. | Keep one: the button opens or focuses the form. |
| 20 | nice | Archived (`w1280-light-archived`) | An archived chat shows in Today with no mark. | A small "Archived" tag. |
| 21 | nice | help picture `automation-status` | "Weekly report" runs every 1440 min (daily). | Name it "Daily report" or give it 10080 min. |

Not covered by QA's pictures (to be checked): the 375 sidebar pictures (`w375-*-sidebar`) are the closed state, identical to the chat page, so the drawer was never shown; engine-removal screens and the leftovers group (no leftovers in that profile); dialogs from finding 1; Settings → Providers over the chat (drawing 2).

### Pass 2b: my own shots at `2501f53c` (invented profile, 1280 and 375, light and dark; engine files seeded so the leftovers show)

PASS: Settings without Engines and the dot on Usage and data (desktop and phone); leftovers group pending, failed ("Couldn't sign out…", Try again, Delete anyway) and done; moved-chat divider ("Claude Code is no longer part of Bunny…") and the footer with no engine chip; delete-chat dialog plain and with the branch tick box (off by default, words as drawn, red Delete chat); Settings → Providers over the chat (a window on desktop, full screen with a back link on the phone, as drawn).

| # | Severity | Where | What | Fix |
|---|---|---|---|---|
| 22 | should | Leftovers confirm dialog (`src/ui/engine-leftovers.js:67-76`) | The foot is a bare `.actions` div, not `.modal-foot`, and Delete is plain `btn btn-danger` (app.css:416, transparent red text). Cancel and Delete are two bare words pressed to the left edge; Delete is not the red button drawn. On the phone they are also under 44 px high. | Use `askConfirm` (src/ui/confirm.js). |
| 23 | should | Phone drawer (`w375`) | Choosing a chat leaves the drawer open over the chat. The chat "…" menu also stays open behind a delete dialog (phone and desktop). | Close the drawer on choosing a chat; close the row menu when a dialog opens. |
| 24 | should | Settings → Providers (both widths) | The page opens on "Add a custom provider" (four fields, a base URL) while the first-run card sent the person here to pick a provider. Bunny local and the popular list are below the fold. | Order: Connected, Bunny local, Popular providers, then "Add a custom provider" last. |
| 25 | nice | Leftovers done state | "Deleted" as the title and again "Deleted." at the start of the line. | Drop the leading "Deleted. " (also in the small-files done string). |
| 26 | nice | Leftovers button on the phone | The long button wraps to two lines with the second line against the bottom edge. | Vertical padding for a wrapped button. |
| 27 | nice | Phone drawer | No dim over the page behind it and no close mark. | Dim the page; tap to close. |
| 28 | nice | Phone delete dialogs | The dialog sits at the very top, not centred. | Centre it. |
