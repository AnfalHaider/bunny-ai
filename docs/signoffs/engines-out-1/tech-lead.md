---
piece: engines-out-1
role: tech-lead
sha: 48379b3f
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at e18e0dc0 (753121c5). Delta e18e0dc0..48379b3f: engineLeftovers.js one line and tests only. N2: claudeSignOut runs claude.exe only when current.json holds a sha256 string that matches the file; the old store always wrote { version, sha256 } to current.json (store.js:5), so a real download still signs out, and a missing hash counts as failed (Delete anyway still deletes). N1: tests that a junction inside engines, and engines itself as a junction, are unlinked and the file outside survives. Everything in my e18e0dc0 note stands. Tests not run by Tech Lead.
