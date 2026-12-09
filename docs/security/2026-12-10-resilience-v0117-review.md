# Security review: v0.1.17 resilience at 75f345e4 (2026-12-10)

**Reviewed:** Builder E's `claude/v0117-resilience`, three commits on `main` 341d7dff:
- c958d406: the known-folders cache and the "Choosing and checking…" line;
- 7d29df2a: the UI clears a stale folder result;
- 75f345e4: A1, A2 and A4.

No route, guard or window-only entry changes.

## What I checked

- **A1, trying again when the provider is busy** (`chat.js` `streamRound`):
  - **What is retried:** only 429, 5xx, a stall or an unreachable address, from the second round on. Sign-in failures, 400s and a missing model are never retried.
  - **Limits:** at most 3 more tries, with waits of 1, 3 and 8 s. A provider's Retry-After replaces the wait, up to 60 s. Longer than that, nothing is retried.
  - **Stop:** the sleep ends when Stop is pressed, and no new request is sent after Stop.
  - **No duplicates:** nothing is retried once text from the round has been shown. Tools run only after a round returns, so a retry can't run a tool twice.
  - **The provider:** the request goes to the same provider, with the same key and the same body. Nothing is sent to a new place.
- **A2, the context size from the model's window** (`contextCharsFor`):
  - It is capped between 12,000 and 1,000,000 characters.
  - Pass 4 of `shrinkConversation` only shortens older tool results to 600 characters.
  - The Auto check's input (typed turns) and the reply's token budget are untouched.
- **A4, the open-steps nudge in plain chats too:**
  - It is Bunny's own fixed sentence, still capped at 3 per reply.
  - It is pushed into the model's in-memory conversation only (`chat.js:220`) and never saved.
  - The Auto check reads `typedTurns()`, which keeps only saved `role: 'user'`, `kind: 'text'` messages (`app.js:2865-2867`). So the nudge never counts as the person's request.
  - Every tool call the nudge leads to still goes through the mode, rules, cards and judge.
  - Plan mode and text-only chats are excluded. The permission-question branch stays limited to folders.
- **The known-folders cache** (`localFolderRules.js`):
  - It is a 10-minute cache of the shell's Desktop and Downloads answer, and only a non-empty answer is kept.
  - The LF-23 overlap check also tests `home\Desktop` and `home\Downloads` directly, so a cached answer can only be stale for a folder the person moved in the last 10 minutes.
  - LOW, and accepted.
- **The UI commits:** they only change what's shown. No request changes.

## Tests

| What | Result |
|---|---|
| resilience-v0117 (unit and route), w6-12-tasks, chat*, auto-judge*, local-folder-rules, local-places* at 75f345e4, with `BUNNY_FAKE_UPSTREAM=1` and `BUNNY_DATA_DIR` set to a new temp folder | 84 tests, 84 pass, 0 fail |
| e2e (`local-places.spec.js`) | Not run by me. The gate runs it. |

## Verdict at 75f345e4: PASS

## Re-check at d69c0c1b, which supersedes 75f345e4

Two changes in `chat.js` (Tech Lead's N1 and N2), and longer waits in two engine tests:

- **N1:** the closing report is now retried by the same rules as any round.
  - That round sends no tools. Its body is the conversation plus Bunny's fixed "Stop using tools" line, so a retry can't run anything.
  - The limits are unchanged: 3 tries at most, stops on Stop, no retry after text is shown.
- **N2:** the size of the offered tool list is taken off the context budget, which never drops below 8,000 characters.
  - This changes only how much older history gets shortened.
- **Tests:** at d69c0c1b, in an invented profile, 114 of 114 pass. The run covers resilience-v0117 (unit and route), w6-12-tasks, chat*, auto-judge*, local-folder-rules, local-places*, engine-rules and engine-switch.
- **Unchanged:** the folder-rule cache in c958d406.

**Verdict at d69c0c1b: PASS.**

## Re-check at 7336088a, which supersedes d69c0c1b

- **Test-only:** d69c0c1b..7336088a changes only `test/engine-rules.test.js` and `test/engine-switch.test.js`, swapping fixed waits for waits on events. No source change.
- **Tests:** engine-rules, engine-switch and resilience-v0117 at 7336088a, in an invented profile: 37 of 37 pass.

**Verdict at 7336088a: PASS.**
