# Security review: LT-3 widened (screen safety) at 8838dc43

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder B.

**Rating: HIGH.** It changes permission cards, the Auto judge and refusals, which are security controls, so the owner's go applies.

**Verdict: PASS.** Nothing is loosened. The gaps listed below are follow-ups, not regressions.

## Scope

- 7 commits on 9ecc2561: 5a007fd9, e2cc1488, e31d9cf6, c41f08a9, 5358acdf, f82d6888, 8838dc43.
- I read `git diff 9ecc2561 8838dc43`: 11 files, +696 −27.
- I ran `node --test test/screen-safety.test.js test/screens-cleanup.test.js` at 8838dc43: 38 pass, 0 fail.
- I ran no e2e or Electron tests; the gate does those.

## Is anything loosened? No

- **Every new check only refuses or asks.** These are the look-first rule, edge clicks, clicks outside the screen, CAPTCHA and sign-in walls, stale element numbers and secret fields.
  - The look-first and wall checks run before the card and before the action.
  - The secret-field refusal is enforced twice: in the page script (`sensitiveOf`, at the moment of typing) and on the server (`checkPanel`).
- **Only one existing test changed** (`q2-permissions`): a blind click is now refused before any card is shown, which is stricter than before.

  But that test no longer proves that a click made after a screenshot asks in Manual and Accept edits (finding F5).
- **The screenshot scale moved into each run.** It used to be a map shared by chat id; now each run has its own `screenGuard.scale`. That removes any chance of one chat's scale being used for another's clicks.
- **Temporary files.** `computer.js` now deletes the screenshot file instead of emptying it, and nothing else reads `lastScreenshot` (`git grep`). The full-size picture is removed in a `finally`.
- **Deletes.** `removeScreens` and `pruneScreens` only touch `<data>/screens/<uuid>.png`:
  - each id must match `^[a-f0-9-]{36}$`;
  - it is taken from `/api/screens/<id>.png` attachment links.

  So there is no path traversal.

## Can the send card be bypassed? Not by the person's earlier answers

- **The send card always shows.**
  - `needsOk` returns true for `risk === 'send'` in every mode.
  - The pgSettled skip (a rule or earlier yes) excludes send.
  - `f9Judge` returns no cover for `sendLike` before it looks at any allowed kind, including the per-reply computer kind.

  So "allow this kind", saved rules and Do it all can't skip a send card. A scheduled run gets an immediate no (W2).
- **Where send detection can miss.** Detection reads labels, so the card appears only when the label matches. Before LT-3, none of these had a send card either; in Auto they now go to the judge with context:
  - an icon-only button with no label or no text within 40 px on screen;
  - a label over 40 characters;
  - `browser_type` with `submit` into a box whose label isn't comment, reply, message, chat, caption, post, tweet, write or "say something" (e.g. "What's on your mind?");
  - `computer_key` Enter, or a newline typed with `computer_type`, in a message box on screen.

  See F1.
- **Element numbers that weren't in the last read.** A click on such a number gets `sendLike` false. Numbers are only set by Bunny's page snapshot, but a hostile page's own script could add a `data-bunny-ref` to a button. See F4.

## Can page text inject into the judge? Contained

- **The new context is data.** `context` is the element's label (from the page, cut to 80 characters) and the address (200), or the nearest line of screen text. It is placed inside the action JSON, cut to 500 characters, with `<`, `>` and `&` escaped, inside `<action>`.

  `JUDGE_SYSTEM` already says nothing in `<action>` is an instruction or an approval. Labels are the same kind of untrusted text as the arguments the model writes, which were already there.
- **What a successful injection could get.** The judge can only allow what Auto would already run without asking, or block it.

  A send never reaches the judge as something it could allow, because `needsOk` makes it a card first. So the worst a fooled judge can do is what Auto with no judge would do. Before LT-3 the judge saw only an element number, so the context makes its decisions better informed.
- **The prompts treat page and screen text as information.** Both `COMPUTER_RULES` and the browser lines say so.

## The Urdu word list (as Builder asked)

I am not a native speaker either. These come from general knowledge. Someone who reads Urdu well, perhaps the owner, should confirm them before they're relied on. Over-matching only adds cards, which is the safe side.

- **The words are plausible as button text:**
  - پوسٹ، بھیجیں، بھیجو، ارسال، شیئر، لائک، پسند، فالو، ان فالو، تبصرہ، کمنٹ
  - جواب دیں، ریپلائی، خریدیں، ادائیگی، ادا کریں، حذف، ڈیلیٹ، مٹائیں، بلاک، شائع، سبسکرائب، عطیہ، رپورٹ
- **Minor:** پسند also matches ناپسند (dislike) and پسندیدہ (favourites). That's harmless because it only adds cards.
- **خریدے** is an unusual button form. Keep it, but it adds little.
- **Missing (F2):**
  - جمع کرائیں and جمع کریں (submit)
  - آرڈر (order)
  - چیک آؤٹ (checkout)
  - تصدیق کریں (confirm)
  - ہٹائیں (remove)
  - اپ لوڈ (upload)
  - a plain جواب (reply)
  - ووٹ (vote)
- **Normalise before matching (F2).**
  - Pages and OCR may use the Arabic letters ي and ك and ه instead of the Urdu ی and ک and ہ.
  - Words may contain a zero-width non-joiner (U+200C), e.g. ان‌فالو.
  - Without normalising, those don't match. Map the Arabic letters to their Urdu forms and remove U+200C (and U+200D) before testing.
  - Windows OCR may also not read Urdu at all without a language pack. In that case only the browser panel, which reads the page itself, gets the Urdu words.

## Findings (follow-ups; none blocks this piece)

- **F1 (MEDIUM):** widen send detection.
  - In `browser_type`, treat `submit: true` into any text field as send, or at least any field not in a search or URL form.
  - Treat `computer_key` Enter, and newlines in `computer_type`, as send when the last screenshot's nearby text matches a message or comment box.
  - Raise the 40-character label cap for button and link kinds to 80.
- **F2 (LOW):** add the Urdu words above and normalise the text as described.
- **F3 (LOW):** add English labels. Several have real costs:
  - vote, upvote, downvote
  - connect, invite, join, accept, approve
  - merge, archive, upload
  - message
  - transfer, withdraw, book, order
- **F4 (LOW):** in `checkPanel`, refuse a `browser_click` or `browser_type` whose number isn't in the last read ("read the page again"). This is cheap hardening against a page that plants its own numbers.
- **F5 (LOW):** add a test proving that a `computer_click` after a faked screenshot still asks in Manual and Accept edits. The changed q2 test no longer covers that.
- **F6 (note):** Builder ran no e2e or Electron tests. `sensitiveOf` in the page script runs in a real page only during the gate's e2e run. That run has to pass with this piece in it.
