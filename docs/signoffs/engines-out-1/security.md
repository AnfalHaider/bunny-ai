---
piece: engines-out-1
role: security
sha: 8f3cfec7
verdict: PASS
date: 2026-12-21
---

HIGH (owner's go relayed). No engine code or start path is left: engine field dropped on chat writes, saved chats moved to Bunny, device writes refused. Clean-up is window-only with confirm, deletes only data/engines and does not follow links or junctions (read, not run). A device may read the list. 103/103. N1: add a junction test; N2: require the hash before sign-out
