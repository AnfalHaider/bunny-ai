# Security review: plist override, gate fix and pictures at 1035db13

Date: 2026-12-22. Reviewer: Security. Asked by Builder, on `claude/gate-deps-pictures-0120`.

**Rating: MEDIUM** (a dependency change).

**Verdict: PASS.**

Scope: `git log 4d17afaa..1035db13` has three commits:

- **e48f6f24, the gate fix.** `e2e/deferred-tools.spec.js` adds the required `title` to a `run_subagent` call. Test only.
- **36ba0c91, the dependency.**
  - `package.json` overrides `plist` to `^5.0.1` for GHSA-rwwr-mcmf-whxp.
  - The lockfile resolves `plist` 5.2.2 and `@xmldom/xmldom` 0.9.12, and removes `base64-js`. All three are `"dev": true` (electron-builder, build time only), not in the shipped app. All come from `registry.npmjs.org` with sha512 integrity.
  - Builder reports `npm audit --audit-level=high` clean, and that `npm run dist` builds the installer.
  - **Nit:** the other overrides are exact pins (`2.0.3`, `7.1.2`, `8.1.9`), but this one is a range. The lockfile pins 5.2.2 today; prefer `"plist": "5.2.2"` so a later `npm install` can't move it.
- **1035db13, the pictures.** 7 help PNGs redrawn. I looked at `keep-going.png` and `engines-moved-chat.png`: they show the invented profile (user "Sam", a `notes-app` folder, the offline Bunny Code model), with no real names, paths or keys.

**Tests.** I ran none: the build-time dependency is covered by the builder's dist build and audit, and the gate runs them.

## Re-check at 29f7a60c (supersedes 1035db13): PASS

`git diff 1035db13 29f7a60c` only bumps the version from 0.1.19 to 0.1.20 (`package.json` line 4, `package-lock.json` lines 3 and 9). Builder kept `plist` at `^5.0.1`, which the lockfile resolves to 5.2.2. The nit stands for 0.1.21 and is not blocking.

## Re-check at d7854663 (supersedes 29f7a60c): PASS

`git log 29f7a60c..d7854663` adds two commits:

- **523ac713:** `"plist": "5.2.2"`, an exact pin, which closes my nit. The lockfile is unchanged (it already locked 5.2.2).
- **d7854663:** the OM-1 test now expects `plist: '5.2.2'` among the overrides. Every override must be an exact version.

**This matters for 0.1.20.** OM-1 requires exact pins, so at 29f7a60c (the `^5.0.1` range) that test fails. The candidate has to move to d7854663, or later, for the gate to pass. Skip 523ac713 on its own: its OM-1 expectation isn't updated yet.

**Tests.** I ran `node --test --test-name-pattern="OM-1" test/office-make-security.test.js` at d7854663: 1/1 pass. OM-7 in the same file fails in my worktree, because `write-excel-file` isn't installed there. That's my environment, not this change, and the gate runs with the full install.
