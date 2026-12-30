---
piece: release-0.1.26
role: librarian
sha: 3e60728477c1790510cdc5b3ebb8656f787e1dab
verdict: PASS
date: 2026-12-30
---

# Librarian sign-off for 0.1.26 at 3e607284 (evidence, corrected)

Scope: docs, notices, licences, help text against the shipped help pictures. Verdict: PASS.
Supersedes the first evidence text for this sha, which wrongly said the README line 28 read v0.1.24 (I had read my own checkout, not this sha).

## What I read
- README: `git show 3e60728477c1790510cdc5b3ebb8656f787e1dab:README.md` (saved to the scratchpad). Line 28: "This describes v0.1.26, the current build." Correct for this version.
- Catalog: `git show 3e607284:src/providers/catalog.js`. Link logic: `git show 3e607284:src/ui/providers.html` line 166, a "Get a key" link only when the provider has a docsUrl, is an apiKey provider, and is not connected.
- Pictures at 3e607284 (docs/images/artifact.png, providers.png, permission-rules.png), viewed.
- Text diffs of the 18 changed files (none is a help text; README and docs/releases/v0.1.26-notes.md unchanged).

## Checked against the text at 3e607284
- Line 25 (artifact picture alt): matches the picture (Carrot Tasks beside the chat).
- Line 28: correct for 0.1.26 (no point).
- Line 238: "each with a **Get a key** link" for the providers listed, including OpenCode, GitHub Copilot and Ollama. The catalog gives those no Get a key link: opencode-console has no docsUrl; github-copilot is oauth; ollama is kind local. So the sentence is wrong for those three. The other listed providers with a docsUrl do have the link.
- Line 241 (providers picture alt): matches the picture (Nvidia Connect, OpenCode Go Sign in, OpenCode Console Connect).
- Line 260: README already describes Smart (a checking model, Settings → Permissions). The permission picture's Smart default is therefore documented. No gap.
- Lines 320-325: mode table (Manual, Accept edits, Auto, Plan) and the permission rules paragraph (Never wins, Plan is look-only, Try a command) match the permission picture and the in-app text at src/ui/settings.html:350.
- Line 328 (permission-rules picture alt): matches the picture (Never, Ask and Allow lists).

## Not blocking
- README line 238 is the only wrong help line found (the Get a key claim for OpenCode, GitHub Copilot and Ollama). Owner or Chief to decide whether to fix it in the README.

## Not done
- No tests, no gate run (reading only).
- The 18 changed files were checked through their diffs, not line by line in full.
