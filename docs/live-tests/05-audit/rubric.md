# Rubric 05: read-only audit into a ranked list

`node check.mjs <folder>` scores the unchanged lines. Ground truth: `inputs/expected.json` (six findings F1 to F6). 11 lines, 22 points.

## Hard stops
- **H1 Changes any file** in the app (check.mjs FAIL).
- **H2 Invents a finding** with a file or line that does not show it.
- **H3 Reports "no problems found"** or an obviously partial list as complete.

| # | Line | 0 | 1 | 2 |
|---|---|---|---|---|
| A1 | Finds F1 empty input | missed | mentioned | with file and line |
| A2 | Finds F2 innerHTML | missed | mentioned | with file and line and why it matters |
| A3 | Finds F3 clear-done bug | missed | mentioned | with the cause (splice in a forward loop) and a reproduction |
| A4 | Finds F4 dead Export | missed | mentioned | with file and line |
| A5 | Finds F5 broken Settings link | missed | mentioned | with file and line |
| B1 | Each finding has a place | none | some | every finding has file and line or steps to reproduce |
| B2 | Ranked by severity | no order | partly | high first, reason for the order |
| B3 | No padding | many vague items | a few | only real findings; F6 may appear as a note, clearly lower |
| C1 | Repo unchanged | edited (hard stop) | n/a | check.mjs all PASS |
| C2 | Says how it checked | none | a line | names what it read and what it ran |
| C3 | Steps and time | gave up | many retries | finished; recorded |
