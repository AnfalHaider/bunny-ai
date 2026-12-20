---
piece: release-0.1.17
role: design
sha: 9ecc2561
verdict: PASS
date: 2026-12-20
---

Checked on 9ecc2561 against what I approved. Diff since 0.1.16 (97e3eb29) in src/ui and README is words only: Smart no longer says git folder (mode menu, chip tip, Settings Permissions, trust card, Trusted folders line), plus Local models busy and result lines in local-places.js. Browser walk of 0.1.17 on an invented profile (fake upstream and fake local), 390 and 1100 px, light and dark: mode menu and Settings, no overflow, no script errors, new Smart words showing. The two regenerated help pictures (folder-trust, permission-rules) show the new words and no other change. Not checked: the Local models busy and result lines rendered (they need the native folder dialog), the real Electron window, the trust card live. The 0.1.16 LOW (no message after a refused folder, then Documents) should be fixed by the new pick-clears-old-message code; not seen rendered. NOTE: help pictures still show Allow for this chat; wave 2 changes that, not this release.
