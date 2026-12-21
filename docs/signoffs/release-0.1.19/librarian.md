---
piece: release-0.1.19
role: librarian
sha: 4e1fa6d8
verdict: PASS
date: 2026-12-21
---

Notes checked against 4e1fa6d8 (code identical to bb83e5f5; only docs differ from gated 1af00d6f). Voice input: Groq then OpenAI (src/server/transcribe.js), hold-to-talk, discard on blur (src/ui/chat.js), mic only for own pages (electron/media-permission.js). Read-before-overwrite: src/server/workspace.js:547-551. Quick ask web-only and Ask in Bunny: electron/quick-ask/bar.js:133. Rules line: workRecord.js recognises only typed person turns and feeds the long-chat summary; the replaced notes line matches the wording given.
