# Redesign: build plan

**Owner's approval.** 2026-12-27, typed in the Chief of Staff's chat: "Approve as drawn".
The question, as asked: "Do you approve this design for building?" The message above it named the
Chat/Code change, said it alters how Bunny behaves, and said Security would review it before it is built.
This is approval to build. It is not the word to push or release.

**The drawing.** `docs/design/review-redesign/index.html` (serve the folder and open it). It is the source of truth
for layout, names, colours and wording. "What changes" and "Today" in its top strip list every move.
The dark strip is for review only and is not built. All data in it is invented.

## Rules for every piece

1. **Nothing is lost.** Every setting, action, warning and state in today's app stays reachable, also those the drawing
   leaves out. R0 lists them; each piece ticks its rows. A row with no home goes to the Chief of Staff, not in the bin.
2. **Tested hooks are a contract** (lesson L005): keep ids, `data-*`, aria names and i18n keys wherever the control
   survives. Where the drawing renames or removes one, change the test in the same commit and say why in its text.
   No test is loosened to make a piece pass.
3. **Warnings may fold, not shrink.** Long text moves behind "More about this" word for word. Text that must be seen
   before a risky choice (network sharing, trust, permanent delete, Auto reading saved keys) shows at the moment of choosing.
4. Both themes, 360 px, 390 px, 1024 px and 1360 px, keyboard only, reduced motion. Text contrast 4.5:1.
   Both languages: every new string goes through `i18n.js`.
5. Fonts are the bundled ones (Nunito for headings, Source Sans 3 for text, JetBrains Mono for code). No network fonts.
   A font the person already chose in settings stays chosen.
6. Styles go in `docs/design/bunny-design-system.css` and `bunny-app-bindings.css`, then `npm run build:css`.
7. Server code and the words sent to the model do not change, except in R4. That keeps the training scores comparable.
8. Drawn but not real yet: check before building. "What Best pick uses right now" shows the existing ranking, read only.
   "Running programs", chat space and costs show only what the app really knows, else today's "not reported".

## Pieces, in this order (they share files, so one at a time)

| Id | Piece | Risk | Reviews |
|---|---|---|---|
| R0 | Inventory: every control, state and warning today, with its new home. No code | LOW | Design, QA |
| R1 | Colours, type, buttons, dialogs, menus, new chat screen with the bunny | MEDIUM | Design, QA |
| R2 | Sidebar: places, chats by need, search (Ctrl+K), Ctrl+N, Ctrl+J, archive and import moved | MEDIUM | Design, QA |
| R3 | Message box: folder, permission mode, model and effort in one row; "Best pick" name; chat space ring | MEDIUM | Design, QA, Tech Lead |
| R4 | Chat/Code switch goes: the folder decides | **HIGH** | Tech Lead spec first, Security before and after, QA |
| R5 | Chat: steps, hop trail, files changed, question and trust cards, Workbench with named tabs | MEDIUM | Design, QA, Security (cards) |
| R6 | Places: Projects, Artifacts, Schedules, Tools, Models | MEDIUM | Design, QA, Security (Tools, Models) |
| R7 | Settings: ten sections, search down to one setting | MEDIUM | Design, QA, Security (Permissions, Phone and browser) |
| R8 | Phone bar, first start, phone sign-in, Quick ask, help pictures, scripted walk of every screen | MEDIUM | Design, QA |

## R4: what the spec must settle before any code

- Today a chat has `workMode` chat or code; code mode is what offers file and command tools. The new rule: a folder set
  means code, no folder means chat. Removing the folder takes the tools away again at once.
- Old chats: a code chat with no folder, and a chat with a folder that was in Chat mode. Neither may gain tools silently.
- The permission mode must never become looser because a folder was picked. Smart still asks until the folder is trusted.
- Phones and other devices: a "Chats only" device must not gain file tools by picking a folder.
- Incognito, helpers, schedules and Quick ask keep today's rules.
- "Chosen this launch" means: a folder picked in the folder window, or an earlier folder chosen from Bunny's own folder menu (one of at most five this PC's chats and projects already use; picked by a ref through the main process, checked again like a picked folder). Security accepted the second kind as LOW (2026-12-28): a script inside Bunny's own page already has the window's powers.

## Tests and the computer

- Until the owner frees the laptop: only the unit tests of the files touched, one run at a time. No full suite, no
  end-to-end run, no gate, no lab run.
- Before release: the gate in full, sign-offs, and the owner's word. Pieces collect on one branch and ship together,
  so nobody gets half a redesign.

## The owner's word for the release (2026-12-27)

Typed in the Chief of Staff's chat: "complete all 7 parts then release it as an update, we will continue the trainings
latter, also note after you have pushed and released i will need to clear all temp files."

It followed the Chief of Staff's list of seven parts still to come (sidebar; message box; folder replacing the Chat/Code
switch; chat and Workbench; the five places; Settings; phone screens and first start), with the first piece already in work.

- **Scope:** R0 to R8, as one update, next version 0.1.24. Nothing else rides along: the reply fixes, the done check and
  the training branches stay out.
- **Condition in the owner's words:** all parts complete. A part that fails review is fixed, not skipped.
- **Tests:** the full gate and end-to-end runs this needs may now run, one heavy run at a time. This replaces the
  "until the owner frees the laptop" limit above. No training or lab runs.
- **R4 stays HIGH.** If any chat would gain tools or a looser mode without the person picking a folder, the release waits
  and the owner is asked. The word above does not cover that.
- **After the release:** the owner clears all temp files. Every session first commits its work and stops its own servers;
  nothing that matters may live only in a temp folder.

## R4: the owner's rule for folders (2026-12-27)

Typed in the Chief of Staff's chat, about the risk that a chat reaches files with no folder picked: "what we can do is,
as long as its only chat there is no need for a folder and when it becomes code bunny asks for a folder and moves all the
conversation from temp to that folder?"

What R4 builds from it:

1. **Only chat: no folder, no file or command tools.** Nothing asks for a folder.
2. **The work needs files or commands: Bunny asks for a folder** with a card in the same chat (today's `code_mode` card is
   the base). The person picks it in the PC's own folder window. The model can ask, never choose or answer.
   Closing the window or "Not now" gives nothing: no tools, and the reply goes on as chat.
3. **After the pick, the same chat carries on**, all messages kept, and is shown under that folder in the sidebar.
4. **Files Bunny made earlier in this chat go into the folder.** The card names the folder and the files first. Nothing in
   the folder is overwritten: a name already there gets a new name. The original is let go only once its copy is checked.
   Files the person attached are not written there unless they ask.
5. **The conversation text stays in Bunny's own storage**, not as a file in the folder. A project folder is often shared or
   published, and the chat may hold private things. (Chief of Staff's reading of "moves all the conversation"; told to the owner.)
6. The permission mode does not loosen, and the folder still has to be trusted as today.
7. Old chats: one with a stored folder that was in Chat mode shows the same card before it gets any tools.
8. Phones and other devices cannot pick a folder: the card says to pick it on the PC.

## Inventory decisions (Chief of Staff, 2026-12-27, on INVENTORY.md at c4988e4a)

**List (a), items with no home:** all 36 proposed places accepted.
**List (c), shortened warnings:** the full words win, as rule 3 says.
**List (b), drawn but not real:** the drawing showed things today's app cannot do. 0.1.24 never shows a control or a figure
that isn't real. What each becomes, unless the owner says otherwise:

| # | In 0.1.24 |
|---|---|
| B1, B2 | Schedules keep "every N minutes or hours"; no fixed times, no "Run now" |
| B3 | Today's three real lines |
| B4 | No "Commit". "Undo all" goes back to the newest checkpoint and says which one |
| B5 | Behaviour stays; the text says the messages stay |
| B6 | Markdown and JSON; no PDF |
| B7 | Neither item in the + menu |
| B8 | The read-only list with Follow and Read again; no "Add a file" |
| B9 | Disconnect, and Remove for custom servers; the real status text, no time |
| B10 | The "Needs you" tag; a reason only if the page already knows it |
| B11, B16, B17 | Built as drawn: interface only |
| B12 | Today's catalogue |
| B13, B14, B15 | The real figures and abilities, else "not reported" |

The owner has been told and asked whether to wait for the missing features or add them in a later update.

## The missing features are in scope (owner, 2026-12-27)

Typed in the Chief of Staff's chat: "Wait for them". The question, as asked: "Should I release the redesign without these
features and add them later, or wait until they're built?" The features had been listed to the owner by name.

So 0.1.24 ships with them, and is not released before they work. This replaces the "In 0.1.24" table above for these rows:

| Id | Feature | From | Lands with |
|---|---|---|---|
| F1 | Schedules at fixed times: every day, weekdays, one weekday, each at a time; beside today's "every N" | B1 | R6 |
| F2 | "Run now" on a schedule | B2 | R6 |
| F3 | "Commit" in the Changes tab: a message, the listed files, a local commit; never a push | B4 | R5 |
| F4 | Export a chat as PDF, beside Markdown and JSON | B6 | R5 |
| F5 | + menu: take a screenshot; find a file on this PC | B7 | R3 |
| F6 | Project page: add files Bunny always reads | B8 | R6 |
| F7 | Provider menu: test the connection, change the key, show its models | B9 | R6 |
| F8 | Discover: Notion, Linear, Slack, Playwright, and the drawn skills and packs | B12 | R6 |
| F9 | Usage: a chart for each day of the week | B13 | R7 |

Rows B3, B5, B10, B14 and B15 stay as decided: real text and real figures only.

Rules for these:
- Tech Lead writes one spec for all nine; Security reviews it before code. Server changes are allowed for F1 to F9 only.
- Nothing changes in what the model gets for a chat that doesn't use one of them (rule 7 stands otherwise).
- No paid service, no new account, and no download unless the person presses a button that says what is fetched and from where.
- F8 lists only things that were tried and work. An entry that can't be made to work goes to the owner, not on the screen.
- A feature that turns out not to be possible or safe goes back to the owner; it is not dropped quietly.

## F8: what Discover lists in 0.1.24 (2026-12-27)

The owner has no Notion or Linear account to try them with ("No, neither", typed in the Chief of Staff's chat, to "Do you have
a Notion or Linear account to test with?"). Nobody makes an account for this. So:

- **Notion, Linear:** not listed. They were checked on paper only, and only things that were tried are shown.
- **Slack:** not listed. It needs a registered app with a secret, which a public app cannot keep.
- **Playwright:** listed only if one real run passes. That run needs a download, so it waits for the owner's word.
- **Our own skills and packs** (Spreadsheet helper, Meeting notes, Presentation maker, Web designer, Bookkeeping): listed.

A person can still add Notion or Linear as their own connector, as today.

### Playwright: the owner's word for one download (2026-12-27)

Question: "May we download Playwright (about 19 MB) for one test?" Answer, typed in the Chief of Staff's chat: "Yes, download it".
It covers `@playwright/mcp` 0.0.88 and the two packages it needs (`playwright` and `playwright-core`,
1.67.0-alpha-2026-12-17), from registry.npmjs.org, into a test copy with an invented profile. No browser download, no other
package, and not the owner's own Bunny. QA runs it. If it passes and Security has seen the result, Discover lists it.

## After 0.1.24

- Training, on the owner's word.
- Notion and Linear in Discover, once someone has an account to try them with.
- Playwright in Discover: not in 0.1.24 (Security, 2026-12-27, after QA ran it); ask Security for the conditions.

## R4: phones set to Everything (the owner's answer, 2026-12-27)

Question: "May a phone set to "Everything" still choose a folder for a chat: yes, as today, or no, PC only?"
Answer, typed in the Chief of Staff's chat: "Yes, as today".
So the spec's middle setting is on: an Everything device may pick a folder for a chat. Folders for schedules and projects stay
PC only. Chats-only devices never pick a folder.
