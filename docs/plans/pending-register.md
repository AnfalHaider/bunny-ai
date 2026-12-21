# Pending register

<!-- Owned by the Librarian. Nothing leaves this file except as DONE with a sha, or a dated owner decision. Checked against origin/main (9f54b630) and the 0.1.19 piece branches on 2026-12-21. -->

## Waiting on the owner

- **Q1 (board, 2026-11-12) — answered by research, awaiting owner's acknowledgement.** The premise is out of date: the two open parity rows (6.7 Computer use, 6.10 Plugins and marketplaces) are marked done in `docs/features.js:111,114`. Not closed by the Librarian; the owner closes it. Owner's answer: _pending_.
- **Retroactive release records for 0.1.2–0.1.4 (2026-11-16)** — Are they wanted? Recommendation: no. The Librarian will not invent the owner's words for them. Owner's answer: _pending_.
- **B-1 owner approval (2026-11-16)** — B-1 (`scripts/bootstrap.mjs` shell-quoting fix, 332f44a) has PASS sign-offs from Tech Lead, Librarian and Chief of Staff on main (`docs/signoffs/b-1/`). The owner's approval is given in Tech Lead's chat and is not recorded in the repo. Owner's answer: _pending_.

## Waiting on a session

- **0.1.19 pieces (plan `docs/plans/2026-12-21-v0.1.19-plan.md`).** None of these is on main yet, and none has a release record. Branch tips are as read on 2026-12-21; reviewer verdicts are from the plan's table at `9f54b630`.
  - **engines-out-1** (HIGH: hide Claude Code and Codex, move engine chats to Bunny's engine, delete-on-click; code deleted next release) — `claude/engines-out-1` @ `48379b3f`, "7 of n". Design drawing approved (`claude/design-engines-out`). Security and Tech Lead reviews are on the branch names `claude/security-signoff-engines-out-*` and `claude/tech-lead-signoff-engines-out*`; no verdict is recorded in the repo yet.
  - **quickask-no-pcsearch** (Search this PC stays in chats, leaves the Quick ask bar) — `claude/quickask-no-pcsearch` @ `725aedeb`. Security reviewed (`claude/security-signoff-quickask-*`); Tech Lead signed on branch (`claude/tech-lead-signoff-quickask-no-pcsearch2`).
  - **rt3-credit-fallback** (after a 402, other providers first) — `claude/rt3-credit-fallback` @ `f86849bb`. Plan: Tech Lead PASS `b8209a9c`, Security PASS `00e25405` at `db285c96`; both are earlier than the tip, so the tip needs its own review.
  - **rt3-try-then-report** (try another route before asking; always save the deliverable) — `claude/rt3-try-then-report` @ `bf05be47`. Security F1 (no other address after a CAPTCHA or sign-in wall) was fixed there; the plan lists Tech Lead CHANGES at `78dd73e5`. No re-review recorded.
  - **leftovers-0119** (Auto note name, Attach file identity, separate rests, folder cache, picture-rewriting test; Builder D) — `claude/leftovers-0119` @ `82a4b648`. Tech Lead signed on branch (`claude/tech-lead-signoff-leftovers-0119`); Security on branch (`claude/security-signoff-leftovers-*`).
  - **agent-like-claude** (Bunny's agent behaviour against Claude's) — `claude/agent-like-claude` @ `afad9117`. Security review on branch (`claude/security-signoff-agent-like-0a73ed74`).
  - **ux-audit-0119** (Design's audit of every screen against Claude's app) — `claude/ux-audit-0119` @ `3cd706ff`. Security and Tech Lead signed on branch (`claude/security-signoff-ux-audit-048e2fed`, `claude/tech-lead-signoff-ux-audit-0119`).
  - **polish-0119** (QA gaps and the low-credit short answer) — `claude/polish-0119` @ `d1aaee1d`. Tech Lead signed on branch (`claude/tech-lead-signoff-polish-0119`).
  - **Sign-in once in Bunny's browser** — nothing to build; QA checks persistence on an invented profile after the gate. Not started.
  - **Test catalogue from the owner's Claude sessions** (Chief of Staff) — in progress; no repo record.
- **S-1 (HIGH, local API accepts requests from any web page on this PC, 2026-11-16)** — Owner's go given (AGENTS.md "S-1 go"). Built at `ca01243` (Builder, branch `claude/builder-efa9a9`): Host and Origin checks, a per-launch token, and export from memory. Sign-offs on main in `docs/signoffs/s-1/`: Librarian PASS at `ca01243`; Security PASS and Tech Lead PASS at `09b35e4`. **Still needed:** QA sign-off (none in the folder).
- **D1 (design review 0.1.4) — built at `2cfeec5`** (Builder, branch `claude/builder-efa9a9`). Sign-offs on main in `docs/signoffs/d1/`: Librarian, Design, Tech Lead and Chief of Staff, all PASS at `2cfeec5`. **Still needed:** QA sign-off (none in the folder); the browser run is not evidenced by the Librarian.

## Recorded decisions and deliveries

- **Guard gaps (HIGH, 2026-11-16)** — the owner's go is `5cc3801a`. Tech Lead's spec is `713f953f`. The fix is on main as `560e636` (G-1: attached `-c` form, push of every branch refused for non-live roles, `require` for chief-of-staff and security only, `.gitattributes` keeps hooks LF). Tech Lead PASS at `560e636` (`docs/signoffs/g-1/tech-lead.md`). Shell-write and cross-drive checks are in `scripts/guard-next/` (`policy.mjs` `toRepoPath`, `shellwrites.mjs`).
- **Tonight's delegation and standing order** — AGENTS.md at `190ab86` ("Delegation row: push to main only"). The owner's exact words are not held by the Librarian; the Chief of Staff supplies them.
- **Researcher tool inventory** — `37749ef` (R-2: Claude Code and Cursor vs Bunny AI, with gaps and priorities).
- **Design D-2 decisions** — taken by the Chief of Staff. Owner's words not held by the Librarian; the Chief of Staff supplies them.
- **v0.1.17 release record** — `58706b1b` (list `1b17b60c`, the newest code commit; gate 13/13; six sign-offs at `9ecc2561`).

## Promised and not delivered

- **Engines removed in 0.1.19** — the owner asked for the complete removal in 0.1.19 (no second release). `engines-out-1` is not finished; the code deletion is planned for the next release per the plan's table ("code deleted next release"). Confirm which is meant before 0.1.19 ships.
