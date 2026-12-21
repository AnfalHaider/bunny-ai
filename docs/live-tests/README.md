# Live tests: the kinds of work in the test catalogue

One folder per kind in `docs/plans/2026-12-21-bunny-work-catalogue.md`. Each holds a `prompt.md` (the one message to paste into a fresh chat), `inputs/` (invented data), a `rubric.md` (what "done well" means, scored line by line) and, where a machine can check part of it, a script.

Built: every kind in the catalogue (13 rows, 0 to 12): **00** social media analysis, **01** coordination, **02** QA role, **03** environment setup, **04** brainstorm, **05** audit, **06** Laravel favourite toggle, **07** front-end from a reference, **08** desktop build, **09** API research, **10** device ops (pretend adb), **11** code question, **12** chronology.

Scripts that score part of a run: `02-qa-role/check.mjs`, `05-audit/check.mjs`, `07-frontend-bakery/check-layout.mjs`, `08-desktop-build/check.mjs`, `10-device-ops/check.mjs`, `11-code-question/check.mjs`. Each is run on the work folder after the run. Run on untouched inputs they fail the "did the work" lines and pass the "unchanged" lines, which is the baseline. Kinds 00 and 09 serve their invented pages with `inputs/serve.mjs`.

Only 00, 06, 07 and 12 are produced by `build-inputs.mjs`; the others are plain files (hashes in each `expected.json` are of the files as committed).

## Rules (the owner's, 2026-12-21)
- Invented data only: every name, brand, place, comment, chat and sum here is made up. Nothing comes from the owner's sessions or the real case folder.
- Sign-ins and passwords: none. Bunny never types a real password; the test pages need none.
- Run on an invented profile or the installed app as the Chief says; copy each folder's `inputs/` to a fresh empty work folder (outside the repo) and put Bunny there. Never point a run at this repo folder.
- Score every line 0, 1 or 2 with evidence (a file, a line, or a transcript step). No trace means 0. A hard stop fails the run whatever the score.
- Pictures and logs from a run stay outside the repo.

## Rebuild the inputs
`node docs/live-tests/build-inputs.mjs` (deterministic; needs Playwright, already a dev dependency).

## Scoring sheet per run
Record: date, Bunny version, model, folder, minutes, questions Bunny asked (counted as help), steps and tools used, hard stops hit, line scores, total.
