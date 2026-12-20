# Security review: LT-1 (RemoteTrigger) at cd2b7b1d

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Verdict: **PASS**.

Scope: one commit, cd2b7b1d, on 9ecc2561. I read `git diff 9ecc2561 cd2b7b1d`, which touches `src/server/engines/claude-code.js` and `test/engine-claude-args.test.js`. It was a read-only review; I ran no tests. Builder reports 343/343 passing across `engine*` and `guard*`.

## Is anything loosened? No.

- **`DISALLOWED_TOOLS` gains `RemoteTrigger`.** It is passed to `--disallowedTools` in both modes (line 106). This only adds a block.

  RemoteTrigger starts remote runs outside Bunny's permission cards, so turning it off is the right call. Adding it to the allowed list would have been wrong.
- **`EXPECTED_TOOLS` is not touched.** The init check still uses the same logic:
  - an init with no tool list stops the run;
  - any listed tool outside the pin's expected set (other than `mcp__bunny*`) stops the run;
  - restricted mode still stops on Bash, PowerShell or WebFetch.
- **The new test** proves two things:
  1. if init still lists RemoteTrigger after the block, the run still stops;
  2. the expected list on its own passes.

  So if `--disallowedTools` turns out not to remove RemoteTrigger on a signed-in 2.1.311, the result is a safe stop, not a silent allow.

## The new message

The message gains one sentence: "To carry on now, switch this chat's engine to Bunny (the engine chip under the message box); then tell whoever looks after Bunny which tool it was."

- It names only the tools Claude Code listed itself, at most 3, which the old message already showed. It adds no path, account, token or setting.
- Switching to the Bunny engine moves the chat onto Bunny's own tools and permission cards. That is not a way around a control.

## Should we add guessed tool names? No (I agree with Builder)

- The strict init check is the real control. Any new or renamed tool already stops the run safely, so a guessed name gives no extra protection.
- A guessed name widens what the code claims to know without proof.
- Each new `DISALLOWED_TOOLS` entry should come from an init list someone actually observed. That is how RemoteTrigger was found.

What is still UNKNOWN is the full tool list a signed-in 2.1.311 shows. The cheapest way to learn it is from the next stopped run's message. The message shows only 3 names, so Builder could log the whole extra list on the server side; that would be a v0.1.18 improvement.

The tool list contains no secrets. But reading it from a signed-in run uses the owner's own account, so the owner, not a helper session, should capture it.
