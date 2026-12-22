# Security review: v0.1.21 L5, append_file (5a87713f)

Date: 2026-12-22. Reviewer: Security. Asked by the Chief, on `claude/loop-0121-harness` at 5a87713f.

**Verdict: PASS.** The rating is MEDIUM: a new write tool that goes through the existing controls. No part of it is HIGH. `append_file` is held to what `edit_file` is held to; the notes below are non-blocking.

## Held to edit_file, check by check

- **Outside the folder, links, protected and secret files.**
  - It uses `insideEdit(path, { mustExist: false })` (`workspace.js:656`), the same path `write_file` takes. That means `refuseGit` (no .git, GIT~1 or ADS spellings), `isProtected` on the spelled path and on the real path (Bunny's data folder and secrets), and the outside-folder check.
  - It also uses S-LINK-1: an existing link of any kind is refused, which is stricter than `edit_file`. That one follows a link that stays inside the folder.
  - A file that isn't there is refused (`stat().isFile()`).
- **The typed limit.**
  - It is in `WRITE_TOOLS` (`harness/limits.js:11`), so `limitGate` refuses it before the card.
  - `insideEdit` asks `writeLimit` again on the real path at the moment of the write.
- **Plan mode, private and scheduled chats.**
  - `TOOL_RISK.append_file = 'edit'` (`workspace.js:136`). Every gate that goes by risk (`planRefuses(riskOf(...))`, the look-only and quick-bar sets, a scheduled task's edit gating) treats it as `edit_file`.
- **Auto's judge and the card.**
  - It takes the same `askPermission` path as the other workspace edits.
  - The card shows the path, where the text goes, and every added line as `+ …` (`app.js:4624`).
  - `checkArgs` changes `where` to the enum's own spelling before the card (`toolArgs.js:102`), so "START" can't show "at the end" on the card.
  - Nothing is tidied after the card (it's not in `tidy`, `app.js:4432`). The card's text, minus one final newline, is exactly what is added.
- **Allow rules.**
  - A remembered click is keyed by the exact tool and arguments (`approvals.js` `callKey`), and is 'once' for anything but a command. So an old click on `edit_file` never covers `append_file`.
  - A saved path rule for edits (Deny, Ask or Allow on `notes/**`) now judges `append_file` too (`permissionRules.js:160`). That's right: the rule is about changing that path. It also means a Deny on edits stops appends, which matters more.
  - The "Allow edits in folder/" kind covers it through `editKind` (`app.js:3988`), as for `edit_file`. It never covers the root or a file that runs later (package.json, .ps1, .bat, .cmd, workflows, .husky, .git).
- **Paired devices.**
  - It is added to `REMOTE_TOOLS_ALLOWED` beside `edit_file`, so the same remote gating applies.
  - A device can't record an Allow (`recordAllow` `fromDevice`).
- **Checkpoint and Undo.** `beforeWrite` runs before the one `writeFile`, then `noteSeen` (`workspace.js:678-680`), as in `edit_file`.
- **Tests.** I ran `node --test test/loop-0121-append.test.js test/permission-rules.test.js` at 5a87713f: 33/33 pass.

## Is the card honest enough for a file that runs or is obeyed?

For package.json, .ps1, .bat, .cmd, workflows and hooks, yes. Those are outside every "Allow edits in folder" kind, so a card always asks, and it shows each added line and where it goes.

The gap is files that are obeyed later but aren't on the `RUNS_LATER` list (`allowKinds.js:18`):
- AGENTS.md, CLAUDE.md and the rules files Bunny itself reads;
- .npmrc, .gitattributes, .gitmodules and .envrc.

A folder-level "Allow edits in docs/" covers an append to `docs/AGENTS.md` with no card. A one-line append there is a lasting instruction to every later reply. This is the same for `edit_file` (it existed before L5), but an append looks smaller, so it's easier to wave through. See N4.

## Notes (non-blocking)

- **N1.** `where: "after"` falls back to a substring match when no line equals the key (`workspace.js:668`). The card names the key text, not the line the text will land after, so "after Log" can land after "Catalog: …". Settle it in `tidy` (add `append_file` at `app.js:4432`), so the card shows the exact line, or require an exact line.
- **N2.** In "after" mode, the whole file is joined again with the majority line ending (`lines.join(eol)`, `workspace.js:674`). In a file with mixed line endings, lines the card doesn't show change too. Splice into the raw text instead. Undo restores it.
- **N3.** The added text has no size limit. `edit_file` refuses growth past `MAX_EDIT_BYTES` (`workspace.js:41`, `:760`); add the same check.
- **N4 (existing, `edit_file` too).** Add the rules files Bunny reads (AGENTS.md, CLAUDE.md and Bunny's own), .npmrc, .gitattributes, .gitmodules and .envrc to `RUNS_LATER`, so no folder kind covers them. On any card for a file in `RUNS_LATER`, add a fixed line: "This file runs or gives instructions later; the added lines take effect then."
