---
piece: release-0.1.21
role: security
sha: b997110f
verdict: PASS
date: 2026-12-22
---

Release base, nothing blocks 0.1.21. Harness 254efd27..0223ca2b reviewed: tidy settles only line numbers in content and old/new text (never the path or a command) and runs before every check, the limit, the card and an Allow record, so what runs equals what the card showed; L4 can only withhold a capability card, and screen and action asks always get the card; repeated reads are kept per agent and the result only removes content; append_file N1 to N3 fixed. The merge only adds the L6 hunks signed at 9c4cabf4, and append_file is in the limit's WRITE_TOOLS. Non-blocking: the file wording fix waits for 0.1.22 (stricter until then); add AGENTS.md, CLAUDE.md, .npmrc and .envrc to allowKinds RUNS_LATER. 192/192 on 12 suites; the gate is for the release sha.
