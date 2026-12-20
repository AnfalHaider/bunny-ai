# Security review: E13 (retry with unexpected tools turned off) at e3b8067c

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder A.

**Rating: MEDIUM.** It changes how the engine guard reacts.

**Verdict: FAIL**, for one required fix: the person's Stop can be lost during the restart. The six conditions of my ruling are met.

## Scope

- One commit, e3b8067c, on the signed cd2b7b1d. I read `git diff cd2b7b1d e3b8067c`: `claude-code.js`, `fake-engine.mjs` and the new test file.
- I ran `node --test test/lt1-init-retry.test.js test/engine-claude-args.test.js` at e3b8067c: 18/18 pass.

## The six conditions

1. **Nothing from the first process is used: met.**
   - Every line is held until `system/init` arrives.
   - When a retry is planned, the held lines are thrown away (`held = []`) and the first process is ended (`end`, then `kill` of the whole tree).
   - A new reader is made, and the second start has `resume = null`, so it is fresh.
   - The session id comes from the second process's init.
   - No tool can have run in the first process, because init comes before any model turn, and tool calls still go through the hook.
2. **Plain names only, at most 10: met.** `TOOL_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/`, and more than 10 means stop. `buildArgs` filters `alsoDisallow` with the same pattern again, so no name can become a command-line flag.
3. **Only built-in names, never `mcp__`: met.** `mcp__bunny*` is expected; any other `mcp__` name means stop.
4. **Restricted mode unchanged: met.** Bash, PowerShell or WebFetch listed in restricted mode means stop at once, with no retry.
5. **One retry per run, not saved: met.** The `retried` flag means a second unexpected list goes to the reader, and its strict check stops the run as before. Nothing is saved between runs.
6. **The person is told, and the server logs the full list: met.**
   - The chat gets "Bunny turned off … (names) and started again." The names have passed `TOOL_NAME`.
   - `log()` writes the full init list to the server log.

## Required fix: a Stop during the restart is lost

**What happens.** In the retry branch, the code sets `stopped = true`, ends the old process and awaits `old.kill()`, then sets `stopped = false`, starts the new process and writes the prompt to it. Killing a process tree on Windows takes a noticeable moment.

If the person presses Stop, or the run's abort signal fires, during that await, `stop()` sets `stopped = true` and kills the old process. The retry then sets `stopped = false` and starts a new process with the prompt anyway. So the run goes on after the person stopped it.

**Why it matters.** Stop is a control. W3 made "Stop ends everything" a signed promise.

**The fix** (a few lines):

- `stop()` sets its own flag, for example `userStopped = true`. It must be separate from the internal `stopped` that the retry uses.
- The retry checks `userStopped || signal?.aborted` after `await old.kill()` and before `launch(next)`. If either is true, it starts nothing, ends the queue as for an ordinary stop, and breaks.
- Add a test: a script whose init lists an unexpected tool, with the signal aborted while the old process is being killed. It must show that no second process starts (the fake engine's spawn count) and that the run ends as stopped.

## Notes (not blocking)

- **N1 (function, not security):** for a chat that was resuming (`resumeId` set), the second start is fresh, so it loses the earlier conversation. My condition was only "not `--resume` of the *first process's* session". Resuming the original `resumeId` would be safe, but the first process may already have written the prompt into that session, so Tech Lead should decide.
- **N2:** the notice is pushed into the reply as text, so it becomes part of the assistant's saved answer. That's fine, because the names are checked. A separate status event would keep it out of what the model sees later.
- **N3:** `fake-engine.mjs`'s `obeyDisallow` is a test aid in the fake engine only; it changes no real code path.

## Re-check at 564adf4e (the Stop fix): PASS

- **The fix.** The retry no longer sets `stopped` to true and then back to false. It checks `stopped || signal?.aborted` twice:
  1. before ending the first process;
  2. after `await old.kill()`, before `launch(next)`.

  If either is set, it starts nothing and leaves the loop. The run then ends as an ordinary stop: the old process is awaited and killed if needed, `reader.ended` runs, and the listeners close.
- **`stopped` is never reset.** The person's Stop, the abort signal, the watchdog and the silence timer all set it, so any of them during the restart wins.
- **`pid` is now a getter on the current `run`,** so a caller that stops by pid reaches the second process, not the first.
- **The test.** `E13.stop-wins` aborts at the log line just before the first check, and shows no second start and no "started again". The check after the kill isn't driven by a test, but it is the same expression.
- **Tests.** I ran `node --test test/lt1-init-retry.test.js test/engine-claude-args.test.js` at 564adf4e: 19/19 pass.

N1 (a resumed chat starts fresh) and N2 (the notice is part of the reply text) remain, not blocking.

## Re-check at 802c2bbc (N1 and N2): PASS

- **N1.** The retry now runs `spawnPlan(resumeId, plan.retry)`. A resumed chat resumes its original conversation; a new chat stays fresh. The tests `E13.fresh` and the resume assertion cover both cases.
- **N2.** The "turned off a tool" line is now an engine event of type `notice`:
  - `events.js` adds `notice` to `EVENT_TYPES`, and `checkEvent` requires text of at most 2000 characters;
  - `service.js` sends it to the page as the existing `notice` SSE event, which `api.js` already handles;
  - it isn't saved as the reply.
- **The CLI reader isn't affected.** The "event of a kind Bunny does not know" check is in the reader's `TOP_TYPES`, which covers lines Claude Code prints, not Bunny's own queue events. Bunny's queue validates through `checkEvent`, which now knows `notice`. The text is fixed wording plus tool names that already passed `initRetryPlan`'s plain-name rule.
- **Tests.** I ran `node --test test/lt1-init-retry.test.js test/engine-events.test.js test/engine-claude-args.test.js` at 802c2bbc: 24/24 pass.

### Ruling on the resumed-chat risk

The risk: the first process, which is killed, may write the prompt into the resumed conversation's file, so the retry shows the prompt twice.

- **(a) Resuming the original id is acceptable for security.** The worst case is the person's own prompt appearing twice in their own conversation. No permission, tool or data boundary changes. The first process's tool calls still go through Bunny's hook and judge as before, and its held events are thrown away.
- **(b) Forking is the better design, for correctness.** The first start in a resumed chat would use `--resume <id> --fork-session`, and a retry would resume the original id without forking. A killed first start can then only write into a throwaway fork, and in the normal case the chat continues on the fork, through `onSession`. This is a recommended follow-up, not a condition.
- **I couldn't check whether 2.1.311 has `--fork-session`.** The only Claude Code CLI on this PC is under Bunny's real data folder, which Security doesn't touch. Builder A should check with `claude --help` against the pinned build in an invented profile, and add a test that a resumed first start carries both flags.
