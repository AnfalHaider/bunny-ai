---
piece: release-0.1.21
role: security
sha: 6eb36eb2
verdict: PASS
date: 2026-12-22
---

Supersedes d758d113. 6eb36eb2 adds the summary fix: a summary is only an unbroken run of label lines, so a warning, prose, a fence, Bunny's left-alone line and tool refusals cannot be cut; an earlier Left goes only when it is empty or repeated in the last Left; only a real not-sure answer counts as asked. Non-blocking for 0.1.22: an earlier Not checked line is still dropped (as at d758d113). 100/100 on 6 suites.
