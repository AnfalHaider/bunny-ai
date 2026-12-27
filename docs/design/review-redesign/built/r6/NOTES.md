# R6: what is built

Pictures here use an invented profile and a made-up key.

## Models (`src/ui/providers.html`)

- Title, one line, and "Add a provider" at the top (opens the whole list).
- Connected: each provider with its key state; Disconnect and Remove are in the row's "Options" menu; the model list is folded under its count.
- On this PC: the Bunny local card, then servers on this PC (Ollama).
- What Best pick uses right now: read only, the same ranking the message box uses, over the same models. When Settings offers only free models, the page says so.
- More providers: four, then "Show all". A provider that failed is listed first, never folded away.
- "Use another server": the custom provider form, same fields and ids.

Not checked: any end-to-end run (waiting for a slot), a keyboard-only walk, contrast measurement.

Still to do in R6: Tools (with F8), Schedules, Projects, Artifacts.

## Tools (`src/ui/customize.html`), with F8

- Title "Tools", a line that names the open tab, Add at the top. The safety words on Connectors are unchanged.
- Discover: three skills and two packs added. "Read" shows the full text of a skill or pack before Add.
- At 360 px a Discover row keeps its Add button (before this change the narrow layout hid it).
- Playwright: not listed. It needs its shipped lock in the server, a real run and Security's look.
- Server messages still call this page "Customize" (`Bunny's Customize (Settings)`): Builder D's files.

## After Design's review (2026-12-27)

- Discover: one column of buttons (Read, then Add or Added); names, tags and lines wrap; the opened text no longer repeats the description. Drawn descriptions used, except Bookkeeping's row, which keeps "Helps keep records. It is not tax or accounting advice." so it shows before Add.
- Models: one line instead of seven when nothing fits; a fixed label column; Bunny local has a letter avatar. `models-failed-*` shows a provider that failed (answer made up for the picture).

## Schedules, and the local connector in Tools

| Row | Built |
|---|---|
| PL3 | Schedules: list, switch, Delete in the row menu, status lines, "New schedule" dialog, the drawn empty and tray words |
| PL4 | "When something happens": list, switch, "New rule" dialog; the dialog says the command runs on this PC with your Windows account |
| PL13 (A31) | Tools, Add, Connector: "Address" or "Program on this PC"; the same question with the command before anything is added |
| PL14, PL16 | Remote servers and skills: in Tools only. Old `#servers`, `#skills` and `#memory` links are forwarded |

Differences from the drawing: a rule still has a name (the server keeps one); "When" offers only every N minutes, and there is no "Run now", until F1 and F2 have their server part.

## Added: F1 fixed times and F2 Run now (Schedules)

| Item | Built | Commit |
|---|---|---|
| F1: every day, weekdays, one day a week; "Next: …", "Ran late: …", "Missed …", "Did not finish."; 2 h / 12 h late limits; a bad stored time pauses | yes | 8d076524, a0c3de46, 96ddc231 |
| F2: Run now; asks first when the task may make changes; window only; one run at a time; a failed Run now does not count toward the pause | yes | a0c3de46, ba1e28cb, 96ddc231 |

Pictures: schedules-*, schedules-run-now-*, schedules-new-* (light and dark, 360 and 1360).
Differences: times follow this PC's format ("8:00 AM"); on a phone the row's lines wrap and the buttons sit under them.
Not checked: no end-to-end run yet; Run now in the real desktop window (the window-only secret); a real clock change on this PC (the tests use two time zones).

## Added: F7 provider menu (Models)

Test connection, Change key… and Show models (with Free tags) beside Disconnect. A new key is tried at the stored address first;
until it passes the old one stays in use; one the provider cannot check needs "Replace anyway". A request carrying a key never
follows a redirect. Both routes are window only and refused to every device.
Pictures: models-menu-*, models-tested-*, models-list-*, models-key-*, models-key-unchecked-*.
Not checked: no end-to-end run; a real provider; the real desktop window; the local and sign-in kinds by hand.

## Added: Projects (`src/ui/projects.html`)

List with folder and chat count, "New project" (name, folder, instructions, the provider sentence), and one project opened with the
same edit form the sidebar uses (project-form.js): memory, the two switches, delete.
Waiting on Builder D: the nav row, the "New chat in this project" and refresh messages in chat.js, the own-pages entry.
Not built yet: F6 "Files Bunny always reads".

## Added: F6 "Files Bunny always reads" (project page)

Add a file (asks before the first one), Remove, the line "N files, X KB, sent with every message in this project to the provider
of the model each chat uses". 10 files, 32 KB each, 64 KB in all; read fresh at every reply through one handle; sent as quoted data,
never in the system text. Refused at add and at every read: links, network and removable drives, cloud-synced folders, Bunny's
data, secrets, Deny rules, anything not UTF-8 text.
Differences: the folder's own instruction files are not repeated here (they are followed from a chat); the provider is said as
"the provider of the model each chat uses" with today's one in brackets when one is chosen.
Cloud-only files: Node cannot tell them apart without opening them, so the spec's fallback is used (the sync folders are refused).
A Google Drive that mounts its own drive letter is not recognised.
Pictures: projects-files-*, projects-files-ask-*.
Not checked: the real desktop file window; a real provider or engine; what "What this chat was given" shows; a device by hand.

After Design's first look: the folder's label, path and buttons on their own lines, one label weight; the F6 box as drawn (count line
always shown, first-add notice on the empty box, limits line, Add off at ten). New pictures: projects-empty-*, projects-inapp-*
(framed by the test, the app's nav row is not wired yet).

## Added: Artifacts page (artifacts.html)

A gallery of every artifact with search; a card opens it beside the chat (the chat page does that, Builder D's receiver). Star, edit,
versions, export and delete stay in that view, as before.
Difference from the drawing: a card's picture is the start of the artifact's own text with its kind's mark, not a rendered preview.
Not checked: inside the app with Builder D's nav row; e2e/artifacts-place.spec.js has not been run.
Pictures: artifacts-*, artifacts-empty-light-1360.
