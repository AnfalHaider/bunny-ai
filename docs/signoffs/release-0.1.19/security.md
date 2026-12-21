---
piece: release-0.1.19
role: security
sha: bb83e5f5
verdict: PASS
date: 2026-12-21
---

bb83e5f5 = 1af00d6f (integration-0119 Security PASS, commit b7251959; gate 13/13 there, including request guard on, dependency audits and a secret scan) plus a --no-ff merge of main 18f8b419, which adds only the v0.1.19 plan (+2: the owner's release word) and the release notes (+8: UI wording). git diff 1af00d6f bb83e5f5 shows those 2 docs files only, no code. HIGH items carry the owner's typed go on main: voice-input's media-permission rule (e529f77a, plan line 17) and engines-out-1. Every 0.1.19 piece has a Security PASS at the sha merged: polish, real-window-fixes, agent-like-claude, ux-audit, signin-once, voice-input, mask-paths, design-pass2, integration.
