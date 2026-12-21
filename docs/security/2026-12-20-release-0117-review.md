# Security release review: v0.1.17 at 9ecc2561

Date: 2026-12-20. Reviewer: Security. Asked by the Chief of Staff. Verdict: **PASS**.

Scope: `origin/main` (a7dbbca2) to `claude/v0117-integration` 9ecc2561. This was a read-only check; I ran no tests. The gate ran on 1b17b60c and passed 13/13.

## The head

- 1b17b60c is an ancestor of 9ecc2561.
- `git diff --stat 1b17b60c 9ecc2561` shows only `README.md`, 1 line. So the gated tree and the release tree differ only in docs.

## Piece sign-offs (Security, all PASS, each signed sha an ancestor of 9ecc2561)

| Piece | Signed sha | Sign-off commit |
|---|---|---|
| v0117-resilience | 7336088a | a7827c25 |
| v0117-w1-blocklist | adedcbc2 | 98bb0898 |
| v0117-w2-schedules | 54f24e4c | dee4f32f |
| v0117-w3-stop | 4e44dd0e | cf981f6a |
| v0117-w4-windowonly | cdec3061 | a2cb8616 |
| v0117-w5-remove | 2f20ba11 | e6a3318b |
| v0117-deps | 397a60e7 | 2e14aefa |
| v0117-la3-cards | d5260ff4 | 8af27845 |

## Every code commit in the range

I matched every commit that touches anything outside `docs/` and `*.md` to a piece:

- **W1 to W5:** adedcbc2, 54f24e4c, 4e44dd0e, cdec3061, e8c40e91. W5's pictures-only follow-up 2f20ba11 is docs-only, so it isn't on the code list.
- **Resilience:** 75f345e4, d69c0c1b, 7336088a.
- **Deps:** 09a8138d, 5cc7ab93, bfd7c9d5, 397a60e7.
- **LA-3:** d5260ff4.
- **Other commits:**
  - 78616d5c (the model chip e2e wait) changes tests only, so it needs no Security sign-off.
  - 28460838 changes only the `version` field, 0.1.16 to 0.1.17, in `package.json` and `package-lock.json`.

### Two commits that are in no v0.1.17 piece

The resilience branch was cut from 7d29df2a, so two LOCAL-MODELS commits from 2026-11-27 came in under it. They are not on `main` (`git cherry` shows them as new), and they are not under any of my v0116-local-models signed shas. I reviewed them here:

- **c958d406 (QA OBS-4)**
  - *UI:* a "Choosing and checking the folder…" status line while the folder dialog runs.
  - *`localFolderRules.js`:* `windowsKnownFolders()` saves its answer for ten minutes, and only when it got a Desktop or Downloads path.
  - *Security effect:* LF-23 uses that answer to refuse model folders inside Desktop or Downloads. If someone moves Desktop or Downloads in Windows and then adds a folder inside the new place within ten minutes, Bunny may not refuse it. Even then, `<home>\Desktop` and `<home>\Downloads` are always refused, and every other folder rule still runs.

    This rule protects the person from a mistake. It is not a trust boundary, and the window is short, so I am not blocking on it. It is noted for v0.1.18: clear the saved answer when a folder dialog opens.
- **7d29df2a (Design)**
  - *UI only:* a new pick clears the old refusal and shows its own result.
  - *Security effect:* the folder name is written with `textContent`, not HTML, so a folder name can't inject markup. Nothing changes on the server.

Both have no Security-relevant issue. They still need whatever other piece sign-offs the hook asks for; the Chief of Staff should check that.

## Merges

There are 12 merges in the range. `git show --cc` limited to code shows no hand-made changes in any of them; every one merged cleanly. The last, 1b17b60c, has the same code as d5260ff4.

## What changes for security in v0.1.17

These are the signed pieces:

- W1: the Auto judge's block line.
- W2: scheduled runs never wait for a card.
- W3: each background helper has its own stop.
- W4: one window-only list.
- W5: Smart works in trusted folders that aren't git.
- Resilience: retries.
- Deps: two dev-only overrides that clear 25 high and critical audit findings.
- LA-3: one split in the edit tool.

No permission control is removed.
