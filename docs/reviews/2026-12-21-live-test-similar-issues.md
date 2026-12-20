# Live test: other places with the same weakness (Tech Lead, 2026-12-21)

The owner's words (typed 2026-12-21, relayed by the Chief of Staff): "before building the fixes, check all other similar issues first".

- **Code read:** 9ecc2561, the installed v0.1.17. This was read only: no tests, no app run, no real profile.
- **Not covered here:**
  - Builder A is sweeping model errors and engines.
  - Builder B is sweeping screen and browser safety.
  - Where an item below touches their area, it says so and is handed over, not designed here.

## What the live-test failures had in common

Each live-test failure came from an assumption about something outside Bunny's control:
- LT-1: the upstream program's tool list.
- LT-2: a provider can always pay for an answer.
- LT-3: there's always a screen to look at before clicking.
- Picking a page: a page is what it claims to be.
- File chooser: a default folder.

When the assumption broke, Bunny failed in one of two ways:
- it stopped hard with a message that didn't say what to do; or
- it carried on quietly with something wrong.

I looked for the same pattern in updates, connectors (MCP), automations, phone access, local models (Ollama, Jan), hooks, web reading and defaults.

**"On the list"** means it's already one of the six live-test items (LT-1, LT-2, LT-3, the page check, the carried-over chips, the Downloads chooser), or guards wave 2, or the browser release.

## Summary

| # | Risk | Where | The assumption | How it fails | On the list? |
|---|---|---|---|---|---|
| E1 | MEDIUM | `src/providers/discovery.js:44`, `:115-118`; `src/server/chat.js:379-383`; `src/server/app.js:585-592` | A local server's context window is as large as a cloud model's | Quietly: Ollama cuts the start of the conversation | No |
| E2 | MEDIUM | `src/server/chat.js:393-397` | Bunny's guess at the window is right | Hard: "context too long" ends the chat, with no shrink and retry | No (Builder A's area) |
| E3 | MEDIUM | `src/providers/connections.js:329-342`; `src/server/app.js:766-768` | A provider saved as connected is still reachable and paid for | Quietly: it shows connected, then its models drop out of the picker | Partly (LT-2) |
| E4 | MEDIUM | `src/server/app.js:684-687`, `:711`, `:737`; `src/server/scheduler.js:106` | A schedule's model keeps working | Quietly: it fails every run, and only the task's last-run line says so | No |
| E5 | MEDIUM | `src/server/webSearch.js:104-113`, `:128-137`, `:189-191` | DuckDuckGo's and Bing's pages keep their layout | Quietly: the model is told "No results." | No |
| E6 | MEDIUM | `src/server/pluginImport.js:234-258` (read_url); `src/server/download.js:151` | The page that comes back is the one asked for | Quietly: a sign-in or consent page is read as the content | Partly (page check) |
| E7 | MEDIUM | `src/server/remoteAccess.js:156-163` | The PC has one network adapter | Quietly: the phone gets an address it can't reach | No |
| E8 | LOW | `src/server/mcp.js:357-361` | A local connector that failed once is gone for good | Quietly: it's never tried again in a chat | No |
| E9 | LOW | `src/server/mcpLocal.js:26`, `:115`; `src/server/toolInstall.js:190` | Node, npx, uvx and Python are installed | Hard: Windows' own wording, with no next step | No |
| E10 | LOW | `src/server/app.js:601-631`, `:2679` | Hooks are quick and work | Quietly: each send waits up to 20 s per hook, and failures go only to the hook's record | No |
| E11 | LOW | `electron/updater.js:122-124`, `:159-163` | The installer runs, and GitHub answers | Quietly: a failed install isn't reported; a rate limit shows "GitHub answered 403" | No |
| E12 | LOW | `electron/main.js:240`, `:319`; `electron/quick-ask.js:158`; `electron/made-file.js:40` | Windows picks a sensible folder | Downloads, or the last folder used | **Yes** (Downloads item); the fix must cover all four |
| E13 | (handed over) | `src/server/engines/claude-code.js:36` | The pinned upstream tool list never grows | Hard: every run stops | **Yes** (LT-1, fixed for one tool on `lt1-remotetrigger`) |

There's no HIGH item: none of these crosses a security control. E7 is the closest, and it fails closed: a wrong address refuses the phone rather than letting something in.

## Details

### E1 MEDIUM: a local model's window is assumed to be large (Ollama, Jan, custom servers)

- **Where the number comes from:** `discovery.js:44` reads `context_length`, `max_context_length` and `context_window` only.
  - Ollama's `/api/tags` (the first address tried, `discovery.js:115-118`) has none of these, and neither does its `/v1/models`.
- **What happens without it:**
  - `modelContextLimit` (`app.js:585-592`) returns null.
  - `contextCharsFor` (`chat.js:379-383`) then allows 240,000 characters in a folder chat and 100,000 elsewhere: about 80k and 33k tokens.
- **Why that breaks:** Ollama serves a model with its own context setting. Unless the person raised it, that setting is far smaller than these figures.
  - Ollama doesn't refuse a prompt that's too long. It drops the start of the prompt, which is where Bunny puts its system instructions and tool rules.
  - The model then answers without its tools or rules, and nothing says why.
  - Jan, LM Studio and other custom servers have the same gap: a missing number becomes "large".
- **Fix:**
  - For a provider of kind `local` or a custom one, an unknown window should mean small: for example 8k tokens, the floor of 12,000 characters plus a margin.
  - For Ollama, read the real number from `POST /api/show` (`model_info.<arch>.context_length`, capped by the `num_ctx` it reports).
  - Show "window unknown, assumed small" on the meter.

### E2 MEDIUM: "context too long" from a provider isn't recognised

- **The rule today:** `retryable` (`chat.js:393-397`) correctly never retries a 400. But nothing turns the provider's "maximum context length" 400 into "shrink the history and try once more".
- **Why it matters now:** since A2, the window is a guess for every provider whose model list doesn't publish it, including OpenAI's and Anthropic's own lists. So this is the path a wrong guess takes, and the chat ends with the provider's raw text.
- **Handed over:** this is a model error, so it belongs to Builder A's sweep.
- **Suggested fix:** recognise the "too long" answer (by status and code, not wording; see R4 in the 2026-11-28 architecture review). Shrink to half and try once, then say plainly which limit was hit.

### E3 MEDIUM: saved providers come back "connected" without being asked

- **At start:** `hydrate` (`connections.js:329-342`) marks every saved provider `connected` without checking it. An Ollama that isn't running, a revoked key and an account with no credits all look healthy.
- **In the picker:** `allModels` (`app.js:766-768`) then drops a provider that fails to list, without a word.
  - The person sees the chip they chose, but its models are gone from the picker.
  - Auto picks from whatever is left.
- **Overlap:** this is the same root as LT-2, so it's partly on the list. It's handed to Builder A to check their LT-2 fix covers it.
- **Suggested fix:** keep the provider in the picker marked "not answering", rather than dropping it.

### E4 MEDIUM: scheduled tasks fail quietly, every time

- **A fixed model:** a schedule keeps the provider and model it was made with (`app.js:684-685`; made at `app.js:3923`). A model that is removed, out of credits (402) or renamed makes every run fail.
- **Where the failure goes:** only to the task's last-run line (`app.js:737` → `scheduler.js:106`).
  - There's no notification, even though notifications exist for chats (`src/ui/chat.js:872`).
  - Repeated failures don't pause the task.
- **A failure that counts as success:** `app.js:711` treats a run that errored after writing some text as a success (`failed && !text`).
- **Not on the list.** W2 made scheduled runs refuse to wait for a card; it didn't cover a run that fails.
- **Fix:**
  - Count failures in a row; after 3, pause the task and notify the person.
  - Record a partial answer as "stopped: <reason>".
  - Let a schedule follow the chat default (Auto) instead of a fixed model, which is a choice for the owner.

### E5 MEDIUM: web search can't tell "the page changed" from "nothing found"

- **How results are read:** DuckDuckGo (`webSearch.js:104`) and Bing (`:128`) are read by matching their page layout (`result__a`, `li.b_algo`).
- **When the layout changes:** the match finds nothing, the provider counts as "found no results", and `:191` tells the model "No results." The model then tells the person nothing exists.
- **The check-page test only catches some cases:** it looks only for the words captcha, unusual traffic and anomaly.
- **Fix:** a 200 page of normal size with none of the result markers, and without the provider's own "no results" words, should return a reason ("DuckDuckGo's page could not be read"), not an empty list. Add a fixture test for each provider with today's page saved.

### E6 MEDIUM: read_url doesn't say where it ended up

This is the same class as the live test's "picked a page without checking it was the right one", but on the tool without a browser.

- **The address is dropped:** `readUrl` (`pluginImport.js:248`) keeps only `.bytes`. `fetchLimited` already returns the final address after redirects (`download.js:151`).
- **What goes unflagged:**
  - Instagram and Facebook send a visitor to a sign-in page.
  - Google and news sites send a consent page.
  - Script-only sites send an almost empty shell.
  In each case the model gets that text as if it were the page.
- **Fix:**
  - Start the result with `Address: <final address>` when it differs from the one asked for.
  - Add one line when the text looks like a sign-in, consent or empty page, so the model knows to use the browser panel or to ask.
- **Smaller (LOW):** a GitHub link always reads `README.md` (`pluginImport.js:238`). A repository with `readme.md` or `README.rst` gives a 404 error. Fall back to GitHub's `/readme` API.
- **Overlap:** partly on the list, under the page-check item. The browser-panel side is Builder B's; this tool is not.

### E7 MEDIUM: phone access uses the first local address it finds

- **The choice:** `findLanAddress` (`remoteAccess.js:156-163`) returns the first private IPv4 address. It can be a virtual adapter's 172.x address:
  - WSL;
  - Hyper-V;
  - Docker Desktop;
  - some VPNs.
- **What the person sees:** the phone can't reach that address, and the person is shown it as the one to type. The server listens only there, and the Host check refuses the right address.
- **It fails closed** (safe), but there's no clue why.
- **Fix:**
  - Prefer the adapter with the default route.
  - Skip adapters named vEthernet, WSL, Docker or VirtualBox.
  - When there's more than one candidate, show the choice in Settings.
- Changing this touches the device-access control, so Security reviews it.

### E8 LOW: a local connector that failed once is never retried in a chat

- **The rule:** `relistReason` (`mcp.js:357-361`) relists:
  - a remote connector in error (`retry`);
  - any connector with no tools that isn't in error (`new`).
- **The gap:** a local connector whose first start failed (npx timed out, or the program wasn't installed yet) has no tools and is in error. So it's never asked again until the person presses Test.
- **Fix:** let a local connector in error retry after the same hour that `stale` uses.

### E9 LOW: local connectors assume the runtime is installed

- **The assumption:** chat-added connectors run `npx`, `node`, `uvx`, `python` or `docker` (`mcpLocal.js:26`), and tools installed from GitHub run with `node` (`toolInstall.js:190`).
- **What the person sees:** without Node, the failure is the exit-code message with Windows' own "is not recognized" text (`mcpLocal.js:115`), which doesn't say what to install.
- **Fix:** before the start, check the program is on PATH (`toolInstall.js:62` already has the lookup), and say "Node.js is needed: install it from nodejs.org, then press Test".

### E10 LOW: hooks hold up the message and fail out of sight

- **Not a guard:** hooks are notifications only (`hooks.js:15`: `message.sent`, `chat.created`, `reply.finished`), so nothing is bypassed.
- **But:**
  - `runHooks` is awaited before the reply starts (`app.js:2679`), and each hook may take 20 s (`app.js:621`).
  - A failure is written only to the hook's record (`app.js:611`).
- **Fix:** run hooks without waiting for them, and show a hook that failed 3 times in a row in Customize.

### E11 LOW: the updater doesn't know whether the install worked

- **The install:** `install()` (`updater.js:159-163`) starts the silent installer, detaches it and forgets it. If antivirus or a locked file stops it, Bunny has already quit and nothing tells the person; on the next start the update is simply downloaded again.
- **A bare error:** GitHub's anonymous limit (60 checks an hour per address) gives "The update check failed: GitHub answered 403" (`:124`).
- **Fix:**
  - At start, compare the running version with the one that was being installed (save it before running the installer). If it didn't change, say "the update did not install".
  - Turn 403 and 429 into "GitHub is limiting checks; trying again later".

### E12 LOW (on the list): every file chooser leaves the folder to Windows

- **The four choosers:**
  - Open file: `electron/main.js:240`.
  - Choose folder: `electron/main.js:319`.
  - Quick ask, Add a file: `electron/quick-ask.js:158`.
  - Save as: `electron/made-file.js:40`, which passes only a file name, so Windows picks the folder.
- **What happens:** none of them sets `defaultPath`, so Windows opens the last folder used, often Downloads.
- **The fix for the Downloads item should cover all four:** use the chat's work folder when there is one, and otherwise Documents.
- **One that can't be fixed in code:** the attach buttons in the page (`src/ui/index.html:191` and others) are plain HTML file inputs and can't choose a folder. If the owner wants those fixed too, they need to go through the window's own chooser.

### E13 (handed over, on the list): a strict tool list against an upstream that changes

- **What still stops runs:** `EXPECTED_TOOLS` (`claude-code.js:36`) stops the run on any tool it doesn't know. LT-1 added RemoteTrigger to the turned-off list on `lt1-remotetrigger`, but the next new tool will stop every run again.
- **For Builder A to consider** (engines are coming out per the 2026-12-09 decision, so keep it small): when `system/init` lists unknown tools, end the run, add them to `--disallowedTools`, start it once more, and tell the person which tools were turned off. Only if they're still listed does the run stop. This keeps the check strict.

## Checked and fine (not items)

- **Connector protocol version:**
  - It's pinned to 2025-06-18 (`mcp.js:15`, `mcpLocal.js:21`).
  - The server's answer is recorded.
  - A server that adds tools later loses its read-only trust (`app.js:3133-3137`).
  - The tool list is fetched again after an hour (`mcp.js:355`, `:360`).
- **The model runtime Bunny downloads itself:** it's pinned and checked (`localRuntimeInstall.js` via `checkRuntimePins` and `verifyRuntime`). Its command-line flags are checked before start (`localRuntime.js:39-42`), and a missing flag stops it with a clear message.
- **GitHub tool install:** a moved branch installs nothing, and a missing entry file is refused with a clear message (`toolInstall.js:189`).
- **Updater checksum:** an update with no published checksum, or one that doesn't match, is never installed (`updater.js:90`, `:104`, `:131`, `:153`).
- **Phone firewall:** the help text says what to choose at Windows' first prompt (`src/ui/settings.html:776`).

## Outside this audit's class

The suggested-question chips carrying over to a new chat are state leaking between chats inside Bunny, not an assumption about the outside world. That item is on the list and isn't repeated here.

## Suggested order

1. **E12, with the Downloads item:** one change, four call sites.
2. **E1 and E2 together:** a small default for unknown local windows, plus "too long → shrink once". This needs Builder A for E2.
3. **E4:** pause after 3 failures and notify. It uses existing notifications.
4. **E5 and E6:** web reading says when it didn't understand a page or was redirected. These help the analysis test directly.
5. **E7, then E3, E8, E9, E10, E11.**
