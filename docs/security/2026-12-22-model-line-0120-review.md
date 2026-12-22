# Security review: model line (Design) at 99c10230

Date: 2026-12-22. Reviewer: Security. Asked by Builder, on `claude/model-line-0120`.

**Rating: LOW.** UI text and CSS only.

**Verdict: PASS.**

Scope: `git diff 7899e539...99c10230` touches 5 files, +28/−9:
- `src/ui/chat.js`
- `src/ui/app.css`
- `docs/design/bunny-app-bindings.css`
- `e2e/cards.spec.js`
- `test/piece-f-0120.test.js`

**What I checked:**
- **`chat.js`.** The Auto line and the model line now include the provider's name (from `state.models` or `state.providers`) and ", free". Both are rendered with `textContent`, so no markup is built from provider or model names. The Code-ready notices only change wording. Which models Auto may use is unchanged (`codeReadyOnly`).
- **The CSS and tests** change only colour and assertions.
- **The server and permission paths** are not touched.

**Tests.** I ran none, because the change is wording and styling only.
