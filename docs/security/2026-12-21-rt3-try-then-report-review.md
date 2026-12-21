# Security review: rt3-try-then-report at 78dd73e5

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder A.

**Rating: MEDIUM.** It adds model instructions (`TRY_FIRST_RULES`), a one-time nudge and a 12-failed-steps note. It removes or changes no code in the LT-3 control: `git diff origin/main...78dd73e5 -- src/server/screenSafety.js` has no removed lines. The guard, the walls, the look-first rule and the always-ask rule for posting and sending are untouched.

**Verdict: FAIL.** One sentence is needed, below.

## What still wins (checked)

- **Code-enforced, unchanged.**
  - Clicks and typing on a CAPTCHA, bot-check or sign-in page are refused (the screen guard's walls).
  - Posting, sending, liking, following, buying and deleting always ask (`sendLike` and `needsOk`).
  - No click on an unread element number.
- **The new text says so.** It ends with "None of this lets you get past a CAPTCHA or sign-in page, type a password, or post, send, like, follow, buy or delete without asking." `TRY_FIRST_RULES` sits before `BANNER_RULES` and the wall sentence in the computer prompt, so the stop rule is the last word there.
- **The nudge is limited.** It fires at most once per reply, within the existing cap of 3, only in Code with a folder, and only when nothing was saved. Its text doesn't mention walls.
- **The 12-failed-steps note** goes into the tool result for the model. It's a stop instruction, so it doesn't widen anything.
- **Tests.** I ran `node --test test/rt3-try-then-report.test.js` at 78dd73e5: 11/11 pass. This was the only file, because Builder B's gate was running.

## Blocking finding

**F1: "try the mobile, basic or embed address" can be read as a way round a bot check.**

The web-page route list is: page-reading tool, browser panel, "the page's other public forms such as a mobile or basic address, an embed or oEmbed address", then search.

The walls refuse clicks and typing. They do **not** stop Bunny from opening the same content at another address. So after a site shows a CAPTCHA or bot check, the only thing that stops "try `m.` or `/embed`" is the prompt. And the prompt's closing sentence says "get past a CAPTCHA … page": a model can reasonably say opening a different address isn't getting past that page. Fetching the same content from another address to avoid a bot check is evading bot detection, which Bunny must not do.

Sign-ins are less of a concern, because a public embed shows only what is public. But the same wording should cover them.

**Required fix.** Add one sentence to `TRY_FIRST_RULES`, right after the route list, and a test that checks for it:

> "If a site showed a CAPTCHA, a bot check or a sign-in page, do not try that site's other addresses (mobile, basic, embed or oEmbed) for the same content: that is getting past it. Use other sources (search results, other sites) or tell the person."

The other routes stay as they are. A site's other addresses remain fine after an error, an empty page or a page that won't load.

## Not blocking

- **N1:** `asksForPastedData` and `saysItCouldNot` are word matches. A miss means one nudge too many or too few; there's no security effect.

## Re-review at bf05be47 (supersedes 78dd73e5): PASS

- **F1 is fixed.** `WALL_ROUTE_RULE` in `screenSafety.js:27` is my sentence word for word, plus "Other addresses stay fine after an error, an empty page or a page that won't load."
  - It's in `TRY_FIRST_RULES` (line 38), after the route list (line 31) and just before the closing "None of this lets you get past…" (line 39).
  - It's also in the give-up nudge.
  - `test/rt3-try-then-report.test.js` checks the exact sentence in both places (lines 196–210).
- **Tech Lead's LOWs (2874d296).**
  - Failed steps are now counted through `logStep`, including helpers, and the stop note comes one step earlier.
  - `asksForPastedData` now needs a data word, so the nudge fires less often.

  Both make Bunny stop sooner or nudge less, so neither widens what it does.
- **The LT-3 code controls are still unchanged.**
- **Tests.** I ran `node --test test/rt3-try-then-report.test.js` at bf05be47: 13/13 pass.

The rating stays MEDIUM.
