# Security review: lt-d (E5, E6, E8, E9, E10, E11) at d99b2146

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder D.

**Rating: MEDIUM.** It changes several shared server parts and the updater, but no control is removed.

**Verdict: FAIL**, because of E10 (one required fix below). Everything else passes.

## Scope

- 6 commits on 9ecc2561. I read `git diff 9ecc2561 d99b2146`: 15 files, +372 −17.
- It was a read-only review. I ran no tests. Builder reports 69/69 new and 302/302 neighbouring, and no e2e run.

## E6 read_url: PASS. SSRF checks not loosened

- **`download.js` (`fetchLimited`) is not changed by this branch.** Every redirect is still checked against public addresses only, never Bunny's own server, with a 5 MB limit.
- **The final address shown is `got.url`.** That is `current.href`, which `fetchLimited` returns only after every hop passed its checks; a refused hop throws before any address is shown. So the "Address:" line can only name an address that was already allowed.
- **`test/web-access-ssrf.test.js` only changed the test stand-in path.** Its page text is longer so it doesn't trip the empty-page note. The refusal tests (this computer, private networks, cloud metadata, file:) are unchanged.
- **`pageProblem` only adds a "Note:" line**, from the final address and the page text. It never fetches and never blocks.

## E11 updater: PASS. The marker can't change what's installed

- **Where it's written:** `pending-install.json` goes in the updater's download folder, `%TEMP%\bunny-ai-update` (`downloadDir`). It is not in `<data>/updates`, as the brief said. The folder is made with mode 0o700.
- **What it holds:** `{ from, to, at }`. It is written just before the checked installer starts. At the next start it is read once, then removed.
- **What it can affect:** only a status message and `status.latest`. Those are used only for display, through `textContent` (`chat.js:2672`, `settings.html:1591`).

  What gets installed still comes only from `ready`: the download checked by sha512 and re-hashed before it starts. So someone who edits the marker can at most change a message.
- **LOW:** `marker.to` isn't checked for type or length. A non-string could make `compareVersions` throw, which `start()` catches, or show odd text. Suggest `String(marker.to).slice(0, 40)` and a version pattern.
- **Rate-limit text:** the reset time is read from GitHub's header and shown as a clock time. It changes nothing else.

## E10 hook steps: FAIL (required fix)

- **What leaks.** The failure step shows `err.message` from `runCommand`, cut to 200 characters. That is either the hook's stderr or Node's "Command failed: <full command line>…", and the step label falls back to the first 40 characters of `hook.command` when the hook has no name.

  Hook commands and their error output are exactly where people put tokens, e.g. `curl -H "Authorization: Bearer …"`.
- **Where it goes.** The step is appended straight to the chat with `sessions.append`, deliberately not through `logStep`. So it skips:
  - the `looksSecret` check;
  - the incognito rule (an incognito chat should leave nothing behind).

  As a `tool_call` it is part of the saved chat. That chat can be replayed to a model (`history.js`), including another provider, and it is visible to signed-in devices.
- **Before E10,** hook output stayed only in the hook's own record in Settings. E10 opens a new path for secrets into the chat, the model provider and phones.
- **Required fix** (small; it doesn't need the output at all):
  1. Label the step with the hook's name only, never the command. With no name, use "Hook <n>" or the event.
  2. On failure, show no stderr and no `err.message`. Say "The hook failed after X s. Its output is in Settings, Hooks." (The exit code is fine.)
  3. Don't add the step to an incognito chat, or don't save it at all and send it to the stream only.
  4. A test that a failing hook whose command and stderr contain a token-like string leaves neither in the saved chat nor in the stream.

## E5, E8, E9: PASS

- **E5:** it adds a "could not be read" result when a search page has no result markers and isn't the provider's own "no results" page. Then the next engine is tried. It changes no address and no permission.
- **E8:** one more start per chat for a local connector that failed, after 30 s. It runs the same saved command and arguments the person already added; nothing new is run. (`localRetries` is never cleared, but it holds only small sets of ids.)
- **E9:** a read-only PATH check with `statSync` before start. It can only refuse with an install hint. A command given by its path is skipped, and what runs is unchanged.

## To pass

Fix E10 as above, then send the new sha. I'll review only the E10 change, plus a re-check that the branch still holds the parts that passed here (E5, E6, E8, E9, E11).

## Re-check at 70d8e906 (the E10 fix): PASS for the whole of lt-d

The only change since d99b2146 is commit 70d8e906, which touches `app.js`, `updater.js` and their tests.

- **E10, the label.** It is the hook's own name only (40 characters), never the command. If there is no name, or the name looks like a key (`looksSecret`), it is "Hook <n>".
- **E10, a failure.** The step says only "The hook failed after X s; its output is in Settings, Hooks." Neither `err.message` nor stderr reaches the report or the step. The full output stays in the hook's own record in Settings, as before E10.
- **E10, incognito.** An incognito chat no longer gets the step saved. It is only sent to the live stream.
- **Is `sessions.append` instead of `logStep` acceptable? Yes.** Every part of the step is now either fixed text or the person's own hook name, which has passed the `looksSecret` check, plus the event name and a time. `logStep`'s secret check is about `fullResult` and replay copies, which this step doesn't have. The incognito rule is now applied directly.

  Condition: any future change that puts command text or output back into the step must go through `logStep`.
- **E11, the LOW point.** `marker.to` is used only when it's a string of at most 40 characters that looks like a version. Anything else is treated as no marker.
- **Tests.** I ran `node --test test/hook-step-e10.test.js test/updater.test.js` at 70d8e906: 22/22 pass. The E10 test file covers incognito.

So E5, E6, E8, E9, E10 and E11 all pass, and lt-d is signed at 70d8e906.
