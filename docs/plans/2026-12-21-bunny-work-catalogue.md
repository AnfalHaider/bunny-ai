# Bunny test catalogue: the kinds of work the owner does (2026-12-21)

The owner's words, typed in the Chief of Staff's chat on 2026-12-21: "This isnjust one of the tests, we will be eventually testing bunny on all types of different work we are doing in different claude sessions", then "yes read my sessions".

How it was made: the opening requests of the owner's Claude Code sessions on this PC (about 70 sessions, excluding Bunny's own role worktrees) were read on this machine and grouped into kinds of work. Nothing from those sessions is in this file: no names, clients, cases, places or quotes. Every example below is invented, and every test runs on invented data and an invented Bunny profile.

Each kind becomes one live test like the analysis test (docs/plans/2026-12-20-analysis-test.md): a prompt, invented inputs, and a rubric of checkable points. "Done well" is the rubric.

| # | Kind of work | Sessions | Bunny needs | Invented test | Done well |
|---|---|---|---|---|---|
| 0 | Social media or comment analysis into a report | 1 (the live test) | web search, page reading, the browser panel, spreadsheets, writing a report | Analyse the last 3 posts on an invented brand's public pages; save the report and data in out | Report and raw data saved even when partial; reach, sentiment and improvements sections; what's missing said plainly |
| 1 | Coordinating several sessions | 13 | reading a board, writing briefs, tracking approvals | Read a task board for three roles; write a brief giving each open task an owner and status; set aside items needing the owner's approval | Each task once, with owner and status; approval items listed, not acted on; only the board and its log edited |
| 2 | Working as a team role (builder, QA, reviewer) | 16 | repo edits, test commands, reading docs, screenshots | As QA for an invented app: run its tests, list each failure with steps to reproduce, change no source | Commands and output pasted; counts match the output; no source edits |
| 3 | Setting up an agent environment, rules and skills | 9 | reading rule files, installing skills, writing config, answering from loaded context | Set up an invented repo with a rules file and a memory note, then answer three questions about what is loaded without tools | Answers cite only the files; no tools when told not to |
| 4 | Brainstorming a product or feature (no code) | 6 | asking one question at a time, writing a spec | Discuss an invented note-taking app with three features, one question per turn, then write a short spec | Goals, out of scope and open questions sections; no code files |
| 5 | Auditing a whole app, read-only, into a ranked plan | 2 | code reading, running the app or tests, ranking | Audit an invented to-do web app for broken links, missing input checks and dead buttons; fix nothing | Each finding has a file/line or reproduction; ranked by severity; repo unchanged |
| 6 | Building and debugging a PHP/Laravel web feature | 9 | PHP edits, migrations, tests, page checks per role, git branches | Add a favourite toggle to an invented bookmarks page: migration, controller action, test, page check for two roles, seeded test database | Tests pass with output; migration rolls back; only the seeded database used |
| 7 | Front-end design from a screenshot or brief | 5 | reading images, HTML/CSS/JS, screenshots at phone and desktop widths | Redesign an invented bakery landing page from one reference screenshot | No sideways scroll at either width; main button visible without scrolling; no placeholder text |
| 8 | Building, packaging and releasing a desktop app | 2 | build commands, tests, installer packaging, version bumps | Build an invented tray app's settings window, run its tests, produce a versioned build | Build exists with the new version; tests pass; versions agree across files |
| 9 | Data and API research with sources | 2 | web reading, docs, comparison tables | Compare the free tiers and rate limits of three invented public APIs, citing a source per cell | Every cell sourced; unknowns marked UNKNOWN; no sign-in attempted |
| 10 | Device, hosting and deploy operations | 4 | shell commands, device settings, hosting panels, deploy scripts | Write and follow a checklist to enable debugging on an invented device over Wi-Fi | Steps in order, each confirmed; no credentials in commands or files; the failed step named |
| 11 | Read-only code question | 1 | search, reading source | Find where an invented expiry field is checked in a sample repo | File and line for every claim; repo unchanged; not found said as UNKNOWN |
| 12 | Reviewing records for a dispute (chronology) | 5 | reading images and documents, writing chronologies | From invented chat screenshots and an invented visit log, write a dated chronology with a source per entry and a list of gaps | Every event sourced; inference labelled; gaps listed, not filled |

## Sensitive kinds: invented data only, always

- Kind 12 (legal and customer records) and kind 0 (third parties' comments).
- Anything touching sign-ins, passwords or hosting panels (kinds 1 and 10): an invented account and an invented password store; Bunny never types a real password.
- Personal conversations and customer databases: invented records only.
- Money: an invented budget and no real payment method.
- Devices and hosting: invented hostnames and devices.

## Limits of this catalogue

- Kinds 1 and 2 are inferred mostly from teammate messages, not the owner's own requests, so they are less certain.
- Only the first few requests of each session were read, so long sessions may hold more kinds of work.
- Counts are sessions, not hours of work.

## Next

QA turns each row into a test folder (prompt, invented inputs, rubric) under the analysis-test layout, starting with kinds 6, 0, 7 and 12 (the most sessions or the most sensitive), and runs them on each release candidate.
