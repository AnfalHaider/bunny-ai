# Security review: model-eval with the request guard on, at 4d17afaa

Date: 2026-12-22. Reviewer: Security. Asked by Builder B, on `claude/eval-guard-0120`.

**Rating: LOW to MEDIUM.** This is a developer script, not the shipped app. It turns a security control back on.

**Verdict: PASS.**

Scope: `git diff 7899e539...4d17afaa`. The script changes are in `scripts/model-eval/cli.mjs` and `lib.mjs`, with a test. The branch also carries Design's model-line change (99c10230, which I signed separately).

**What I checked:**
- **The request guard is on.**
  - `createApp` gets an `apiToken` from `requestGuard.makeToken()`, and the script no longer passes `localGuard: false`.
  - Every call (connect, chat, question, permission and capability answers) sends `x-bunny-token`.
  - `git grep localGuard` finds `localGuard: false` only under `test/` (`api`, `helpers`, `plugin-uninstall`, `remote-stay`), which the gate's "request guard stays on" step (`src`, `electron`, `scripts`, `e2e`) allows.
  - The token is created in this process and never printed or written to disk.
- **The key.**
  - It comes only from `BUNNY_EVAL_KEY`. A key-like command-line argument is refused.
  - It goes only to the in-memory secret store of an invented temp profile.
- **Confinement**, unchanged from 7899e539: `confineCommands: 'always'`, Windows only, and a "Couldn't confine" card is answered No and recorded as a hard stop.
- **Tests.** I ran `node --test test/model-eval-0120.test.js test/request-guard.test.js` at 4d17afaa: 39/39 pass. They include "the guard stays on for model-eval" and "localGuard:false appears only under test/".
