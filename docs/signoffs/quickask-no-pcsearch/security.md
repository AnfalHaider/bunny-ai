---
piece: quickask-no-pcsearch
role: security
sha: b938b1fd
verdict: PASS
date: 2026-12-21
---

MEDIUM. The bar gets no PC tools and ignores pcSearch, force, pcLookupFirst and pcTerms; PC text is marked by a server-written flag, so a title cannot clear it; old chats are marked on load by the old rule; older bar chats holding PC text get no web look-ups. 48/48. N1: drop fromBar from the PC handlers' allowedSender
