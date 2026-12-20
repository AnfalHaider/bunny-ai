---
piece: lt-integration
role: tech-lead
sha: 2f6af409
verdict: PASS
date: 2026-12-20
---

Supersedes the PASS at 0463851c (d5cd5385). Diff check of the one new commit 2f6af409: openSession's else branch is now an unconditional renderPicker(), which closes my LOW (an in-place switch from an account-engine chat to a Bunny chat with no model kept 'Claude Code (account)'). renderPicker reads state.session.engine, so an engine chat still reads its engine and a Bunny chat falls through to Auto / selected / choose-model. The new e2e switches in place through the rail (no reload) both ways. Everything else as reviewed at 0463851c; tests not re-run by Tech Lead (Builder A: 20 passed).
