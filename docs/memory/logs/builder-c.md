# Builder C - session log

Newest entry on top. Only this session writes this file.

## 2026-12-21 - Live-test audit: lt-c (E12, E1, E4, chips, Attach, chooser gate)

**Task from the Chief of Staff:** the owner's "Fix these first", then "check all other similar issues first"
(`docs/reviews/2026-12-21-live-test-similar-issues.md`). Built on `claude/lt-c`, one commit per item.

**What I built** (head `54ac3b99`; Tech Lead, Design and Security reviewed their parts)
- **E12:** every file and folder chooser opens at the last folder used for that chooser (first time Documents, never
  Downloads); the chat's own folder wins when it exists (`electron/start-folder.js`).
- **E1:** local servers get an assumed small window (8192, or the real figure from Ollama); history trims whole turns
  from the oldest, keeps the last user message and the current tool pair, and offers core tools only (blocker found by
  Tech Lead, fixed in `6769cfeb`).
- **E4:** a scheduled task that fails three runs in a row pauses itself and says why on the Automation page and in a
  notice; turning it on resets the count. The model side of that loop is Builder A's.
- **Chips:** suggested-question chips clear on a new chat and when a chat opens.
- **Attach and chooser gate:** the Attach button picks files in the desktop shell (at most 8, plain files, at most 30 MB,
  contents only, never a path); one chooser at a time per window; other senders refused.

**Evidence:** unit suites green (last full run 0 failed); `e2e/chips-new-chat` fails without the fix, `schedule-status`
4 of 4 at 390 and 1100 px, light and dark.

**What went wrong, mine:** my scripted edit left an extra `)` on three `local:*` handlers in `electron/main.js`, so the
file did not parse. No test caught it. Builder D fixed it (`7c96eaa6`); I added `test/electron-parses.test.js`
(`a7ca7718`), which runs `node --check` on every `.js`, `.cjs` and `.mjs` under `electron/` and `src/`, and shown to fail
on the broken file and pass on the fix. `claude/lt-c` itself still has the broken `main.js`; the fix lives on
`claude/lt-integration`.

**Lesson:** [L009](../lessons/L009-a-file-nobody-imports-needs-a-parse-check.md)
