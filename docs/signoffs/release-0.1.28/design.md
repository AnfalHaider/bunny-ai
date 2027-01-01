---
piece: release-0.1.28
role: design
sha: caa1bf0fb09b84cf27043f19b61c3c8b656b0395
verdict: PASS
date: 2027-01-01
---

# Design sign-off, release 0.1.28
Commit: caa1bf0fb09b84cf27043f19b61c3c8b656b0395. The app code is identical to 296bb61b, which I compared: git diff --stat 296bb61b caa1bf0f -- src electron is empty (checked by me).

## Compared with the owner-approved drawings (all "as drawn", 2026-12-31)
Seen on my own screen (real pages built from source, invented profile, English, light and dark; phone 390 and 360, PC 1280):
- Message box on a phone: model on its own 44 px row, + / mic / folder / mode / Send each 44 px, folder icon-only at 360. Code mode: the branch button on its own 44 px line.
- Open project page: one top row "All projects" + Settings, field labels, Save bar only after a change, ends above the phone bar, Delete project last.
- Schedules rows (Run now, On/Off switch, menu at 44 px); empty Projects sentence; empty Artifacts "Start a chat" (48 px); Changes panel words and "Choose a folder" button with a 16 px gap.
- Saved-data band: settings (with and without a good copy), connections, two files, held settings, held hooks; buttons and the "Start fresh?" question stacked as drawn; the card "3 saved files were set aside".

## Not seen on my screen
- "Bunny could not save part of this chat": judged from the Builder's pictures only.
- "Show the folder" (desktop app only) and the Electron windows: not seen by me.
- The 12-second notice ("Bunny is asking something that could not be shown" used to clear after about 12 s): repaired in 615e8190. I read the code and the page test; I did not see it on screen.

## Not drawn beforehand
The bar "Bunny is back. Load the page again" (with "Loading it drops the files you haven't sent.") was never drawn before it was built. The owner has seen its pictures and has given no opinion yet. I judged it only against the approved notices (calm ground, 44 px button, in the flow, nothing covered): as wanted, from pictures, not a running page.

## Notes
- The band about unreadable settings shows only on Bunny's main page, not on other pages; drawn that way.
- Nit: "part of this reply could not be shown" is a 6 s toast.
- I did not run the gate; the Chief reports the full run passed, 13 of 13.

Verdict: PASS.
