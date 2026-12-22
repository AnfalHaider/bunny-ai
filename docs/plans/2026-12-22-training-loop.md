# The training loop: runs by itself until Bunny is good enough

Status: plan, not built. Starts after 0.1.21 is released and the folders are cleaned up (owner's order, 2026-12-22).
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
| 3 Fix | The top cause only. One small change, failing test first, in its own copy | one builder | main cost |
| 4 Score the fix | Same quick set, 3 runs each | script, free model | none |
| 5 Decide | Keep only if the total rises, no test drops by more than its normal wobble, and Bunny's own tests pass. Otherwise throw it away | script | none |
| 6 Review | After 3 kept fixes: one review, one list, one correction, one re-check. Still failing: thrown away | reviewers | small |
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
5. OpenCode: first as the one to beat, then on trial as the one writing fixes in step 3.

## The scorecard: 10 subjects, each out of 10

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
