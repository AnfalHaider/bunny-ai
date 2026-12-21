# Morning report, 2026-12-21

## Where things stand

- **What's ready:** v0.1.18, which fixes everything the live analysis test found.
- **Where it is:** `claude/lt-integration` @ aea9f5eb, version 0.1.18. The gate passed 13/13 at 6d63dcac, the version-bump commit; aea9f5eb adds only a 3-line help-text fix.
- **Sign-offs:** the six release sign-offs are being written at aea9f5eb.
- **Not done:** nothing is on main and nothing is released. Both need your words (below).

## What the live test found, and what was fixed

Run 1 (Claude Code engine) stopped at once. Run 2 (Bunny engine) stopped on an out-of-credit model. It also clicked before looking and left the panel on an Instagram CAPTCHA.

| Fix | What changes for you | Risk |
|---|---|---|
| **Claude Code's unexpected tool** | When Claude Code offers a tool Bunny doesn't expect, Bunny turns it off, starts once more and says so in the chat. It stops only if it can't. Stop works even mid-restart. | MEDIUM |
| **Auto fallback and model truth** | Bunny moves to the next model when one fails: no credit, bad key, not found, server error or text too long. Try again and scheduled tasks do the same. The chat shows which model answered. A failed model is never saved as the chat's model, and engine chats show "Claude Code (account)". | MEDIUM |
| **Keys hidden in errors** | Anything key-shaped in a provider's or engine's error becomes [hidden] before it is shown or saved. | MEDIUM |
| **Screen safety** | Bunny reads a page before clicking and stops at CAPTCHA and sign-in pages. It always asks before posting, sending, liking, following, buying or deleting, and never types into a password field. | **HIGH** |
| **Key-press hole (S-K1)** | A crafted key name could run PowerShell commands. Now only listed keys are allowed. | **HIGH** |
| **Phone access network** | Phone access opens on the adapter that has your internet, and you can pick another in Settings. | **HIGH** |
| **File pickers and Attach** | Only Bunny's own window can open a picker, one at a time. Files over 30 MB are refused, and a file that changes while it's read is refused. | MEDIUM |
| **Scheduled tasks** | After 3 failed runs a task pauses and says why. A run done by a backup model shows "Ran on X; Y failed" in amber. | MEDIUM |
| **Search, page reading, hooks, updates** | The six smaller gaps from the similar-issues sweep (E5, E6, E8–E11). | MEDIUM |

Help text and pictures ship with each changed screen.

## Caught on the way

- **Builder C's work had a file that wouldn't load**, so the desktop app wouldn't have started. Builder D caught it at integration. A test now loads every code file.
- **Some tests and the README were out of date.** Four old tests clicked without reading the page, and two README sentences were wrong. All are fixed.
- **One gate run froze while QA's walk ran beside it.** The file passed 3 times on its own, and the gate then passed with the PC to itself.

## Questions for you, one at a time

1. **HIGH go.** Security rates three pieces HIGH: screen safety, the key-press allow-list, and the phone-access adapter. Ship them in 0.1.18? (Recommended: yes. The key-press hole is live in 0.1.17 today.)
2. **Release.** Push 0.1.18 to main and publish it, so installed copies update. Your words would be "release 0.1.18".
3. **Using your own Chrome (LT-4).** Meta's terms ban automated collection, even when signed in. Chrome 136 and later won't let another app drive your everyday profile.
   - **The researcher recommends:** a separate Chrome profile that Bunny only reads, off by default; or Instagram's official comments API if you run the pages.
   - **The question:** are these pages you or your business run? If not, do you accept the risk of Instagram restricting your account, with Bunny only reading?
4. **Run 3 of the live test.** It needs you at the PC to pick the output folder and to choose a model that has credits.

## Left for the next release (none blocking)

- Engine chats still show Bunny's Manual / Medium / Auto chips.
- The grey Auto note shows a raw model id.
- The click-refusal message says "in this chat" when it means "in this reply".
- Attach: compare the file's identity before and after opening.
- A resumed chat's first Claude Code start could use a throwaway copy of the conversation (check `--fork-session` in 2.1.311 first).
- A "rejected key" rest that has run out can still cancel a later credit rest.
- The known-folders cache can be 10 minutes stale.
- A test rewrites two tracked pictures on every run.
- The Urdu send-word list needs a native speaker's check.
- Some buttons now always ask ("Accept all", "Remove", "Report"). Say if that's too often.
- Not checked on this PC: a signed-in Claude Code run, a choice between two real network adapters, and the native file dialogs in the real window.
