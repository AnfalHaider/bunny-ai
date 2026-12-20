# Security review: LT-3 follow-ups F1–F5 at b8a8b2ba

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder B.

**Rating: HIGH**, the same as LT-3: it changes cards and refusals.

**Verdict: PASS for this branch.** It only adds cards and refusals; nothing is loosened.

**Separate HIGH finding, not caused by this branch:** S-K1, below. It was already on `main` and in released builds, and it needs a fix before the next release. Fixing it also closes the one way round F1 that I found.

## Scope

- 6 commits on the signed 8838dc43: 99e474b5 F1, b0fc9924 F2, ec7dc8ef F3, d6eafee7 F4, 234e66a1 F5, b8a8b2ba.
- I read `git diff 8838dc43 b8a8b2ba`: 6 files, +264 −25.
- I ran `node --test test/screen-safety.test.js test/screen-click-asks.test.js test/screens-cleanup.test.js` at b8a8b2ba: 51/51 pass. No e2e run.

## (1) `hint` and `near`: more untrusted page text, contained

- **Where it comes from.** The page script adds:
  - `hint`: aria-label, title, test id, data-icon, the icon's attributes and class, and the `<title>`, cut to 120 characters;
  - `near`: the parent's text, only when there's no label, cut to 60.
- **Where it goes.**
  - Into `sendLike`, which can only turn a click into a send card. It can never remove one.
  - Into `target()` as the name, when there's no label. That is cut to 80 for the card, and reaches the judge as `context`, which is still cut to 500, JSON-escaped (`<` `>` `&`) and inside `<action>`.

  It doesn't go into the model's element list (`browserResultText` is unchanged).
- **The worst a hostile page can do** is make the card show a misleading name. It could already do that with `label`.
- **The judge rule is unchanged:** it can only allow what Auto would already run, and a send is a card first.

## (2) Enter or a typed newline as a send: one real way round

- **How it works.** `sendLike` treats `computer_key` as a send when one of the keys is literally `enter` or `return`, and a typed `\r` or `\n` the same way. That counts only when the last click was within 100 px of text that looks like a message box.
- **Way round A (fixed by S-K1).** `computer.key` sends any key name it doesn't know straight to SendKeys. So `~`, `{ENTER}` or `{enter}` press Enter, but don't match `/^(enter|return)$/i`. A model steered by a page could send a message with no card.
- **Way round B (LOW).** A focus change with no click, e.g. `computer_key` Tab into a message box and then Enter, is judged by the old click. If that click wasn't near a message box, there's no card.

  Suggestion: after a Tab, or any key press since the last click, treat Enter as a send unless the last screenshot shows no message-box text on the screen at all. When unsure, ask.
- **Other keyboard sends** without Enter, such as Alt+S in some mail apps, aren't detected. That's LOW: the prompt rule and the judge remain.
- **Extra cards are the safe side.** `lastClick.box` is decided at the moment of the click, from the screenshot before it, so a placeholder that vanishes after typing doesn't matter. A stale `lastClick` only adds cards.

## (3) The test seam `createApp({ computer, readScreen })`: not reachable from outside

- **Who calls `createApp` outside tests:**
  - `electron/main.js:78` passes `{ dataDir, electronData, folderPickerOnly }`;
  - `src/server/main.js:23` passes `{ dataDir, apiToken, pcOptions }`.
- **What that means.** Neither passes `computer` or `readScreen`. Neither is read from settings, the environment or a request. They're plain arguments, so only code that already runs inside Bunny's process can set them.

## (4) "Accept all" now asks: agreed

`accept` is now a send-like word, so "Accept all" on a cookie banner gets a card. That matches the banner rule ("never press Accept all unless it is the only way on, and then ask the person first").

Other words added: vote, connect, join, approve, merge, upload, message, transfer, withdraw, book, order, plus heart, paper plane, trash and thumbs up as icon names. They only add cards; for example, "Sort order" will ask, which is harmless.

## F2 Urdu and F4

- **F2.** `normaliseUrdu` maps the Arabic ي ك ه to the Urdu ی ک ہ and removes U+200C, both in the labels and in the pattern. The missing words I listed are added. Spaces inside words are optional. A plain جواب now matches.

  It should still be checked by someone who reads Urdu well. I'm not a native speaker.
- **F4.** A `browser_click` or `browser_type` whose number wasn't in the last read, or when no page was read, is refused. This closes the planted-number case.

## S-K1 (HIGH, pre-existing, not in this branch): the computer_key key names go into PowerShell unescaped

**Where.** `src/server/computer.js`, `key()`, lines 120–146 at b8a8b2ba. It is the same on `origin/main` and has been there since 9306a1f7 (2026-11-15), so it is in released builds.

**What happens.**

- Any key not in `map` is used as it is: `map[k.toLowerCase()] ?? k`.
- It is put inside a single-quoted string in a `.ps1` file: `SendWait('${keyCode[0]}')`, or `'${modifiers}${last}'`.
- That file is run with `-ExecutionPolicy Bypass -File`.
- A key name containing `'` ends the string, and the rest runs as PowerShell.
- `computer_type` escapes `'` (`''`) and the SendKeys symbols; `key()` escapes nothing.

**Why it matters.**

- A `computer_key` call is risk `build`, not `run`. So it runs a command while skipping what applies to commands:
  - the person's command rules and deny rules;
  - the command block list;
  - the protected-file checks.
- In Auto, the only gate is the judge, which sees an odd key name, not a command.
- In Ask first and Accept edits, the card shows a key press.
- A prompt-injected page could steer the model into it.

I have not run it, because it would execute on this PC. This finding comes from reading the code.

**Required fix:**

1. **Allow-list the key names.** Accept only the names in `map`, single letters and digits, and modifier combinations of those. Refuse anything else with "Unknown key".
2. **Escape whatever remains** the same way as `computer_type`:
   - wrap the SendKeys symbols in braces;
   - double `'`.

   Better still, pass the keys through an environment variable (`$env:BUNNY_KEYS`), as `networkProfileOf` does, so the script never contains model text.
3. **Treat `~` and `{ENTER}` as Enter** in `sendLike`. Once the allow-list is in, only `enter` and `return` remain, which closes way round A.
4. **Add tests:**
   - a key with `'`, `;` or `$(` is refused before any PowerShell runs;
   - `~` and `{ENTER}` are refused or seen as Enter.

This should be its own piece, with my review. It doesn't block this follow-up branch, which doesn't touch `computer.js`.

## Re-check: the line rebased onto S-K1, at a3d167a1 (supersedes the PASS at b8a8b2ba): PASS

### The rebase changes nothing I signed

`claude/lt3-followups-on-sk1` is 9ecc2561, then S-K1 8f9c90d5, then the 13 LT-3 commits rebased, then a3d167a1.

`git range-diff 9ecc2561..b8a8b2ba 8f9c90d5..a3d167a1` shows:

- 12 of the 13 commits are identical (`=`).
- The one marked `!` is f82d6888, now e0438d60 (item 7). Its only difference is a context line in `computer.js`: `runPowerShell(ps)` became `runPowerShell(ps, { BUNNY_OUT: path })`, from S-K1. LT-3's own change, deleting the temporary screenshot instead of emptying it, is the same.

### The new commit a3d167a1 (Tab marks the focus unknown)

- **The rule.** A `computer_key` that includes `tab` sets `focusMoved`, and a click clears it. While it is set, an Enter (`enter` or `return`) or a typed newline counts as a send when any text line on the last screenshot looks like a message box or a Send-like button.
- **The screenshot is always fresh.** The look-first rule (`looked`) refuses the next key or typing until a new screenshot is taken, so the screen being judged is the current one. Shift+Tab, Alt+Tab and Ctrl+Tab all contain `tab`.
- **Way round A is closed by S-K1.** `~`, `{ENTER}` and every other raw SendKeys code are now refused before any PowerShell runs, so Enter can only arrive as `enter`, `return` or a typed newline, and all three are checked.
- **Way round B (Tab) is closed by this commit.**
- **Remaining (LOW):** when there has been no click at all in the run, `lastClick` is null and `focusMoved` is false. So an Enter, with the focus already in a message box (an app that opens with the cursor in its compose box), is not counted as a send.

  Suggestion: treat "no click yet" the same as `focusMoved`, using the whole-screen test. That's a follow-up, not a blocker: the prompt rule and the judge remain, and it's no worse than before LT-3.

### Tests

I ran `node --test test/screen-safety.test.js test/screen-click-asks.test.js test/screens-cleanup.test.js test/computer-keys.test.js` at a3d167a1: 59/59 pass.

### Sign-offs

The rebase gave the LT-3 commits new IDs, so my sign-offs at 8838dc43 and b8a8b2ba no longer cover them. I re-signed both pieces, `lt3-screen-safety` and `lt3-followups`, at a3d167a1. I reviewed every commit up to it: LT-3, F1–F5, S-K1 (signed separately at 8f9c90d5) and a3d167a1.

## Re-check at cfe06600 (supersedes a3d167a1): PASS for lt3-screen-safety, lt3-followups and sk1-computer-keys

There are two commits on a3d167a1.

- **f4eb0e9a, my LOW point.** With no click yet in the run, `focusMoved || !lastClick`: an Enter, Ctrl+Enter or typed newline uses the whole-screen test, so it counts as a send if message-box or Send-like text is on screen. This only adds cards.
- **cfe06600.** `win`, `windows`, `super`, `meta` and `cmd` are refused before PowerShell, with a plain message. `win` is gone from `KEY_CODES` and from the modifiers. This only narrows the allow-list.
- **`computer.js` against the signed S-K1:** `git diff 8f9c90d5 cfe06600 -- src/server/computer.js` shows only two things:
  - the Windows key removed;
  - LT-3 item 7 (deleting the temporary screenshot instead of emptying it, and `lastScreenshot = null`).

  Everything that made S-K1 safe is unchanged: the allow-list check before PowerShell, the values passed through the environment, and the number checks.
- **Tests.** I ran `node --test test/screen-safety.test.js test/screen-click-asks.test.js test/screens-cleanup.test.js test/computer-keys.test.js` at cfe06600: 61/61 pass.
- **Sign-offs.** I re-signed all three pieces at cfe06600, the line the release takes.
