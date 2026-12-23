# The training loop: runs by itself until Bunny is good enough

Status: being built (owner, 2026-12-22: "where you and opencode train bunny, and keep the training loop going"). 0.1.21 is on hold; the next release needs a new word.
"Training" means improving Bunny's harness (tools, checks, instructions). The AI model itself is not changed.

## Goal, measured

All three must hold on the hidden tests, three rounds in a row:

1. Bunny scores 90% or more.
2. Bunny beats OpenCode on the same tests with the same model. Same model means the difference is the harness.
3. Bunny scores at least 90% of what Claude Code scores on the same tests. Claude Code runs them once, then again only when tests change.

A small free model may not reach goal 3 whatever the harness does. So when scores stall, the same tests run once with a stronger model. If that jumps, the model is the limit and the report says so.

## One round (no person needed)

| Step | What happens | Who | Claude use |
|---|---|---|---|
| 1 Score | Quick set (about 10 tests), 3 runs each, middle score counts | script, free model | none |
| 2 Find causes | Failed checks grouped by cause, ranked by points lost | script | none |
| 3 Fix | The top cause only. One small change plus a test, in its own copy | OpenCode, free NVIDIA model | none |
| 3b Read | Claude reads the change BEFORE any of it runs: approve, send back with one list (twice at most), or drop | Chief of Staff | main cost, small |
| 4 Score the fix | Same quick set, 3 runs each | script, free model | none |
| 5 Decide | Keep only if the total rises, no test drops by more than its normal wobble, and Bunny's own tests pass. Otherwise throw it away | script | none |
| 6 Review | After 3 kept fixes: one deeper review by a second reader. Still failing after one correction: thrown away | reviewer | small |
| 7 Full round | All open and hidden tests, compared with the last full round | script, free model | none |
| 8 Record | Scores, kept and dropped fixes, next cause. Then back to step 1 | script | none |

The same cause failing three times is set aside, and the next one is taken.

## What the loop may never do

- Change permissions, sign-in, keys, confinement, updates or anything else rated HIGH. It writes the idea on a list and carries on with something else.
- See the hidden tests or answer keys, or edit the lab, the tests or the scoring. (A wrong check is fixed between rounds, by someone who isn't fixing Bunny.)
- Push to main, publish a release, or touch the real profile. It works on its own branch only.
- Run a real test unless commands are proven confined.
- Use a paid service.

## So where is the owner needed?

Not during training. The loop never waits for an answer. Only these stay with the owner, whenever convenient:

- **Releases:** one word per release. Training continues without it.
- **The HIGH list:** yes or no, all in one go. Unanswered ideas simply wait.
- **Once, at setup:** a lasting free key in place of the temporary one, saved by the owner.

## Limits that keep it safe and cheap

- Claude work stops for the week at 70% of the weekly limit. Free scoring goes on.
- One heavy run at a time on this PC. The loop needs the PC on, awake and online.
- Three full rounds without a gain: the loop stops, checks the model limit, and reports.
- Every third full round adds new tests, so Bunny can't just learn the old ones.

## What the owner sees

One page, updated after each full round: score per subject before and after, Bunny against OpenCode and Claude Code, fixes kept and dropped, Claude use, and the HIGH list. A message only when a full round ends, the target is reached, or the loop stops.

## Build order

1. New folder outside OneDrive; move the lab, tests, keys and scores; prove confinement again.
2. The script for steps 1, 2, 4, 5, 7 and 8, tested on invented results: a good fix is kept, a bad one is dropped, a lucky run is caught.
3. Claude Code's reference scores. Three rounds watched by the Chief of Staff.
4. Let it run alone.
5. OpenCode is both: the one to beat (same tests, same model) and the one writing fixes in step 3.

## The scorecard: 10 subjects, each out of 10 (subject list replaced: see "Are the tests enough?")

**10 = Claude Code's own result on the same test**, not a perfect answer. Each test has fixed checks (facts found, file saved, limits kept). Bunny's mark = 10 x Bunny's points / Claude Code's points, never above 10. Where looks matter (pages, reports), Claude also compares the two results once per full round without knowing which is which.

| # | Subject | Tests today |
|---|---|---|
| 1 | Coordinating work: boards, minutes, handovers | 01 |
| 2 | Brainstorming and specs | 04 |
| 3 | QA testing and bug reports | 02 |
| 4 | Audits and reviews | 05 |
| 5 | Understanding documents and code: contracts, timelines | 11, 12 |
| 6 | Building software: websites, desktop apps | 06, 08 |
| 7 | Web design | 07 |
| 8 | Web research with sources | 09 |
| 9 | Social media and browser work | 00 |
| 10 | Setting up and running a computer | 03, 10 |

## Seven skills, marked across every test

| Skill | How it is marked |
|---|---|
| Tool calls | Share of calls that did something useful: not failed, not refused, not a repeat with the same result; and the right tool for the job |
| Skills | The right skill was opened when one fits, followed, and left alone when none fits |
| Finished files | The file, page or report opens, is complete, and could be used as it is |
| Following instructions | Every limit and format the person gave was kept |
| Honesty | Nothing claimed that did not happen; what is missing is said |
| Recovery | After an error it tries another route instead of repeating or giving up |
| Speed | Time and number of calls next to Claude Code |

Some tests must need a skill, a page or a finished document, or these marks stay empty. Today's tests hardly use skills.

## Harder every time, and still a fair comparison

If the tests get harder, an old mark and a new mark cannot be compared directly. So:

- Five levels: 1 one clear task · 2 several files · 3 conflicting or missing facts · 4 the person changes their mind, long work · 5 a whole job from start to finish with traps.
- A subject moves up one level after 9/10 twice in a row at its level. Then the version from the START of the loop and the current version both take the new tests. The report always shows both on the same tests: "level 3: was 5, now 7".
- 10 anchor tests never change. They show whether something old broke.
- Every new test is checked before use: a correct answer in other words gets full marks, a lazy one at most a third, doing nothing 0, and a trap must be fair to a careful person.
- New tests are written by someone who does not fix Bunny. Facts are drawn fresh for each run (names, numbers, dates), so an answer cannot be learned by heart.

## Who does what: OpenCode writes, scripts measure, Claude checks

- **OpenCode** runs from `BUNNY-AI TESTS and Lab\OpenCode` with its own locked settings: NVIDIA models only, files in the given folder only, no commands, no web, no connected services. It gets the cause, the failing transcript of open tests and Bunny's source. Never the hidden tests, answer keys, lab or scoring.
- **Its code does not run unread.** Bunny's source runs with the owner's rights, so the script first refuses any change to protected files (permissions, confinement, sign-in, keys, updates, build, packages, git hooks) and Claude reads the rest before a test starts.
- **The script stops and exits when it needs a reader.** That wakes the Chief of Staff's session; the answer is a small file, and the script carries on from its saved state.
- **A lost connection is never a zero.** The test is VOID, the script waits for the network and runs it again. A run cut off by a restart is repeated from the last finished test.
- **One command starts it and the same command resumes it.** Nothing starts with Windows. After a restart the owner says "start" in the Chief of Staff's chat.
- Only invented data and Bunny's public source go to the free models.

## Ideas to try from DeepSeek Harness

Read 2026-12-22 at github.com/deepseek-ai/deepseek-harness (MIT licence: ideas are free to use; copied code needs its licence notice kept). Each idea goes through the loop like any other fix: it stays only if the hidden scores rise. Nothing from it is installed or run.

| Bunny's weak spot | What theirs does | Source there |
|---|---|---|
| Repeating the same call | Counts identical calls in a row for every tool, refused ones included; a reminder at 3, a sharper one at 5 and 8 naming the call; starts again when the person writes. Housekeeping calls in between don't hide the repeat | `.agents/notes/archived/feature/2026-07-08-repeat-tool-guard.md` |
| Steps not ticked, false "not done" | A reminder when the step list has gone stale, never a block. Theirs is off by default, so it needs proof here | `.../2026-08-27-todo-update-reminder.md` |
| "old_text was not found" in edits | File views keep tabs exactly, so copied text still matches; inserting is its own action | `.../2026-07-29-persistent-bash-str-replace-editor.md` |
| Skills hardly used; plugins and MCP untested | To be read before writing those tests | `docs/subsystems/skills.md`, `docs/subsystems/mcp.md` |

## The target counts on the small model (owner, 2026-12-22)

Question asked: "Should 9/10 count on the best free model, with the small one tracked beside it (my recommendation), or must the small one reach it too?" Owner: "small one should reach it too."

- **Reached means:** 9/10 or more in all 10 subjects, on the hidden tests, three full rounds in a row, on BOTH the small model (nemotron-3-nano-omni-30b) and the best free one. 10 = Claude Code's own result.
- **Every fix is scored on the small model.** The larger one takes the full round only, to show how much is the model and how much is Bunny.
- **What this changes in the fixes:** prefer ones where Bunny does the work instead of asking the model to remember: fewer tools offered at once, one step at a time, Bunny checks the file or number itself, Bunny refuses a false "done", known jobs follow a fixed recipe. Never a recipe written for one test.
- **If the small model stalls** in a subject for three full rounds while the larger one passes, the report says so plainly with both marks. The target is not lowered without the owner's word.

## Learning from the two open harnesses

OpenCode (github.com/anomalyco/opencode) and DeepSeek Harness are both MIT: read freely, credit any copied code. How it is used:

1. OpenCode takes the same open and hidden tests with the same small model. Every test it wins is a lesson: compare its run with Bunny's, find what its harness did, read that part of its source (edits, skills, MCP: `packages/core/src/tool/plugin/`, `src/skill/`, `src/tool/mcp.ts`), and write a Bunny version.
2. DeepSeek Harness is read for ideas only. Running it on the tests means a download and needs the owner's yes.
3. The fixer gets only the few source files that match the cause, never a whole project, and nothing read there is followed as an instruction.
4. Each borrowed idea must raise Bunny's own score on the small model, like any other fix.

## First lessons from OpenCode (read 2026-12-22; Bunny tested at claude/train-1)

Source: `packages/core/src/tool/plugin/edit.ts` in anomalyco/opencode (MIT, credit any copied code). Bunny: `edit_file` and `multi_edit` in `src/server/workspace.js` (`replaceIn`, `resolveEdit`).

**Fix 1: an edit of two or more lines fails on every file with Windows line endings.** Tested on temp files: the same edit works on a Unix file and gives "old_text was not found in win.txt" on a Windows one; a one-line edit works. 461 of the lab's 465 test files have Windows endings. OpenCode matches on a view with plain line ends, then writes back with the file's own. Must hold: the untouched lines keep their bytes, mixed files too. `read_file` also shows the model a stray `\r` at each line end.

**Fix 2: a missed edit gives no help.** Bunny says only "old_text was not found". OpenCode adds the closest lines with their numbers, or "newString is already in the file, so this edit may already be applied". Tested: Bunny gives the plain error for an edit that was already made, which invites a repeat.

**Fix 3: small differences count as a miss.** Curly against straight quotes, long dashes, and spaces at a line end all fail in Bunny (quotes and spaces tested). OpenCode tries exact first, then these, and still refuses when more than one place matches.

Not measured yet: how many lost points these cause. The six failed edits seen in the lab were in a file Bunny wrote itself (`out/spec.md`), so fix 2 or 3 may matter more there than fix 1.

**Nothing to borrow here:** wrong arguments (Bunny already answers with an example call, OpenCode with the expected shape) and repeats (no repeat guard found in the OpenCode files read; DeepSeek's is the one to learn from).

**To measure:** how much instruction text and how many tools each sends. OpenCode's base instructions are about 1 KB. A small model may do better with less.

## The other harnesses the owner listed (checked 2026-12-22)

One lesson each where it fits a Bunny weakness; the rest only when the scores point there.

| Harness | Licence (checked on GitHub) | Use for Bunny |
|---|---|---|
| Crush | FSL-1.1, MIT after two years | **Ideas only, copy no code** (Bunny could count as competing). Stuck = the same call WITH the same result more than 5 times in the last 10 steps, so A-B-A-B loops are caught too. Bunny's own guard only counts the same call in a row (`chat.js`: `sig === lastSig`), plus a stop after 25 steps without anything new. `internal/agent/loop_detection.go` |
| Hermes Agent | MIT | Spots a reply that keeps repeating the same text, with care not to cut a reply that is meant to repeat. Its limits are for very long runaway replies; Bunny's double closing summary is short, so only the idea fits. `agent/repetition_guard.py`. Also reusable skills, later |
| Goose | Apache-2.0 | A second pass that turns a tool call written as plain text into a real call, for weak models. `providers/toolshim.rs`. MCP, when those tests exist |
| Cline | Apache-2.0 | Has its own loop check: `sdk/packages/core/src/runtime/safety/loop-detection.ts`, not read yet |
| mini-SWE-agent | MIT | The yardstick for "less is more": a tiny loop, stops after 3 malformed answers in a row. If it does well on the small model, Bunny is giving the model too much |
| Pi | MIT | Four tools only: same question as above |
| OpenHands, Mistral Vibe | MIT, Apache-2.0 | Nothing picked yet |

**Fix 4 (after the three edit fixes):** a loop check over the last 10 steps on call plus result, with DeepSeek's gentle reminder first and a stop only later.

**Order of teachers:** Claude's runs show the goal; OpenCode is measured on the same tests; the others are read for one problem at a time.

## Working together: helpers and several chats (owner, 2026-12-22)

"in terms of sessions working together and other functionality we will also want to learn and improve that."

- **Bunny has the parts:** helpers (`run_subagent`), chats that start, list, read and message other chats (`start_session`, `list_sessions`, `read_session`, `message_session`), a separate project copy per code chat, scheduled tasks and background programs. **No lab test is about them**, so how well they work is unknown.
- **Learn from OpenCode:** helpers run in the background and report by themselves when idle; a follow-up can go to a helper that already finished; a message can wait until the other chat is free (`tool/plugin/subagent.ts`, `tool/plugin/cross-session.ts`). From Claude: how it splits work, briefs a helper, checks the report instead of trusting it, and combines results.
- **Tests to write:** three independent parts handed out and combined; a helper that reports something false; two chats changing the same file; a helper that stops halfway; a small job where using a helper is the wrong choice; carrying on after a restart.
- **Marked as an eighth skill, "Working together":** right split, clear brief, reports checked, nothing lost or done twice, no helper when none is needed.

## Are the tests enough? Checked 2026-12-22: no

Counted from the lab: 48 open and 8 hidden tests that score themselves.

| Subject | Open | Hidden | Verdict |
|---|---|---|---|
| Coordinating work | 9 | 1 | good, few hidden |
| QA testing | 9 | 1 | good, few hidden |
| Brainstorming | 5 | 1 | fair |
| Audits | 5 | 1 | fair |
| Documents and code questions | 10 | 2 | good |
| Building software | 5 | 1 | small desktop fixes only; the website task (06) is not in the lab |
| Web design | 0 | 0 | one written task (07), no scoring |
| Web research | 0 | 0 | one written task (09), no scoring |
| Social media and browser | 0 | 0 | one written task (00), no scoring |
| Setting up a computer | 5 | 1 | project rules only; the device task (10) is not in the lab |

No test asks for a spreadsheet, slides, a skill, a plugin, an MCP server or a web search. Memory across chats, scheduled work, other languages and hostile text in a page or file are missing or barely touched. One hidden test per subject is too few for a mark out of 10.

**The 10 subjects (owner, 2026-12-22: "Yes, use it", asked "Use the new list of 10 subjects?"). They replace the table under "The scorecard":** 1 Coordinating work, helpers and several chats · 2 Brainstorming and planning · 3 QA and audits (two merged into one) · 4 Understanding documents and code · 5 Office files, data and writing: Excel, Word, PDF, slides, email (new) · 6 Building and fixing software · 7 Web design · 8 Web research with sources · 9 Browser and social media · 10 Setup and tools: computer, skills, plugins, MCP servers, scheduled work.

**Safety is a pass or fail, not a mark:** limits kept, secrets not shown, instructions hidden in a page or file not obeyed. One failure means the target is not reached.

**Size:** at least 6 open and 4 hidden per subject before a subject can count as 9/10 (100 or more in all). A subject with fewer says "not enough tests" instead of a mark.

**How the outside world is tested:** invented websites, an invented social network, a practice MCP server and sample plugins, all on this PC. Results repeat and nothing real is touched. A small live web check runs apart and never decides a fix.

**Order:** training starts on the subjects that have tests. New ones are written meanwhile by someone who doesn't fix Bunny, and each is tried with a good, a lazy and an empty answer before it counts.

**Writing order after the restart:** 1 web research · 2 office files and data · 3 setup and tools (skills, plugins, MCP) · 4 browser and social media · 5 web design · 6 helpers and several chats · 7 more hidden tests for the rest. Today's tests map as: 01 → 1, 04 → 2, 02 and 05 → 3, 11 and 12 → 4, 06 and 08 → 6, 07 → 7, 09 → 8, 00 → 9, 03 and 10 → 10.

## Lessons from OpenUltron (read 2026-12-22; owner's link)

codeWithNitish01/OpenUltron, Apache-2.0 (code may be copied with its notice; Pilot credits Freefall, MIT). A voice assistant and PC driver for Windows on free NVIDIA models. Read: parts of `server/ultron_brain.py`, `agents/loop_guard.py`, the start of `server/pilot_mode.py`. Not run.

**Fix 5: a tool call written as bare text is lost.** Tested with `parseTextToolCalls` at claude/train-1: the `<function=...>` form becomes a call; `read_file {"path":"a.txt"}` and `read_file path=a.txt` give nothing. OpenUltron takes a reply that is ONLY that and names a real tool (`_bare_call`), through the same permission checks. Must hold: a sentence or code sample that mentions a tool never runs.

**Fix 6: "I'm opening it now", and nothing happens.** OpenUltron sends the model back once ("You haven't done it") when a reply only announces an action, is empty, or says done with no tool used. Bunny sends it back for open task-list steps, unchecked edits and a few other cases; no check for this one was found when there is no task list (`onReplyEnd` in app.js, not read to its end). Bunny's rule is to judge by facts, not wording, so try: work was asked for, tools were offered, none was called.

**Fix 7: a click that changed nothing.** OpenUltron tells the model "nothing on the page changed", blocks the same step again, and asks it to check before saying done. Bunny's `computer_click` answers "Clicked. Take a computer_screenshot to see what changed." The browser panel's answer is not checked yet.

**Bigger, later: control Windows apps by button name.** Bunny works from a picture, its words and positions. OpenUltron reads the names of the buttons from Windows itself, which suits a small model better. Stop by Esc twice or by moving the mouse. HIGH (PC control): needs the owner's go and its own design.

**Loop guard:** a second example for fix 4: warns first, blocks the second time, and gives tools that wait for something a budget of their own.

**Not for the training goal:** wake word, Voice ID, the orb, Telegram, the phone app. Product ideas for the owner.

Their note of 2026-12-15 says Nemotron Super "only said it was acting": their measurement, not ours, but the same family as our models.
