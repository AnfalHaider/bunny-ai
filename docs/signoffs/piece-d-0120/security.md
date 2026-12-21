---
piece: piece-d-0120
role: security
sha: 7f7a06df
verdict: PASS
date: 2026-12-21
---

Supersedes 30b29652. Confine preflight decides on rights only; that changes when the offer shows, not a control. The Plan-mode clear in decide never runs in the app (decide runs only in Auto), so the wiring must call forgetChat on the change to Plan and on a chat delete, along with C3. 26/26
