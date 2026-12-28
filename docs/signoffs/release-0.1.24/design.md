---
piece: release-0.1.24
role: design
sha: 12351854
verdict: PASS
date: 2026-12-28
---

Whole-app design review of the 0.1.24 redesign (R0-R8 and F1-F9) at 12351854. PASS: nothing found that hides, breaks or misleads a person.

## Compared against
- The approved drawing, owner-approved 2026-12-27: docs/design/review-redesign/ (index.html, style.css, folder-card.html, features.html at d9b3a554) and INVENTORY.md.
- Agreed differences, not findings: Files keeps the tree; Filters and Thinking stay in a model's details; richer stopped report; editing a sent message keeps today's editor; English only; no Chat/Code switch; no mascot on screens under 560px high; Settings' own head (small X, Escape, Ctrl+comma) kept on purpose.

## Opened now, at 12351854 (QA's pictures-0.1.24-12351854, invented profile, all 16)
- ring, freespace-before, freespace-after, search-empty, each at window 1400 and phone 360, light and dark.
- Ring: on the model chip once the chat has messages (37%), same number as the top bar's Context; none on an empty chat. It is small and pale (see For 0.1.25).
- Free up space: active at 37% (73,614 tokens, 12 messages); after: 6%, "Freed space: 73,614 -> 12,454 tokens", 13 messages, a summary line in the chat. Reads fine at 1400 and 360, light and dark.
- Empty Search everything: the latest chats first, then New chat, Incognito, Compact, Export, Toggle artifacts, Import, Archived chats, Settings; at 360 a sheet with recent chats then New chat. Nothing cut except the list scrolling at 360 dark, which is meant.
- Sidebar in all of them: Projects, Artifacts, Schedules, Tools, Models, then Recents; no project block.

## Opened this session at other commits, carried over
- e21eb767 (read only): helpers, helper-chat-360, capability ("Ask for: a folder"), blocked-asked, working-line; and the moved styles in 8b141187 compared with 9c153f84 (the place and 940px rules are identical; only #main-chat, the ring and Free up space added).
- b8330f21: greeting-longest 390x330 and 640x360, light and dark: box stays inside with the longest name; the third line ends with an ellipsis at 390x330.
- 9c153f84: Projects and Settings as pages beside the sidebar at 1400, 1100, 700, 360 light, and dark at 1400 and 700.
- 83972f61 pictures (211 screens) and the -more set, and QA pictures f8f91ef2, b4bcd272, 3bd8e28b, 3b1df424: phone 360/412/640x360, window 1100/1400, Projects, Schedules, Models, Usage, Permissions, Phone and browser, first start, Changes, Terminal, cards over a long reply, mode menu, drawer.
- README hero.png and hero-dark.png at 4d6e7c20.
- My earlier findings, fixed and confirmed in pictures: 881913be, 8fb3f3cf, bc4800f4, 9430115c, aa86e379, f8816203, 886462af, b333807b, 110095e8 (Trust alone at 360 confirmed; the drawer scroll fade itself I did not see).

## Not seen
- Every screen at 12351854: I opened only the 16 above at this commit. Everything else is carried over from the commits named, not re-looked at here. The gate (13/13 on 12351854) is QA's, not mine.
- The 'more below' drawer flag change in 12351854 itself (no picture of it was given to me).
- A real phone; the packaged, installed app; only emulated sizes of the dev build on an invented profile.
- Dark at 640x360 and 1400 for some changed screens; 412 dark only partly.

## For 0.1.25 (can wait)
- The ring on the model chip is small and pale at 37%; a thicker stroke or a number would read better.
- Two cards at once (Trust over ask): clipped strip and Allow once off screen at 640x360 and 360; needs a small design, probably one after the other.
- Trust card wider than the chat column at 1400 and cuts the reply mid-line.
- Workbench tab "Artifacts" cut at 412; long-title folder pill shrinks to "a..." at 1100 and 1400.
- Landscape model list about one row high; dark 640x360 mode menu cuts Plan.
- Builder F small items: squashed "No projects yet." at 360, stray dot between Back and Settings; "Other devices" empty with no text; first start at 360 step 3 cut until scrolled; duplicate small "Projects" label above the title at 700 and 360.
- Settings head: bring the title into the column and drop the centered section name; Settings chips under 800px.
