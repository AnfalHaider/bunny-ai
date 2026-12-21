---
piece: ux-audit-0119
role: security
sha: 4c401622
verdict: FAIL
date: 2026-12-21
---

Supersedes fbda2391. F1: maskedArgs masks the argument after any flag containing key/token/auth (--no-auth, --keyboard), so the package that runs can be shown as dots. Match only flags and names that end with a secret word, and never mask a package or path. 7/7
