---
piece: v0117-w4-windowonly
role: security
sha: cdec3061
verdict: PASS
date: 2026-12-09
---

W4: the window-only list moved unchanged to src/shared/windowOnly.js; the server, Electron's secure:write and the pages use that one module; only that exact path is served; device refusals unchanged; 265 related tests pass in an invented profile; the real-window walk is run by the gate
