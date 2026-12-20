# Security review: S-K1 (computer_key names into PowerShell) fix at 8f9c90d5

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder B.

**Rating: HIGH.** It fixes command execution that skipped the command rules.

**Verdict: PASS.**

## Scope

- One commit, 8f9c90d5, on 9ecc2561. I read `git diff 9ecc2561 8f9c90d5 -- src/server/computer.js` and the new test file.
- I ran `node --test test/computer-keys.test.js` at 8f9c90d5: 7/7 pass.
- I didn't run real PowerShell. Builder B checked that `$(...)` in an environment variable prints as plain text.

## What was wrong

See `2026-12-21-lt3-followups-review.md`, S-K1. `key()` put key names it didn't recognise, unescaped, into `SendWait('…')` in a `.ps1` file, so a `'` in a name ran PowerShell. This had been on `main` since 2026-11-15.

## What the fix does

- **Key names are allow-listed.** `keysToSendKeys` accepts only:
  - the named keys in `KEY_CODES`, looked up with `Object.hasOwn`, so `__proto__` and similar don't count;
  - a single `a`–`z` or `0`–`9`;
  - at most 6 keys, with only ctrl, alt, shift or win in front of the last key.

  Anything else throws before PowerShell runs. The error repeats the bad name only as printable ASCII, at most 20 characters.

  The test list covers: `'`, `';calc;'`, `;`, `$(calc)`, a backtick, `{ENTER}`, `~`, `ctrl+s`, lookalike letters (`Ｅnter`, an Arabic-Indic digit), `f13` and a 500-character name. All are refused, and no run is recorded.
- **No model text is in any script any more.**
  - `key()` and `type()` pass the SendKeys string as `$env:BUNNY_KEYS`.
  - Capture paths and the width go as `$env:BUNNY_OUT`, `BUNNY_FULL`, `BUNNY_SMALL` and `BUNNY_MAXW`. The width is parsed as a number and read as `[double]`.

  PowerShell never re-parses an environment value as code, so a value can't break out.
- **`type()` text is still SendKeys-escaped**, so `+ ^ % ~ ( ) { } [ ]` are typed as themselves, and newlines become `{ENTER}`. It now also drops NUL characters and is capped at 20,000 characters, so it stays under the environment-size limit.
- **Every other value inserted into a script is fixed or a checked number:**
  - click and scroll coordinates go through `num()`, which must be finite and is rounded;
  - click flags come from a fixed switch;
  - the click count is limited to 1–3;
  - the scroll delta is ±120 × 1–30.

  `git grep '\${'` on the file shows nothing else inserted into the PowerShell text.
- **The test hook `createComputerStore({ run })`** is a plain argument. `app.js` calls `createComputerStore()` with no argument, or uses the LT-3 F5 seam that, as reviewed, no real caller sets.

## Notes

- **`realPowerShellOut` now passes `env: { ...process.env, ...env }`.** Before, the process environment was inherited without being listed. That's the same environment as before, plus the variables listed above.
- **`win` maps to `{LWIN}`**, which SendKeys doesn't support, so the press fails. That's a function bug, not a security one, and it fails closed.
- **The LT-3 change** that deletes the temporary screenshot instead of emptying it is not on this commit's base (9ecc2561). It is kept on the rebased line `claude/lt3-followups-on-sk1`.

## Re-check at cfe06600 (supersedes 8f9c90d5)

The release takes S-K1 from `claude/lt3-followups-on-sk1` at cfe06600. Compared with 8f9c90d5, `computer.js` there adds two things:

- the Windows key (`win`, `windows`, `super`, `meta`, `cmd`) refused before PowerShell, and `win` gone from the modifiers;
- LT-3 item 7's deletion of the temporary screenshot.

The protections are unchanged. 61/61 tests pass (see the lt3-followups note). PASS.
