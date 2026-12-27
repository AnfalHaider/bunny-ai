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
