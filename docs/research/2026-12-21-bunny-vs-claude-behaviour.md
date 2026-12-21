# Bunny's agent behaviour vs Claude's: ranked gaps for 0.1.19 (read-only research, 2026-12-21)

Asked by the owner (via Chief of Staff, 2026-12-21): "imagine 0.1.19 is final build we cant leave anything out ... fix it thinking how claude would handle it". Compare how Bunny plans, recovers from errors, asks questions, checks its work, handles long jobs, reports, handles files and stops for permission.

**Method.** Bunny: `src/server/app.js`, `chat.js`, `agentTools.js`, `sessions.js`, `workspace.js` read at origin/main `ffcdd473` (version 0.1.18), read-only; nothing run. Line numbers below are for that commit. Claude Code: its public docs, read with curl on 2026-12-21 (best-practices, how-claude-code-works). The Claude desktop chat app's own behaviour text and Claude Code's task-list and question tool specs were **not re-read today**; where a claim rests on them it is marked UNKNOWN / "from earlier research". Nothing here is a claim about code not read.

## What Bunny already does well (do not rebuild)
- Asks with a card that waits, up to 6 choices, each with a reason, exactly one marked recommended, own-words answer allowed (`agentTools.js` `askToolDefinition`, ~297-320); a skipped card means "carry on with your best judgement and say what you assumed" (`app.js:3956-3982`). Refuses "please run this command" questions (`app.js:3960-3970`).
- A task list (`update_tasks`), restored on later turns (`app.js:2925`), plus a nudge when a reply stops with open steps (`app.js:4835-4855`).
- Narration before each tool call, a closing report, and a forced final answer when out of steps (`app.js` honesty text ~3075-3085; `chat.js:276-283`).
- Step caps that extend instead of ending the job (`chat.js:98-102`, `app.js:4791-4798`); loop stops ask the person (`app.js:4812-4816`).
- Auto-compaction at 80% of the window with a model-written summary, rewind/restore of files (`app.js:2734-2736`, `sessions.js:455-512`, restore routes ~2130-2156).
- A safety check that blocks and tells the model to "find a safer way, or ask the person" (`app.js:3025`), like Claude's auto-mode recovery.
- `edit_file`: exact snippet must appear once, else it fails (`workspace.js:171, 605`), like Claude's Edit.

## Ranked gaps

### 1. "Checked my work before saying done" is only a request in a prompt (HIGH value, MEDIUM effort)
- **Claude:** its docs say the most useful thing is a way for Claude to verify; ask for *evidence* ("the command it ran and its output, or the screenshot. 'All tests pass' on its own tells you very little"); a `Stop` hook, `/goal` (a separate model checks a condition after every turn and sends it back if not met, because "Claude sometimes ends a turn with a progress summary while items are still open") and `/verify` (build, run and look). Source: https://code.claude.com/docs/en/best-practices.md (lines on "When it's done", "ask Claude for evidence", `/goal`, `/verify`; read 2026-12-21).
- **Bunny:** the whole mechanism is words: "run the project's own checks **when useful**, and say what you changed and how you verified it" (`app.js:3042`); effort high/max add "check your work" (`app.js:4572-4574`). Nothing in code records whether a check ran after the last edit (a grep for "verif" in `app.js` finds only these prompt lines and device-login names).
- **Fix:** in the reply loop keep two facts: `lastEditAt` (any `write_file`/`edit_file`/command that changed files) and `lastCheckAt` (a `run_command` whose text matches the project's check, e.g. `npm test`, `node scripts/gate.mjs`, `tsc`, lint, build, or a browser/screenshot step). When the reply ends with `lastEditAt > lastCheckAt` and no "could not check" statement, add one nudge (cap 1, in the same place as the open-steps nudge at `app.js:4835`): "You changed files after your last check. Run the project's check now, or say plainly that you could not and why." Make the closing report carry two lines: `Checked: <command> -> <result>` or `Not checked: <reason>`. That is Claude's "evidence" rule without a second model.

### 2. "Is it done?" is guessed with English phrase lists (MEDIUM-HIGH, LOW effort)
- **Claude:** no phrase matching in the loop; the turn ends when the model has no more tool calls, and "keep going until condition" is a model-checked goal (same source).
- **Bunny:** `asksPermissionToContinue` and `statesDoneOrBlocked` are long English-only regexes on the last 400 characters (`chat.js:738-760`), used to decide whether to push the model on (`app.js:4835-4855`, up to 3 nudges). A reply in Urdu, or "I'd suggest we stop here" phrased differently, is read wrongly; a model that legitimately ends with a real question about scope can be nudged on.
- **Fix:** make the structured signals the only trigger: open task steps > 0 and the reply has no `ask_user` card. Treat the regexes as advisory only when a task list exists. Add a test with a non-English closing message so the nudge does not fire on it.

### 3. The plan is a flat checklist, only for big jobs (MEDIUM, LOW effort)
- **Claude Code:** keeps a task list with states (pending / in progress / done), used for any multi-step work, so the person sees what is happening now. **From earlier research; the exact tool fields were not re-read today: UNKNOWN until checked** at https://code.claude.com/docs/en/tools-reference.md.
- **Bunny:** `update_tasks` takes `{text, done}` only (`agentTools.js:268-271`), and the prompt asks for a list only for "about ten steps or more" (`app.js:3047`). A 4-step fix gets no visible plan, and nothing shows which step is under way.
- **Fix:** add `state: "todo"|"doing"|"done"` (keep `done` for old chats), ask for a list from 3 steps, require exactly one `doing`, and show it in the card. Keep `MAX_TASKS` and the nudge logic (they count not-done steps).

### 4. Tool errors come back as one bare string, and the third repeat asks the person (MEDIUM, LOW effort)
- **Claude:** a failed tool is fed back to the model as an error it works around; Claude Code carries on and changes approach; a refusal by the person is treated as "don't retry the same call, choose another way" (its permission model; see `docs/research/2026-11-20-permissions-like-claude.md`). Exact error-flag wording: UNKNOWN (not re-read).
- **Bunny:** every failure becomes `The tool failed: <message>` (`app.js:4159`, `4546`; `chat.js:253`) with no hint what to try (e.g. "not found: list the folder", "snippet appears 3 times: read the file again and add lines around it"). The prompt has one line, "When a command fails, read its error, fix the cause and try again" (`app.js:RUN_TEXT`, ~3056), and only in Code mode with commands. After three identical calls in a row the loop shows a card "Keep trying, or stop here?" (`chat.js:108`, `app.js:4815`) without first trying to change course.
- **Fix:** (a) start the result with `ERROR:` plus a one-line next step per known failure (not found, not unique, permission, timeout, network); (b) on the second identical failing call, inject a system line "The same call failed twice. Do something different or explain why you cannot" *before* the third-repeat card; (c) when a call is stopped by the person or by Bunny's check, return "Do not repeat this call; use another way or ask" (the check already says part of this at `app.js:3025`; the plain "person said no" path is not visible in what I read: UNKNOWN, check `askPermission` results).

### 5. Compaction summary leaves out the work itself (MEDIUM-HIGH, LOW effort)
- **Claude:** compacts automatically before the window fills; keep important rules in CLAUDE.md or deny rules because a sentence said in chat "can get lost when the conversation compacts" (best-practices.md, lines ~391, 416, 499-511); `/compact keep the API changes and the test commands`.
- **Bunny:** the summary prompt asks for goal, decisions, names of files and "what was done" in 350 words (`app.js:681-683`), but its transcript **drops every tool step and permission prompt** (`app.js:674`), so which files were edited, which command last failed and which check passed are only in the model's earlier words. Standing instructions from the person ("don't push until I say") only live in the chat text.
- **Fix:** feed the summarizer a compact list of the reply's steps (tool name + target + status, last 40) and the open task list; add "list the files changed, the last failing command and the last check result, and any rule the person stated". Offer "Remember this as a rule" for stated boundaries (writes to the folder's rules file) instead of relying on chat memory.

### 6. Long jobs are interrupted by token and step cards (MEDIUM, LOW effort)
- **Claude:** compaction and a 1M-token window mean "you'll rarely run out of context"; long runs are guarded by a goal condition, not by asking "keep going?" (best-practices.md ~499).
- **Bunny:** `MAX_TOOL_ROUNDS = 4` base (`chat.js:16`), effort code budgets 12/30/45/70 steps (`app.js:4570-4575`), extension up to `replyCaps`, a "used about N M tokens. Keep going?" card (`app.js:4814`), and a no-progress stop at 25 steps (`chat.js:108`). For a non-technical owner "1.2M tokens" means nothing, and an overnight job waits at a card.
- **Fix:** say it in plain words ("This job has been running 40 minutes and made 120 steps; keep going?"), keep "Keep going" as the default for jobs with open tasks, and add a per-chat "Don't ask again for this job" choice. Scheduled runs already skip it (`app.js:4813`).

### 7. Questions: close to Claude, but no "interview first" for vague requests (LOW-MEDIUM, LOW effort)
- **Claude:** best-practices suggests letting Claude interview you ("Interview me until you could write the spec, then write it to SPEC.md") and then work from the written spec (best-practices.md ~131-134). Whether Claude's chat app limits questions to one at a time is UNKNOWN (not re-read).
- **Bunny:** one question per card, sequential, recommended choice marked, so "one at a time with options" already holds. What is missing is a trigger: the prompt says "ask only a real decision" (`app.js:3046`) and "ask when something is unclear" (`app.js:3090`) but never says to *plan with the person first* when the request is large and vague.
- **Fix:** in Plan mode text (`app.js:3057`) add: "If the request is large or unclear, ask up to three questions, one at a time, with a recommended choice, then write the plan to `.bunny/plan.md` and ask for the go."

### 8. Reporting has no required shape (LOW-MEDIUM, LOW effort)
- **Claude:** reports are expected to show evidence and be short; for sessions nobody watched "it's also the only evidence you have" (best-practices.md ~262).
- **Bunny:** "Always finish with a short report: what you did and found, what is left, and what you need from the person" (`app.js` honesty text), only when `reportOn` is set; otherwise "Finish with your answer; keep it short". Good, but no required lines for changes and checks (see gap 1).
- **Fix:** with Code mode, require three headed lines: Changed / Checked / Left. Keep it to the words the person uses.

### 9. Files: edits are safe, "read before write" is not enforced (LOW-MEDIUM, MEDIUM effort)
- **Claude Code:** its file tools require reading a file before changing it, and checkpoints restore only files its own tools edited, not shell changes (https://code.claude.com/docs/en/best-practices.md ~527; read-before-edit rule is from earlier knowledge: UNKNOWN until checked).
- **Bunny:** `edit_file` fails when the snippet is missing or not unique (`workspace.js:171, 605`), which catches most stale edits; whether `write_file` can overwrite a file the model never read, or one changed since it was read, is **not visible in what I read: UNKNOWN**. Whether rewind covers files changed only by `run_command` is UNKNOWN.
- **Fix:** record the modified time on `read_file`; refuse `write_file` over an existing file not read in this chat, or changed since, with "Read it again first". Tell the person plainly in the rewind card which changes it cannot undo (same limit Claude states).

### 10. Stopping for permission: parity, one wording gap (LOW)
- Bunny's "never stop to ask permission for work already asked" (`app.js:3045`) matches Claude's "do the task". Bunny's deny path tells the model to find another way (`app.js:3025`). Gap: standing boundaries said in chat survive only in the conversation (see gap 5), and the wording the model gets when the person clicks No: UNKNOWN (not found in what I read).

## Suggested order for 0.1.19
1. Gap 1 (verify before done) and 5 (summary keeps the work), together: they decide whether a long job can be trusted.
2. Gap 4 (errors with hints; change course before asking) and 2 (no English-regex "done" test).
3. Gap 3 (task states), 6 (plain-words stop cards), 7 (plan interview), 8 (Changed / Checked / Left).
4. Gap 9 only after reading `write_file` and rewind (UNKNOWN today).
Each is LOW to MEDIUM risk (prompt, loop nudges, result text; none touches permissions, keys or network). Nudge changes live in the reply loop (`app.js:4835-4855`), so they are one review area. Any change to how permissions work stays HIGH and is not proposed here.

## UNKNOWN / not done
Claude desktop chat app's own prompt rules; Claude Code's task-list and question tool fields and limits; read-before-edit rule; Bunny's `write_file` and rewind coverage of command changes; the wording the model gets after the person denies a prompt; whether Bunny's tests already cover non-English closing messages. No code was run.
