# Security review: mask-paths-0119 at 9aae940f

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder E, from Tech Lead's LOW finding.

**Scope.** One commit on cd50b097: `src/ui/mask-secrets.js` (+4 −4) and its test (+8).

**Rating: LOW.** It's a display-only change to the connector dialog.

**Verdict: PASS.**

## What changed

- **Masking a value after a secret flag.** It's now masked unless:
  - it starts with `-` or `@`; or
  - it starts like a path: `C:\` or `C:/`, `.`, `/` or `\`.

  A `/` in the middle no longer counts as a path, so a base64 token like `sk-ab/cdef123456` is masked.
- **`KEY=value` arguments follow the same rule,** so `TOKEN=./t.txt` is now shown. Environment lines are unchanged: a secret-named setting is always masked.

## What matters for security

The point of the dialog is that the person sees *which program runs*. That still holds:
- `--no-auth`, `--keyboard` and other non-secret flags are never treated as secret, so their next argument is shown;
- a value starting with `-` or `@` (another flag, a scoped package) is shown;
- a path is shown.

What's hidden is only the value of a real secret flag (`--api-key`, `--token`, …). Most command-line tools read that value as the flag's own.

I ran `shownCommand` at 9aae940f:

```
npx -y --no-auth @someone/server-x
npx srv --api-key ••••3456 TOKEN=./t.txt API_KEY=••••ef99
npx --token ••••repo --api-key C:\keys\k.txt
```

## Notes (not blocking)

- **N1: some values after a real secret flag are still masked.** `github:user/repo`, `https://…` and a plain `user/repo` straight after a real secret flag are masked. This is the same residual as `--api-key evilpkg`. Showing values that contain `://` or begin with a word and a colon (`github:`, `git+https:`, `file:`) would narrow it. I asked for this after this commit was made.
- **N2: a few tokens are now shown.** A token that happens to begin with `/`, `.` or `-` (base64 or base64url, roughly 1 in 64 for `/`) is now shown in full. That's acceptable: the masking only protects against someone glancing at the screen, and these values are the person's own, on their own screen.

## Checks

I ran `node --test test/ux-audit-0119.test.js` at 9aae940f: 9/9 pass, including the new mask-paths test.

## Re-check at 31af8c68 (supersedes 9aae940f): PASS

- **N1 is done.** A value that starts with a scheme of two or more characters and a colon is shown (`/^[A-Za-z][A-Za-z0-9+.-]+:/`: `github:`, `npm:`, `git+https://`, `https://`, `file:`). One-letter drives still go through the path rule.
- **I ran `shownCommand` at 31af8c68:**

  ```
  npx --token github:user/repo --api-key https://x/y.tgz --token admin:hunter2pass --api-key ••••1234 TOKEN=••••
  ```
- **N3 (new, not blocking).** The scheme rule also matches `user:password`-style values, so `--token admin:hunter2pass` is shown in full. That's display only, the person's own value on their own screen. It would be tighter to show a scheme only from a known list (`github`, `gitlab`, `bitbucket`, `npm`, `git`, `git+https`, `git+ssh`, `http`, `https`, `file`) or when followed by `//`.
- **Tests.** I ran `node --test test/ux-audit-0119.test.js` at 31af8c68: 10/10 pass.

## Re-check at 95db308c, final (supersedes 31af8c68): PASS

- **N3 is fixed.** Only the named sources are shown: `github`, `gitlab`, `bitbucket`, `npm`, `git`, `git+https`, `git+ssh`, `git+http`, `http`, `https`, `file`. Any other `word:value` is masked.
- **A source URL with a login has its password hidden** (`https://u:••••@x/y`), both after a secret flag and in `KEY=` form.
- **I ran `shownCommand` at 95db308c:**

  ```
  npx -y --no-auth @someone/server-x --token github:user/repo --token ••••pass --api-key https://u:••••@x/y.tgz --api-key ••••1234 TOKEN=file:./t
  ```
- **Tests.** I ran `node --test test/ux-audit-0119.test.js` at 95db308c: 10/10 pass.

## Re-check at ca7e399c, final (supersedes 95db308c): PASS

- **Tech Lead's nits.** Under a secret-named flag or KEY, a source URL's whole login is hidden (`https://••••@github.com/r`, for a token used as the user name). Anywhere else only a URL password is hidden (`git+https://u:••••@h/r`).
- **The program stays visible.** The host and path are always shown, and the login match stops at the first `/` or `@`.
- **I ran `shownCommand` at ca7e399c:**

  ```
  npx -y --no-auth @someone/server-x --token https://••••@github.com/r git+https://u:••••@h/r --token ••••pass --api-key ••••1234
  ```
- **Tests.** I ran `node --test test/ux-audit-0119.test.js` at ca7e399c: 11/11 pass.
