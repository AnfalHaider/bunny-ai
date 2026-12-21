<<<<<<< HEAD
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png" />
  <img src="docs/images/hero.png" alt="Hi, I'm Bunny. An AI that lives on your computer, works with any model, and does the work." width="100%" />
</picture>

<h1 align="center">Hi, I'm Bunny. Pay attention.</h1>

<p align="center">
  <b>I'm the AI that lives on your computer, works with any model you like, and actually does the work. Yes, all of it.</b><br/>
  I chat, write code, build little apps, browse, read your documents, handle GitHub and keep going until the job is done. You're welcome.<br/>
  Your chats and keys stay with me, on your machine. The only thing I send out is your request, to the model <i>you</i> picked. I don't gossip.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download me. Now, please.</b></a> ·
  <a href="#who-im-for">Who I'm for</a> ·
  <a href="#problems-i-solve">Problems I solve</a> ·
  <a href="#see-me-work-real-jobs-real-prompts">Examples</a> ·
  <a href="#everything-i-do">Everything I do</a> ·
  <a href="#the-house-rules">House rules</a> ·
  <a href="#what-i-keep-to-myself">Privacy</a>
</p>

<p align="center">
  <img src="docs/images/artifact.png" alt="Bunny made a carrot-themed to-do app and opened it beside the chat" width="900" />
</p>

> **A note on what's shipped.** Everything here is in the v0.1.14 build unless it carries the label **🆕 v0.1.15 (not released yet)**. Those labelled parts are being built right now. Each sits between V0115 markers, so it can be cut whole if it slips.

---

## Meet me

I'm a **Windows desktop app**. One window, one chat box, and behind it a crowd of things I can actually do: write and run code, build live apps, search the web, read your files, work with GitHub, remember what matters, and run jobs on a schedule while you're away.

I'm not tied to one company. Pick any model (I know 23 providers, plus anything that speaks the OpenAI language, plus models on your own PC) and I work the same way.

| | |
|---|---|
| **What I am** | A desktop AI app for Windows, with its own built-in engine |
| **Whose models** | Yours: 23 providers, free ones included, any OpenAI-compatible server, and Ollama on your own PC |
| **Where your stuff lives** | On your computer, in your user folder. Keys are locked with Windows' own encryption |
| **Who's in charge** | You. Permission modes, rules and cards that ask before anything risky |
| **How you get me** | The installer in the [latest release](../../releases/latest), or run me from source |

---

## Who I'm for

- **People who want one AI app for every model.** You have a free key from one place, a paid key from another, and a local model on the side. I put them in one chat, and Auto picks a model for each message.
- **Developers.** I read your project, search it properly, edit files, run your tests, keep a plan as a checklist, undo my own file changes, run your dev server and open pull requests.
- **Makers who want a thing built, not explained.** Ask for a to-do app, a game or a landing page and it opens beside the chat, live, in a sandbox.
- **Anyone drowning in documents.** PDFs, Word, Excel, PowerPoint, scanned pages and pictures with text in them: I read them, you ask questions.
- **The careful.** Nothing important happens without your say-so, and the important settings can only be changed from my own window.
- **People on the move.** Sign in a phone or another computer over your network and use me from there.

---

## Problems I solve

| You're tired of… | So I… |
|---|---|
| One AI company's models and one company's cloud | Work with 23 providers and any OpenAI-compatible server, and keep your chats and keys on your PC |
| AIs that explain how to do it instead of doing it | Make the app, edit the code, run the tests, browse the page |
| Typing "continue" every few minutes | Keep going on long jobs, show "Still working · step 140", and ask only when I truly need you |
| A model that stalls halfway | Move the job to the next model |
| Not knowing what the AI is allowed to do | Follow a permission mode and your Deny / Ask / Allow rules, and say which rule stopped a step |
| Changes you didn't want | Put every file a reply changed back with one **Undo** button |
| A wall of code in the middle of a chat | Fold long code, with **Show all**, **Copy** and **Save as artifact** |
| Wanting a quick answer without opening the full app | Pop up **Quick ask**, a light floating bar, with sources under each answer |

---

## See me work: real jobs, real prompts

These are things you can type today. What I do is described from how I really behave; I don't promise exact words, because models differ.

### 1. "Build me a to-do app with a carrot theme"
**You say:** *Make a to-do app with a carrot theme. Let me tick things off and save them.*
**I do:** Build it as an **artifact**, a live page that opens beside our chat in its own sandbox. I give you a short summary, not a wall of code. Every change you ask for becomes a new version.
**You see:** the app next to the chat, plus a version list.

### 2. "Fix the failing tests in this project"
**You say (in Code mode, with your folder chosen):** *The tests in this project fail. Find out why and fix it.*
**I do:** Read the project, search it (regular expressions and file patterns), show my plan as a checklist that ticks off as I go, edit the files, run your tests and keep going until they pass or I need you to decide something. In **Manual** mode I ask before each edit and command; in **Accept edits** I make the edits and still ask before commands.
**You see:** a ticking checklist, the test output, and an **Undo** button on every reply that changed files.

<p align="center"><img src="docs/images/plan-undo.png" alt="A checklist ticked off step by step, tests passing, and an Undo button" width="900" /></p>

**How I work on a job (0.1.19):** from three steps I make a plan where each step is to do, doing or done, and exactly one is "doing", shown in bold. After my last change I run your project's own check (tests, build, lint, or a look at the result) before I say it is done; if I changed files and have not checked, I am nudged once and I say so plainly on a line starting "Not checked:". I end a Code job with three short paragraphs: **Changed**, **Checked** (the command and what it showed) and **Left**. When a tool fails I get the error with a next step, and if the same call fails twice I am told to do something different before I ask you. If you click No on something, I am told plainly what you declined, not to do it and not to get the same result another way, and to carry on with the rest of the job or ask you. Whether I am finished comes from my task list (steps still open, no question waiting for you), not from how my last sentence is worded, so it works in any language. A long job with steps still open is not stopped by the "no new progress" card (up to three times in a reply), but the spending card (tokens) is never waived by my own task list; when there is a card it is in plain words ("running for 40 minutes, 120 steps") and you can say "keep going, and don't ask again for this job" (that lasts for the message you said it in). When you give me a large or unclear request I ask up to three questions first, one at a time with a recommended choice, and write the plan to `.bunny/plan.md` for your go. I will not overwrite a file I have not read in this chat, or one that changed since I read it: I read it first. After a chat is compacted, my summary still lists the steps, the files I changed, the last failing command, what is still open and the rules you gave me. A rewind puts back the files I changed with my file tools; changes made by commands I ran (installs, builds, scripts) are not undone, and the rewind panel says so.

<p align="center"><img src="docs/images/task-doing.png" alt="A plan with one step in bold as the one being done now, and a reply ending in Changed, Checked and Left paragraphs" width="900" /></p>

### 3. "Do this big job while I make tea"
**You say:** *Refactor the pricing code to use cents, update the tests and tell me what you changed.*
**I do:** Work through it without nagging you to type "continue". I keep a task list, show "Still working · step 140" so you know I'm not napping, and if one model fails I move the job to the next one. I check with you before one job uses more than 5 million tokens, and if I catch myself going round in circles, I stop and ask.
**You see:** one tidy working line you can open to read my thoughts, and a summary of what I did and what's left.

<p align="center"><img src="docs/images/keep-going.png" alt="A long job: task list ticking, a failed test fixed, &quot;Still working · step 13&quot; in the top bar" width="900" /></p>

### 4. "What does this folder of contracts say about renewals?"
**You say:** *Read these PDFs and Word files and tell me which contracts renew automatically.*
**I do:** Read PDF, Word (even old .doc), Excel, PowerPoint, OpenDocument, EPUB and RTF files, plus the words inside pictures and scanned pages using text recognition built into Windows, and answer from them.
**You see:** an answer built from your documents, not from guesswork.

### 5. "Look into this and give me sources"
**You say:** *Compare the three most-used open-source note apps and tell me where each one is weak. Cite your sources.*
**I do:** Search the web (the search words go to DuckDuckGo) and read pages, and cite what I used.
**You see:** an answer with the pages I used.

### 6. "Find my tax return" (in a chat)
**You say (in a Bunny chat):** *Find the file called tax return from last year.*
**I do:** I search the files Windows has indexed: names, folders, dates and snippets. Folders such as Windows, Program Files, AppData and the ones that hold keys are always left out, and you can add your own under **Excluded folders**. In v0.1.14 it is off until you turn it on in **Settings → Capabilities** (v0.1.15 turns it on, for finding only: see below). When it reads, I open up to three of the best matches, read up to three of them, and answer from them with links.

<!-- V0115:begin search-pc-default -->
> **🆕 v0.1.15 (not released yet):** Search this PC is on for finding only. I show what I found (names, folders, dates), the first search says so and where to turn it off, and in **Settings** you can turn it off or choose **Read the files, then answer** instead.
<!-- V0115:end search-pc-default -->
**You see:** the answer, **Sources** chips under it and [1], [2] marks showing which files I used.

<!-- V0115:begin quick-ask-note -->
> **🆕 v0.1.15 (not released yet):** Quick ask gets more dependable. When a model ignores its tools, I run one web search myself and answer from it; a "Search this PC is off" card has a button straight to the switch; and the bar names the tools it really has.
<!-- V0115:end quick-ask-note -->

> **🆕 v0.1.19 (not released yet):** Search this PC is for chats only. The Quick ask bar no longer searches your files: ask it to find one and it says so, with an **Ask in Bunny** button that opens a chat with your question. The "Quick ask searches by itself" setting is gone.

### 7. "Review my pull requests"
**You say:** *Look at the open pull requests in my repo and tell me which have failing checks.*
**I do:** Using the GitHub CLI you already signed in with, or a token, search repositories, read files, issues and pull requests (with their checks), and report. Opening issues or pull requests and commenting always ask first.
**You see:** a list of pull requests with their check results, and a card before anything is written to GitHub.

### 8. "Every Monday, summarise my week"
**You say:** *Every Monday morning, collect my calendar and unread mail and write me a summary.*
**I do:** Set up a **scheduled task**. Setting up a schedule that changes things asks you first, and Gmail, Calendar and Drive only work if you allowed them at Google sign-in. I search and read mail, write drafts (sending always asks), and see and add calendar events.
**You see:** the schedule in my task list, and the results when it runs.

**How a task is doing** shows on its own line under it, on the Automation page:

- **The last run failed: …** means that run ended in an error, whatever text came before it (a provider with no credits, a model that was removed, a connection that stopped). Look at the reason, fix what it names (add credits, pick another model for the task, reconnect the provider) and the next run starts as usual.
- **Paused after 3 failed runs: …** means three runs in a row failed, so I stopped trying and told you once. Fix the reason, then turn the task back on with its switch.
- **Ran on X; Y failed: …** (in amber, not red) means the task worked, but its own model didn't answer, so another model did the job and the line says which. If that keeps happening, choose another model for the task.

<p align="center"><img src="docs/images/automation-status.png" alt="The Automation page: a paused task with the reason, a failed run, and a run that another model carried out, each on its own line under the task" width="560" /> <img src="docs/images/automation-status-390.png" alt="The same Automation rows at phone width" width="240" /></p>

### 9. "Use two helpers to review this code"
**You say:** *Have two helpers review this code, one for bugs and one for readability, and combine their reports.*
**I do:** Call helper agents that work side by side, each on a model that suits its part, then put their reports together. Every helper's work is kept as a chat under yours.
**You see:** nested chats in the sidebar and one combined answer.

<p align="center"><img src="docs/images/helpers.png" alt="Two helpers reviewed the code and wrote a product blurb; their chats are nested in the sidebar" width="900" /></p>

### 10. "Run the dev server and check the page"
**You say:** *Start the dev server, open the page and tell me if the header looks broken.*
**I do:** Start the program, read its output, open the page in my browser, and stop it when I'm done. It gets its own tab in the **Terminal** pane with live output and a Stop button. When I close, the programs I started close with me.
**You see:** the terminal tab, the page, and my verdict.

<p align="center"><img src="docs/images/terminal.png" alt="A preview server started by Bunny, with its own tab and live output in the Terminal pane" width="900" /></p>

### 11. "Use Bunny from my phone"
**You do:** Turn on **Allow other devices to open Bunny**, open the address on your phone and sign in. In my window, give that device a level: **Chats** (the default) or **Everything**.
**I do:** Serve the chat to the phone over your network only. A chip in my top bar shows signed-in devices; tap it for each device's level, last-seen time and **Activity**, which lists tool names and setting changes (never the details) for the last 500 entries or 30 days.
**You see:** me on your phone, with the same chats.

If your PC has more than one network connection (Wi-Fi, Ethernet, a VPN, the virtual adapters that Docker or WSL add), **Settings → Use Bunny in a browser** names the one I open on and why. Open the **Network adapter** list to pick another: I mark the virtual ones, which a phone usually can't reach, and the ones that are a VPN (everyone on that VPN could reach me, though they still need your passcode). Changing it while access is on opens me at the new address and signs the devices out, and they sign in again. Leave it on **Let Bunny pick** unless the address I show doesn't work from your phone.

<p align="center"><img src="docs/images/phone-adapter.png" alt="Settings, Use Bunny in a browser: the row naming the network adapter Bunny opens on, with a list to choose another" width="560" /> <img src="docs/images/phone-adapter-390.png" alt="The adapter row at phone width" width="240" /></p>

### 12. "Do this one in Claude Code" (removed in 0.1.19)
Claude Code and Codex CLI are no longer part of Bunny. Code chats run on my own engine, the one every Code chat already used by default.
**You do:** nothing. A chat that was on Claude Code or Codex carries on here, with a line in the chat saying so, and everything it did is still in the transcript.
**You see:** the same chat on my engine. If you downloaded either program, **Settings → Usage and data** has a group, **Left over from Claude Code and Codex**, that says what is still on your PC and has one button, which signs out of Claude Code first and then deletes the downloaded programs. Nothing is deleted until you press it and confirm.

<!-- V0115:begin examples-note -->
> **🆕 v0.1.15 (not released yet):**
> - **Make Office files.** Ask for a Word, Excel or PowerPoint file and I create it.
<!-- V0115:end examples-note -->

---

## Everything I do

### I keep going until the job is done
I keep a task list and tell you "Still working · step 140". If a model gives up, another takes the task over: how long I wait first is yours to set under **Settings → Models → Wait for a first reply** (15, 30, 60, 90 or 120 seconds, or your own number from 10 to 600; 30 is the default; reasoning, image and video models get twice that, up to 600). I stop when it's finished, when you press **Stop**, or when I truly need you, and then I ask with a card.

```mermaid
flowchart LR
    A["You ask for a job"] --> B["I make a task list"]
    B --> C["I work a step:<br/>read, search, edit, run"]
    C --> D{"Done?"}
    D -- "not yet" --> E{"Need you<br/>to decide?"}
    E -- "no" --> C
    E -- "yes" --> F["I ask with a card<br/>and wait (arms crossed)"]
    F --> C
    D -- "yes" --> G["I tell you what I did<br/>and what is left"]
    C -. "same step 3 times,<br/>or the token budget runs out" .-> F
```

```mermaid
flowchart LR
    M1["Model A is working"] -->|"error, limit or no answer in time<br/>(30s unless you change it in Settings)"| H["I hand over the task list"]
    H --> M2["Model B carries on<br/>from the same step"]
    M2 --> R["One quiet line tells you<br/>who answered and why"]
```

<p align="center"><img src="docs/images/settings-wait.png" alt="Settings: Try another model when yours is busy, with Wait for a first reply under it" width="820" /></p>

### You can watch me think. On one tidy line.
While I work, one little line at the bottom of my reply shows me hopping along ("Snuggling the code… thinking · 12s"). Open it and read my thoughts as they happen. When I move on, it settles into a quiet "Thought for 12s" you can open later. If a model is being slow, I tell you exactly who's keeping us waiting.

<p align="center"><img src="docs/images/working-line.png" alt="The working line: the hopping bunny, &quot;Binkying… thinking · 1s&quot;, opened to show the thinking" width="900" /></p>

### I build apps you can use straight away
Apps, games and landing pages open as **artifacts** beside the chat, each in its own sandbox, and every change is kept as a new version.

### Real coding, with a plan and an undo button
In Code mode I read your project, search it (regular expressions, file patterns, context lines), edit files (one change, every match, or several at once), run your tests and show my plan as a checklist. Every reply that changed files gets an **Undo** button that puts them back exactly as they were. Changes made by commands I ran are not undone, and I say so.

### I ask for what I need. Nicely.
When a job needs something I don't have yet (switching to Code mode, controlling the desktop, building a new tool, finding a plugin) I say so with one card. One click and I carry on in the same reply.

<p align="center"><img src="docs/images/capability.png" alt="A card asking to switch to Code mode so Bunny can read the project folder" width="820" /></p>

### I bring friends, and I run your servers
**Helper agents** work in parallel and report back. Programs that keep running (a dev server, a watcher) get their own Terminal tab.

### Tidy answers
Long code arrives folded with **Show all**, **Copy** and **Save as artifact**. Tables, highlighting and Markdown render while I'm still typing.

<p align="center"><img src="docs/images/folded-code.png" alt="A 253-line script folded to a few lines with a Show all button" width="820" /></p>

### I work with GitHub
Search repositories, read files, issues and pull requests (with their checks), open issues and pull requests, comment and clone private repositories. Anything that writes to GitHub, I ask first.

### Any model, from anywhere
ModelScope, SiliconFlow, Gitee AI, DeepSeek, Moonshot (Kimi), Zhipu (GLM), Alibaba Qwen, Groq, Together, Mistral, xAI, Fireworks, Cerebras, OpenAI, Anthropic, Google, OpenRouter, Nvidia, Vercel, GitHub Copilot, OpenCode and Ollama on your own machine, each with a **Get a key** link. Any other OpenAI-compatible server is one form away. When you first connect a provider, I tell you if my "free models only" filter is hiding some of its models, and show you all of them with one click.

<p align="center">
  <img src="docs/images/providers.png" alt="Popular providers such as Nvidia and OpenCode Console, each with a Connect or Sign in button" width="440" />
  <img src="docs/images/custom-provider.png" alt="The form to add a custom OpenAI-compatible provider" width="440" />
</p>

**When a model fails, Auto moves on.** With Auto on, if the model I picked has no credits, is busy, was removed or doesn't answer, I try the next best model for the job in the same message and carry on from what's already done, steps and screenshots included. The model chip shows the model being asked now, and the reply says which model answered and why the earlier one didn't (for example "no credits"). A model that has just refused rests for a while so I don't ask it first again; **Settings** has a switch for moving on when a model is busy. If every model fails, the chat says why and what to do next (add credits at that provider, check a key, or choose another model). A chat only takes a model as its own once that model has answered.

### Models that run on this PC
**Bunny local** runs models on your own PC, with no other app and no key. On the Providers page, under **Available: on this PC**, choose **Set up Bunny local**. I download my runner program (llama.cpp, from GitHub) and check it against a fixed fingerprint. Then I offer two models to start with, Qwen3 4B and Granite 4.1 3B, from Hugging Face. Each one says whether it fits your PC's memory before you download it. Downloads are checked by fingerprint too, and they can pause and pick up where they stopped.

On NVIDIA graphics cards I use the card. Other PCs run on the processor, which is slower but works everywhere. Your first message starts the model ("Starting your local model…"), and it stops by itself after the idle time you choose, or when you press **Stop now**. The runner only listens on this PC and needs a key only I hold. Phones and other devices can chat with it while it runs, but only my own window can set it up, start it or change it.

**Your own model files.** **Add a model from this PC…** takes any `.gguf` file, for example one from LM Studio. I use it where it is and never copy, change or delete it. The add card shows the file's facts, whether it may not fit in memory, and its chat format. A format I don't know is shown as **Unknown chat format**, with **Show the template** so you can read it. **Don't add** is the main button. Tools are off for files you add until you switch them on for that model. I refuse files I can't run safely: anything that isn't a GGUF file, incomplete or split files, vision helper files, links, and files on network drives.

**Model folders and the download place.** Add folders and I list the model files in them, three folders deep counting the one you add. LM Studio's models folder is found automatically and listed first. Each folder has **Refresh** and **Remove**, and I only ever read them. **Change…** picks where I save the models I download. I save into a **Bunny models** folder there. When you change the place, I offer to move your models, checking each copy before I delete the old one, or to leave them where they are. A model folder can't be a network drive, a whole drive, a system folder, your profile folder or my own data. The download place also can't be Downloads, Desktop, a project folder, or a folder that overlaps your model folders. A USB drive can be the download place.

**Remove…**, then **Remove everything**, deletes the runner and the models I downloaded, wherever they are, and tells you about any I left behind. It never touches files or folders you added.

When a chat's model is a Bunny local model and you haven't chosen a checking model, Smart asks you before risky steps, because a small local model is a weak check. Choose a checking model in **Settings → Permissions** to let Smart decide.

### Sign in with GitHub or Google
Link your GitHub or Google account if you want. There's still no cloud account: your chats and keys stay on this computer.

<p align="center"><img src="docs/images/sign-in.png" alt="GitHub and Google sign-in in Settings" width="720" /></p>

### Claude Code and Codex CLI were removed (0.1.19)
Bunny no longer runs Code chats on Claude Code or Codex CLI, and nothing downloads them. Chats that used them continue on my own engine; the chat says so in one line and its messages, steps and checkpoints stay.

- **Settings → Usage and data → Left over from Claude Code and Codex** appears only while their downloaded programs or your Claude sign-in are still on this PC (a small dot on **Usage and data** says so). It lists exactly what is there, and its button asks you to confirm, signs out of Claude Code first, then deletes the downloaded programs and the saved login. If the sign-out fails nothing is deleted, and you can try again or delete anyway. It cannot be undone, and only Bunny's window can press it, not a phone.
- **The engine chip, the switch and the engine settings** are gone from the chat box and from Settings.

<p align="center"><img src="docs/images/engines-left-over.png" alt="Settings, Usage and data: the group &quot;Left over from Claude Code and Codex&quot;, saying what is still on this PC and offering one button to delete it" width="620" /></p>

<p align="center"><img src="docs/images/engines-moved-chat.png" alt="A chat that used Claude Code, with the one line saying it now runs on Bunny's own engine" width="620" /></p>



### Everything says Bunny
Plugins, skills and downloads from other apps are shown in my words: a `SKILL.md` is a skill file, a `CLAUDE.md` is my instructions. Plugins made in another app's layout install and work in me. Hooks and scripts made for other apps are listed and say plainly that they don't run in me yet.

### And, fine, a lot more
- **I read your documents:** PDF, Word (even ancient .doc), Excel, PowerPoint, OpenDocument, EPUB and RTF, plus the words inside pictures and scanned pages, using text recognition built into Windows.
- **I see pictures** with models that can, and read their text for models that can't.
- **I use a browser panel:** I open pages, read them, click and type, with you watching.
- **I can control the desktop** when you allow it: look at the screen, click, type and press keys.
- **I build my own tools** when nothing else fits: small scripts you read and approve before I save them.
- **I remember** lasting facts you share, and **I run tasks on a schedule**.
- **Auto picks the model** for each message, moves on when one doesn't answer, and tells you who answered.
- **Projects, branches, search, incognito chats, voice input, read-aloud, import and export.**
- **Connectors (MCP), skills and plugins** for even more of me, including local connectors that run as a program on your PC (you confirm the exact command).
- **Gmail, Calendar and Drive** when you allow them at Google sign-in: I search and read mail, write drafts (sending always asks), see and add events, and read Docs and Sheets.
- **Your phone or another computer:** with **Allow other devices to open Bunny** on, a signed-in device reaches me on your network. You give each device a level from my window only: **Chats** (the default) or **Everything**. A device at Everything is signed out after 30 minutes idle (Chats: 2 hours). A chip in my top bar shows the devices signed in; there's no banner. The setting stays on after a restart, and on a different network, such as a café's Wi-Fi, I don't open myself again on my own.
- **Phones fit:** on a phone the chat top bar becomes a menu, the title, the devices chip and a more button; Settings is a list that opens each section.
- **Attach (the + button)** opens the file chooser in my window. If it says **A file chooser is already open.** finish or close that one first; if it says **The file chooser didn't open; try again.** press + again. A file over 30 MB, or one that isn't a plain file, is skipped, and the message names it.
- **My browser, and your accounts:** before I click or type on a page I look at it first, and I look again after each step because the page changes. I stop at a CAPTCHA or a sign-in page and tell you, and I never solve a bot check or type a password. Actions that act for you on a site (posting, sending, liking, following, buying, deleting) always ask you first, in every mode. Signing in is yours: I stop at the sign-in page and you sign in yourself.
- **Try another way before asking, and always save what I can:** when a step fails (a command errors, a file or page will not open, a search finds nothing), I say what failed and try a different approach: another tool, another source, another method. For a web page that means my page-reading tool, then the browser panel, then the page's other public forms (a mobile or basic address, an embed address, the post's own address), then search results and news. I am told to try up to 4 different ways at one problem, and after 12 failed steps in a reply to stop, save what I have and tell you what I tried. If a site showed a CAPTCHA, a bot check or a sign-in page, I do not try that site's other addresses (mobile, basic, embed) for the same content, because that would be getting past it: I use other sources (search results, other sites) or tell you. Other addresses stay fine after an error, an empty page or a page that won't load. I say a site wants a sign-in only if a page I opened showed one, and I name it. What you asked me to make is always saved: if part is missing I save the rest and the raw data in the folder you named, with a section called "What is missing and why". The stop rules above do not change: I never get past a CAPTCHA or sign-in page, type a password, or post, send, like, follow, buy or delete without asking.
- **Tighter rows:** connectors, skills, plugins and the other lists take one row per item, with the switch on the same line.
- **Quick ask:** a light floating bar for a quick question, with the answer opening below it. It can search the web and read pages, cites its sources, and in the bar I can only search the web and read pages; I don't look at your files there (ask in a chat; the bar offers **Ask in Bunny**), and I can't change files or run anything. **Ctrl+Enter** opens the chat in me, and with no model connected it offers **Open Bunny settings**.
- **13 fonts and instant themes:** Inter, Source Sans 3, IBM Plex Sans, Atkinson Hyperlegible, Lexend, Nunito, Quicksand, Lora, Literata, Source Serif 4, Noto Serif, JetBrains Mono and IBM Plex Mono are built in. Changing the theme applies at once everywhere. Licences are under **Settings → About**.
- **Chats open without a reload:** Back and Forward work, and Ctrl-click a chat link to open it the way your browser would.
- **Settings stay put:** what you change is kept after a restart, and each Settings tab shows only its own settings.

---

## The house rules

You decide what I may do. I'll grumble, but I'll obey.

| Mode | What I do |
|---|---|
| **Manual** | I ask before every edit, command or click |
| **Accept edits** | I make file edits; commands and desktop clicks still ask |
| **Auto** | I work on my own; I still ask before building a new tool, setting up a schedule that changes things, adding a local connector, or sending email |
| **Plan** | I only look, and propose a plan |

**Permission rules** go further: in **Settings → Code** you can tell me "always allow `npm test*`", "always ask before `git push*`" or "never touch `secrets/**`", for every folder or just one. Deny always wins, Plan mode still means look-only, and **Try a command** shows what I'd do without running anything. The rules are a guard rail against my mistakes, not a sandbox.

<p align="center">
  <img src="docs/images/permission-rules.png" alt="Settings, Permissions: permission rules with Deny, Ask and Allow lists" width="440" />
  <img src="docs/images/blocked-asked.png" alt="A step denied by a rule, tagged in amber, then a card Asked because of your rule git push" width="440" />
</p>

```mermaid
flowchart TD
    S["I want to edit, read or run something"] --> P{"Plan mode?"}
    P -- "yes, and it changes things" --> NO["I don't. I propose instead"]
    P -- "no" --> D{"Does a Deny rule match?"}
    D -- "yes" --> BL["Blocked: I tell you which rule,<br/>and I don't look for a way around it"]
    D -- "no" --> A{"Does an Ask rule match,<br/>or is it email, a new tool,<br/>a schedule or a local connector?"}
    A -- "yes" --> ASK["I ask you first"]
    A -- "no" --> AL{"Does an Allow rule cover<br/>every part of it?"}
    AL -- "yes" --> GO["I go ahead"]
    AL -- "no" --> MODE["Your permission mode decides:<br/>Manual asks, Accept edits allows edits,<br/>Auto goes ahead"]
```

**Only you get to change the important settings.** In the desktop app, my permission mode, rules, connectors, schedules, sign-ins, providers, update settings and similar switches change only from my own window, so no other program on your PC can quietly change what I'm allowed to do. Desktop control and tool-building stay off until you switch them on, in Settings or from the card I show when I need them.

---

## New in v0.1.15

> **🆕 v0.1.15.** These came in v0.1.15.

<!-- V0115:begin office-files -->
- **Office files.** Ask me for a Word, Excel or PowerPoint file and I make it.
<!-- V0115:end office-files -->
<!-- V0115:begin quick-ask-dependable -->
- **Quick ask that just works.** When a model ignores its tools I run one web search myself; a "Search this PC is off" card links to the switch; the bar names the tools it really has.
<!-- V0115:end quick-ask-dependable -->
<!-- V0115:begin project-instructions -->
### Your project's instruction files
A folder can carry `AGENTS.md` or `CLAUDE.md` (and Cursor's `.cursorrules`, read as it is, and `.cursor/rules` files marked `alwaysApply`, which I add after the main file). The first time you open such a folder in a chat, I show them in a card instead of quietly obeying them: **Read** shows the text, **Follow them** uses it, and **Not now** asks again later.

Once you follow a folder, **Bunny gets the text you were shown**, and does not read the files by itself. If somebody edits a file afterwards, the Working folder card says **changed since it was read** and keeps using the old text until you choose **Read again**, which shows the difference first; **Use the new text** or **Keep the old text** then decides. A file that isn't used is listed as such, and **Ask me again for this folder** forgets your answer. Only my own window can answer, not a phone.

<p align="center"><img src="docs/images/folder-trust.png" alt="The card &quot;Trust this folder?&quot; with two separate questions: follow the folder's instruction files, and run in Auto here" width="700" /></p>

The same card asks a second question, **Run in Auto here?**: **Trust this folder for Auto** lets commands and changes run without asking you, unless Bunny's check stops them or a rule asks, and **Not now, ask me each time** keeps asking. You can change it any time in **Settings → Permissions**, under **Trusted folders**.

<p align="center"><img src="docs/images/project-instructions-changed.png" alt="The Working folder card's Project instructions block, with AGENTS.md marked &quot;changed since it was read&quot;" width="700" /></p>
<!-- V0115:end project-instructions -->
<!-- V0115:begin rewind -->
- **Rewind.** A list of a chat's checkpoints, one per reply that changed files, so you can go back further than one reply and see what each step restores before you confirm.
<!-- V0115:end rewind -->
<!-- V0115:begin settings-overhaul -->
- **A clearer Settings,** after every setting has been checked to work, stick and read clearly.
<!-- V0115:end settings-overhaul -->

---

## Get started (I'll wait. Not long.)

**Download for Windows**

Grab the **Bunny-AI-Setup** installer from the [latest release](../../releases/latest), run it, open **Providers**, connect a model (Nvidia and OpenRouter have free ones), and say hi.

I'm not code-signed yet, so Windows SmartScreen may say it doesn't recognise me. Choose **More info**, then **Run anyway**.

**Or build me yourself**

```bash
npm install
npm run dist
```

This writes the installer to `dist/`.

**Updates**

I check GitHub Releases about 15 seconds after I start and then every six hours. A newer version downloads in the background and is checked against the fingerprint published with it; a bar then offers **Restart to update**, and if you just quit, I install it then. Switch this off, or check at once, in **Settings → About**.

**Run me in your browser instead**

```bash
npm install
npm start
```

Then open the address I print.

**Publishing a new version**

1. Raise `version` in `package.json` (installed copies only move to a higher number).
2. `npm run dist`
3. `npm run release` (uses the GitHub CLI; add `-- --notes-file notes.md` for your own notes)

`npm run release -- --dry-run` runs every check and prints all the ones that fail, publishing nothing. `--target <sha>` names the commit to release (default `HEAD`). A release is refused unless the checked-out commit is the target and is exactly `origin/main`, the working tree has no uncommitted or untracked files, and `dist/build-sha.txt` (written by `npm run dist`) names the same commit, so the installer is always built from what is released.

**Run the tests**

```bash
npm run test:all
```

`node scripts/gate.mjs` runs the unit tests, the end-to-end tests, a dependency audit and a secret scan together. `docs/FEATURE-TALLY.md` lists features with the test that proves each one. Trust, but verify.

---

## What I keep to myself

- Your chats, artifacts, memories and settings are stored in your user folder on this computer.
- Keys and sign-in tokens are encrypted with Windows' own protection and never shown again in full.
- What I send out: your requests to the model provider you chose; the pages you or I open; the search words I send to DuckDuckGo when I run a web search; the mail, calendar and Drive requests I make when you allow Google; GitHub or Google when you sign in; a check for updates on GitHub Releases; and, when the network seems down, a tiny "am I online?" check to Google, Cloudflare or Apple connectivity addresses (no data, cookies or identifiers).
- A phone or other computer signed in over your home network talks to me on that network only. Its chats go to the model provider you chose, the same as chats in my window.
- Pages I build run in a sandbox and can't reach the app. Only my own windows talk to my local server, unless you allow other devices.

<p align="center"><sub>Made with love for people who want a capable AI on their own terms. Now go connect a model. I'm waiting. 🐰</sub></p>
=======
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png" />
  <img src="docs/images/hero.png" alt="Hi, I'm Bunny. An AI that lives on your computer, works with any model, and does the work." width="100%" />
</picture>

<h1 align="center">Hi, I'm Bunny. Pay attention.</h1>

<p align="center">
  <b>I'm the AI that lives on your computer, works with any model you like, and actually does the work. Yes, all of it.</b><br/>
  I chat, write code, build little apps, browse, read your documents, handle GitHub and keep going until the job is done. You're welcome.<br/>
  Your chats and keys stay with me, on your machine. The only thing I send out is your request, to the model <i>you</i> picked. I don't gossip.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download me. Now, please.</b></a> ·
  <a href="#who-im-for">Who I'm for</a> ·
  <a href="#problems-i-solve">Problems I solve</a> ·
  <a href="#see-me-work-real-jobs-real-prompts">Examples</a> ·
  <a href="#everything-i-do">Everything I do</a> ·
  <a href="#the-house-rules">House rules</a> ·
  <a href="#what-i-keep-to-myself">Privacy</a>
</p>

<p align="center">
  <img src="docs/images/artifact.png" alt="Bunny made a carrot-themed to-do app and opened it beside the chat" width="900" />
</p>

> **A note on what's shipped.** This describes v0.1.19, the current build.

---

## Meet me

I'm a **Windows desktop app**. One window, one chat box, and behind it a crowd of things I can actually do: write and run code, build live apps, search the web, read your files, work with GitHub, remember what matters, and run jobs on a schedule while you're away.

I'm not tied to one company. Pick any model (I know 23 providers, plus anything that speaks the OpenAI language, plus models on your own PC) and I work the same way. Prefer a different coding engine? I can hand a Code chat to **Claude Code** or **Codex CLI** too.

| | |
|---|---|
| **What I am** | A desktop AI app for Windows, with a built-in engine and optional Claude Code and Codex CLI engines |
| **Whose models** | Yours: 23 providers, free ones included, any OpenAI-compatible server, and Ollama on your own PC |
| **Where your stuff lives** | On your computer, in your user folder. Keys are locked with Windows' own encryption |
| **Who's in charge** | You. Permission modes, rules and cards that ask before anything risky |
| **How you get me** | The installer in the [latest release](../../releases/latest), or run me from source |

---

## Who I'm for

- **People who want one AI app for every model.** You have a free key from one place, a paid key from another, and a local model on the side. I put them in one chat, and Auto picks a model for each message.
- **Developers.** I read your project, search it properly, edit files, run your tests, keep a plan as a checklist, undo my own file changes, run your dev server and open pull requests.
- **Makers who want a thing built, not explained.** Ask for a to-do app, a game or a landing page and it opens beside the chat, live, in a sandbox.
- **Anyone drowning in documents.** PDFs, Word, Excel, PowerPoint, scanned pages and pictures with text in them: I read them, you ask questions.
- **The careful.** Nothing important happens without your say-so, and the important settings can only be changed from my own window.
- **People on the move.** Sign in a phone or another computer over your network and use me from there.

---

## Problems I solve

| You're tired of… | So I… |
|---|---|
| One AI company's models and one company's cloud | Work with 23 providers and any OpenAI-compatible server, and keep your chats and keys on your PC |
| AIs that explain how to do it instead of doing it | Make the app, edit the code, run the tests, browse the page |
| Typing "continue" every few minutes | Keep going on long jobs, show "Still working · step 140", and ask only when I truly need you |
| A model that stalls halfway | Move the job to the next model |
| Not knowing what the AI is allowed to do | Follow a permission mode and your Deny / Ask / Allow rules, and say which rule stopped a step |
| Changes you didn't want | Put every file a reply changed back with one **Undo** button |
| A wall of code in the middle of a chat | Fold long code, with **Show all**, **Copy** and **Save as artifact** |
| Wanting a quick answer without opening the full app | Pop up **Quick ask**, a light floating bar, with sources under each answer |

---

## See me work: real jobs, real prompts

These are things you can type today. What I do is described from how I really behave; I don't promise exact words, because models differ.

### 1. "Build me a to-do app with a carrot theme"
**You say:** *Make a to-do app with a carrot theme. Let me tick things off and save them.*
**I do:** Build it as an **artifact**, a live page that opens beside our chat in its own sandbox. I give you a short summary, not a wall of code. Every change you ask for becomes a new version.
**You see:** the app next to the chat, plus a version list.

### 2. "Fix the failing tests in this project"
**You say (in Code mode, with your folder chosen):** *The tests in this project fail. Find out why and fix it.*
**I do:** Read the project, search it (regular expressions and file patterns), show my plan as a checklist that ticks off as I go, edit the files, run your tests and keep going until they pass or I need you to decide something. In **Manual** mode I ask before each edit and command; in **Accept edits** I make the edits and still ask before commands.
**You see:** a ticking checklist, the test output, and an **Undo** button on every reply that changed files.

<p align="center"><img src="docs/images/plan-undo.png" alt="A checklist ticked off step by step, tests passing, and an Undo button" width="900" /></p>

### 3. "Do this big job while I make tea"
**You say:** *Refactor the pricing code to use cents, update the tests and tell me what you changed.*
**I do:** Work through it without nagging you to type "continue". I keep a task list, show "Still working · step 140" so you know I'm not napping, and if one model fails I move the job to the next one. I check with you before one job uses more than 5 million tokens, and if I catch myself going round in circles, I stop and ask.
**You see:** one tidy working line you can open to read my thoughts, and a summary of what I did and what's left.

<p align="center"><img src="docs/images/keep-going.png" alt="A long job: task list ticking, a failed test fixed, &quot;Still working · step 13&quot; in the top bar" width="900" /></p>

### 4. "What does this folder of contracts say about renewals?"
**You say:** *Read these PDFs and Word files and tell me which contracts renew automatically.*
**I do:** Read PDF, Word (even old .doc), Excel, PowerPoint, OpenDocument, EPUB and RTF files, plus the words inside pictures and scanned pages using text recognition built into Windows, and answer from them.
**You see:** an answer built from your documents, not from guesswork.

### 5. "Look into this and give me sources"
**You say:** *Compare the three most-used open-source note apps and tell me where each one is weak. Cite your sources.*
**I do:** Search the web (the search words go to DuckDuckGo) and read pages, and cite what I used.
**You see:** an answer with the pages I used.

### 6. "Find my tax return" (in a chat)
**You say (in a Bunny chat):** *Find the file called tax return from last year.*
**I do:** I search the files Windows has indexed: names, folders, dates and snippets. Folders such as Windows, Program Files, AppData and the ones that hold keys are always left out, and you can add your own under **Excluded folders**. It finds only: I show what I found (names, folders, dates), the first search says so and where to turn it off, and in **Settings** you can turn it off or choose **Read the files, then answer** instead. When it reads, I open up to three of the best matches, read up to three of them, and answer from them with links.

**You see:** the answer, **Sources** chips under it and [1], [2] marks showing which files I used.

Quick ask is dependable: when a model ignores its tools, I run one web search myself and answer from it, and the bar names the tools it really has.

Search this PC is for chats only. The Quick ask bar does not search your files: ask it to find one and it says so, with an **Ask in Bunny** button that opens a chat with your question. The "Quick ask searches by itself" setting is gone.

### 7. "Review my pull requests"
**You say:** *Look at the open pull requests in my repo and tell me which have failing checks.*
**I do:** Using the GitHub CLI you already signed in with, or a token, search repositories, read files, issues and pull requests (with their checks), and report. Opening issues or pull requests and commenting always ask first.
**You see:** a list of pull requests with their check results, and a card before anything is written to GitHub.

### 8. "Every Monday, summarise my week"
**You say:** *Every Monday morning, collect my calendar and unread mail and write me a summary.*
**I do:** Set up a **scheduled task**. Setting up a schedule that changes things asks you first, and Gmail, Calendar and Drive only work if you allowed them at Google sign-in. I search and read mail, write drafts (sending always asks), and see and add calendar events.
**You see:** the schedule in my task list, and the results when it runs.

**How a task is doing** shows on its own line under it, on the Automation page:

- **The last run failed: …** means that run ended in an error, whatever text came before it (a provider with no credits, a model that was removed, a connection that stopped). Look at the reason, fix what it names (add credits, pick another model for the task, reconnect the provider) and the next run starts as usual.
- **Paused after 3 failed runs: …** means three runs in a row failed, so I stopped trying and told you once. Fix the reason, then turn the task back on with its switch.
- **Ran on X; Y failed: …** (in amber, not red) means the task worked, but its own model didn't answer, so another model did the job and the line says which. If that keeps happening, choose another model for the task.

<p align="center"><img src="docs/images/automation-status.png" alt="The Automation page: a paused task with the reason, a failed run, and a run that another model carried out, each on its own line under the task" width="560" /> <img src="docs/images/automation-status-390.png" alt="The same Automation rows at phone width" width="240" /></p>

### 9. "Use two helpers to review this code"
**You say:** *Have two helpers review this code, one for bugs and one for readability, and combine their reports.*
**I do:** Call helper agents that work side by side, each on a model that suits its part, then put their reports together. Every helper's work is kept as a chat under yours.
**You see:** nested chats in the sidebar and one combined answer.

<p align="center"><img src="docs/images/helpers.png" alt="Two helpers reviewed the code and wrote a product blurb; their chats are nested in the sidebar" width="900" /></p>

### 10. "Run the dev server and check the page"
**You say:** *Start the dev server, open the page and tell me if the header looks broken.*
**I do:** Start the program, read its output, open the page in my browser, and stop it when I'm done. It gets its own tab in the **Terminal** pane with live output and a Stop button. When I close, the programs I started close with me.
**You see:** the terminal tab, the page, and my verdict.

<p align="center"><img src="docs/images/terminal.png" alt="A preview server started by Bunny, with its own tab and live output in the Terminal pane" width="900" /></p>

### 11. "Use Bunny from my phone"
**You do:** Turn on **Allow other devices to open Bunny**, open the address on your phone and sign in. In my window, give that device a level: **Chats** (the default) or **Everything**.
**I do:** Serve the chat to the phone over your network only. A chip in my top bar shows signed-in devices; tap it for each device's level, last-seen time and **Activity**, which lists tool names and setting changes (never the details) for the last 500 entries or 30 days.
**You see:** me on your phone, with the same chats.

If your PC has more than one network connection (Wi-Fi, Ethernet, a VPN, the virtual adapters that Docker or WSL add), **Settings → Use Bunny in a browser** names the one I open on and why. Open the **Network adapter** list to pick another: I mark the virtual ones, which a phone usually can't reach, and the ones that are a VPN (everyone on that VPN could reach me, though they still need your passcode). Changing it while access is on opens me at the new address and signs the devices out, and they sign in again. Leave it on **Let Bunny pick** unless the address I show doesn't work from your phone.

<p align="center"><img src="docs/images/phone-adapter.png" alt="Settings, Use Bunny in a browser: the row naming the network adapter Bunny opens on, with a list to choose another" width="560" /> <img src="docs/images/phone-adapter-390.png" alt="The adapter row at phone width" width="240" /></p>

### 12. "Do this one in Claude Code"
**You do:** In **Settings → Engines**, download **Claude Code** (or **Codex CLI**) on your click, then pick it in the chip next to the chat box before your first message.
**I do:** Run that Code chat on the engine you picked, unmodified, in the version I tested. If an engine can't send every action through me, it first works in a copy of your folder (restricted mode) and I check every changed file against your rules before asking **Keep N changes from the engine?**
**You see:** the same chat, a different engine underneath.

> - **Make Office files.** Ask for a Word, Excel or PowerPoint file and I create it.
> - **Edit an engine's own rules** as lists: Deny, Ask and Allow, one rule per row, with an add-rule line, and a read-only list of what's always protected.
> - **Fix the Claude sign-in.** I read the sign-in address Claude Code prints, limited to https on claude.ai, claude.com and anthropic.com, and open it in your normal browser.

---

## Everything I do

### I keep going until the job is done
I keep a task list and tell you "Still working · step 140". If a model gives up, another takes the task over: how long I wait first is yours to set under **Settings → Models → Wait for a first reply** (15, 30, 60, 90 or 120 seconds, or your own number from 10 to 600; 30 is the default; reasoning, image and video models get twice that, up to 600). I stop when it's finished, when you press **Stop**, or when I truly need you, and then I ask with a card.

```mermaid
flowchart LR
    A["You ask for a job"] --> B["I make a task list"]
    B --> C["I work a step:<br/>read, search, edit, run"]
    C --> D{"Done?"}
    D -- "not yet" --> E{"Need you<br/>to decide?"}
    E -- "no" --> C
    E -- "yes" --> F["I ask with a card<br/>and wait (arms crossed)"]
    F --> C
    D -- "yes" --> G["I tell you what I did<br/>and what is left"]
    C -. "same step 3 times,<br/>or the token budget runs out" .-> F
```

```mermaid
flowchart LR
    M1["Model A is working"] -->|"error, limit or no answer in time<br/>(30s unless you change it in Settings)"| H["I hand over the task list"]
    H --> M2["Model B carries on<br/>from the same step"]
    M2 --> R["One quiet line tells you<br/>who answered and why"]
```

<p align="center"><img src="docs/images/settings-wait.png" alt="Settings: Try another model when yours is busy, with Wait for a first reply under it" width="820" /></p>

### You can watch me think. On one tidy line.
While I work, one little line at the bottom of my reply shows me hopping along ("Snuggling the code… thinking · 12s"). Open it and read my thoughts as they happen. When I move on, it settles into a quiet "Thought for 12s" you can open later. If a model is being slow, I tell you exactly who's keeping us waiting.

<p align="center"><img src="docs/images/working-line.png" alt="The working line: the hopping bunny, &quot;Binkying… thinking · 1s&quot;, opened to show the thinking" width="900" /></p>

### I build apps you can use straight away
Apps, games and landing pages open as **artifacts** beside the chat, each in its own sandbox, and every change is kept as a new version.

### Real coding, with a plan and an undo button
In Code mode I read your project, search it (regular expressions, file patterns, context lines), edit files (one change, every match, or several at once), run your tests and show my plan as a checklist. Every reply that changed files gets an **Undo** button that puts them back exactly as they were. Changes made by commands I ran are not undone, and I say so.

### I ask for what I need. Nicely.
When a job needs something I don't have yet (switching to Code mode, controlling the desktop, building a new tool, finding a plugin) I say so with one card. One click and I carry on in the same reply.

<p align="center"><img src="docs/images/capability.png" alt="A card asking to switch to Code mode so Bunny can read the project folder" width="820" /></p>

### I bring friends, and I run your servers
**Helper agents** work in parallel and report back. Programs that keep running (a dev server, a watcher) get their own Terminal tab.

### Tidy answers
Long code arrives folded with **Show all**, **Copy** and **Save as artifact**. Tables, highlighting and Markdown render while I'm still typing.

<p align="center"><img src="docs/images/folded-code.png" alt="A 253-line script folded to a few lines with a Show all button" width="820" /></p>

### I work with GitHub
Search repositories, read files, issues and pull requests (with their checks), open issues and pull requests, comment and clone private repositories. Anything that writes to GitHub, I ask first.

### Any model, from anywhere
ModelScope, SiliconFlow, Gitee AI, DeepSeek, Moonshot (Kimi), Zhipu (GLM), Alibaba Qwen, Groq, Together, Mistral, xAI, Fireworks, Cerebras, OpenAI, Anthropic, Google, OpenRouter, Nvidia, Vercel, GitHub Copilot, OpenCode and Ollama on your own machine, each with a **Get a key** link. Any other OpenAI-compatible server is one form away. When you first connect a provider, I tell you if my "free models only" filter is hiding some of its models, and show you all of them with one click.

<p align="center">
  <img src="docs/images/providers.png" alt="Popular providers such as Nvidia and OpenCode Console, each with a Connect or Sign in button" width="440" />
  <img src="docs/images/custom-provider.png" alt="The form to add a custom OpenAI-compatible provider" width="440" />
</p>

**When a model fails, Auto moves on.** With Auto on, if the model I picked has no credits, is busy, was removed or doesn't answer, I try the next best model for the job in the same message and carry on from what's already done, steps and screenshots included. The model chip shows the model being asked now, and the reply says which model answered and why the earlier one didn't (for example "no credits"). A model that has just refused rests for a while so I don't ask it first again; **Settings** has a switch for moving on when a model is busy. If every model fails, the chat says why and what to do next (add credits at that provider, check a key, or choose another model). A chat only takes a model as its own once that model has answered.

### Models that run on this PC
**Bunny local** runs models on your own PC, with no other app and no key. On the Providers page, under **Available: on this PC**, choose **Set up Bunny local**. I download my runner program (llama.cpp, from GitHub) and check it against a fixed fingerprint. Then I offer two models to start with, Qwen3 4B and Granite 4.1 3B, from Hugging Face. Each one says whether it fits your PC's memory before you download it. Downloads are checked by fingerprint too, and they can pause and pick up where they stopped.

On NVIDIA graphics cards I use the card. Other PCs run on the processor, which is slower but works everywhere. Your first message starts the model ("Starting your local model…"), and it stops by itself after the idle time you choose, or when you press **Stop now**. The runner only listens on this PC and needs a key only I hold. Phones and other devices can chat with it while it runs, but only my own window can set it up, start it or change it.

**Your own model files.** **Add a model from this PC…** takes any `.gguf` file, for example one from LM Studio. I use it where it is and never copy, change or delete it. The add card shows the file's facts, whether it may not fit in memory, and its chat format. A format I don't know is shown as **Unknown chat format**, with **Show the template** so you can read it. **Don't add** is the main button. Tools are off for files you add until you switch them on for that model. I refuse files I can't run safely: anything that isn't a GGUF file, incomplete or split files, vision helper files, links, and files on network drives.

**Model folders and the download place.** Add folders and I list the model files in them, three folders deep counting the one you add. LM Studio's models folder is found automatically and listed first. Each folder has **Refresh** and **Remove**, and I only ever read them. **Change…** picks where I save the models I download. I save into a **Bunny models** folder there. When you change the place, I offer to move your models, checking each copy before I delete the old one, or to leave them where they are. A model folder can't be a network drive, a whole drive, a system folder, your profile folder or my own data. The download place also can't be Downloads, Desktop, a project folder, or a folder that overlaps your model folders. A USB drive can be the download place.

**Remove…**, then **Remove everything**, deletes the runner and the models I downloaded, wherever they are, and tells you about any I left behind. It never touches files or folders you added.

When a chat's model is a Bunny local model and you haven't chosen a checking model, Smart asks you before risky steps, because a small local model is a weak check. Choose a checking model in **Settings → Permissions** to let Smart decide.

### Sign in with GitHub or Google
Link your GitHub or Google account if you want. There's still no cloud account: your chats and keys stay on this computer.

<p align="center"><img src="docs/images/sign-in.png" alt="GitHub and Google sign-in in Settings" width="720" /></p>

### Engines: Bunny, Claude Code, Codex CLI
A Code chat runs on my own engine (the default) or on **Claude Code** or **Codex CLI**, each downloaded on your click, unmodified and pinned to a version I've tested. Nothing is installed with me.

- **Settings → Engines** has a **Local | Account** switch per engine, with the recommended one marked. Claude Code: Account is recommended; you sign in with your own Anthropic account and I never see or store that sign-in. Local runs it on my endpoint and your models, which Anthropic doesn't support, so it may stop working after an update. Codex CLI: Local is recommended; Account is greyed out while signing in to Codex is still being tested.
- **Update** appears when a tested newer version is ready; **···** → **Roll back** returns to the earlier one I keep.
- **Engine for new chats** sets the default; in a chat the engine chip lists the downloaded engines until your first message, then it's fixed for that chat.
- **A chat on Claude Code with your account shows "Claude Code (account)"** where the model chip is, because the engine answers with its own model, not one from my list. If Claude Code offers a tool I don't expect, I turn that tool off, start once more and say so in the chat; if that isn't possible, I stop the run and say what to do next: switch that chat's engine to Bunny, or tell whoever looks after Bunny which tool it was.

<p align="center"><img src="docs/images/engine-chip-account.png" alt="The message box of a chat on Claude Code, with the model chip reading Claude Code (account)" width="520" /></p>
- **Use Bunny's engine** is on by default (my rules decide each step). Turn it off and new chats follow the engine's own rules, which you set in Settings → Engines. I ask first, and this is the warning:

> Bunny's engine is off. Chats run on Claude Code and follow Claude Code's rules, which you set here. Bunny no longer checks each step against your Bunny rules, including your Deny rules: Claude Code asks you itself, and Bunny shows its questions. Bunny still blocks its own data, its keys and the engines' sign-ins. A command you allow can read any file on this PC that you can.

The first Codex chat in a project can take a few minutes to start while Windows sets up its sandbox identity for that folder; later chats in the same project start in seconds.

### Everything says Bunny
Plugins, skills and downloads from other apps are shown in my words: a `SKILL.md` is a skill file, a `CLAUDE.md` is my instructions. Plugins made in another app's layout install and work in me. Hooks and scripts made for other apps are listed and say plainly that they don't run in me yet.

### And, fine, a lot more
- **I read your documents:** PDF, Word (even ancient .doc), Excel, PowerPoint, OpenDocument, EPUB and RTF, plus the words inside pictures and scanned pages, using text recognition built into Windows.
- **I see pictures** with models that can, and read their text for models that can't.
- **I use a browser panel:** I open pages, read them, click and type, with you watching.
- **I can control the desktop** when you allow it: look at the screen, click, type and press keys.
- **I build my own tools** when nothing else fits: small scripts you read and approve before I save them.
- **I remember** lasting facts you share, and **I run tasks on a schedule**.
- **Auto picks the model** for each message, moves on when one doesn't answer, and tells you who answered.
- **Projects, branches, search, incognito chats, voice input, read-aloud, import and export.**
- **Connectors (MCP), skills and plugins** for even more of me, including local connectors that run as a program on your PC (you confirm the exact command).
- **Gmail, Calendar and Drive** when you allow them at Google sign-in: I search and read mail, write drafts (sending always asks), see and add events, and read Docs and Sheets.
- **Your phone or another computer:** with **Allow other devices to open Bunny** on, a signed-in device reaches me on your network. You give each device a level from my window only: **Chats** (the default) or **Everything**. A device at Everything is signed out after 30 minutes idle (Chats: 2 hours). A chip in my top bar shows the devices signed in; there's no banner. The setting stays on after a restart, and on a different network, such as a café's Wi-Fi, I don't open myself again on my own.
- **Phones fit:** on a phone the chat top bar becomes a menu, the title, the devices chip and a more button; Settings is a list that opens each section.
- **Attach (the + button)** opens the file chooser in my window. If it says **A file chooser is already open.** finish or close that one first; if it says **The file chooser didn't open; try again.** press + again. A file over 30 MB, or one that isn't a plain file, is skipped, and the message names it.
- **My browser, and your accounts:** before I click or type on a page I look at it first, and I look again after each step because the page changes. I stop at a CAPTCHA or a sign-in page and tell you, and I never solve a bot check or type a password. Actions that act for you on a site (posting, sending, liking, following, buying, deleting) always ask you first, in every mode. Signing in is yours: I stop at the sign-in page and you sign in yourself.
- **Tighter rows:** connectors, skills, plugins and the other lists take one row per item, with the switch on the same line.
- **Quick ask:** a light floating bar for a quick question, with the answer opening below it. It can search the web and read pages, cites its sources, and in the bar I can only search the web and read pages; I don't look at your files there (ask in a chat; the bar offers **Ask in Bunny**), and I can't change files or run anything. **Ctrl+Enter** opens the chat in me, and with no model connected it offers **Open Bunny settings**.
- **13 fonts and instant themes:** Inter, Source Sans 3, IBM Plex Sans, Atkinson Hyperlegible, Lexend, Nunito, Quicksand, Lora, Literata, Source Serif 4, Noto Serif, JetBrains Mono and IBM Plex Mono are built in. Changing the theme applies at once everywhere. Licences are under **Settings → About**.
- **Chats open without a reload:** Back and Forward work, and Ctrl-click a chat link to open it the way your browser would.
- **Settings stay put:** what you change is kept after a restart, and each Settings tab shows only its own settings.

---

## The house rules

You decide what I may do. I'll grumble, but I'll obey.

| Mode | What I do |
|---|---|
| **Manual** | I ask before every edit, command or click |
| **Accept edits** | I make file edits; commands and desktop clicks still ask |
| **Auto** | I work on my own; I still ask before building a new tool, setting up a schedule that changes things, adding a local connector, or sending email |
| **Plan** | I only look, and propose a plan |

**Permission rules** go further: in **Settings → Code** you can tell me "always allow `npm test*`", "always ask before `git push*`" or "never touch `secrets/**`", for every folder or just one. Deny always wins, Plan mode still means look-only, and **Try a command** shows what I'd do without running anything. The rules are a guard rail against my mistakes, not a sandbox.

<p align="center">
  <img src="docs/images/permission-rules.png" alt="Settings, Permissions: permission rules with Deny, Ask and Allow lists" width="440" />
  <img src="docs/images/blocked-asked.png" alt="A step denied by a rule, tagged in amber, then a card Asked because of your rule git push" width="440" />
</p>

```mermaid
flowchart TD
    S["I want to edit, read or run something"] --> P{"Plan mode?"}
    P -- "yes, and it changes things" --> NO["I don't. I propose instead"]
    P -- "no" --> D{"Does a Deny rule match?"}
    D -- "yes" --> BL["Blocked: I tell you which rule,<br/>and I don't look for a way around it"]
    D -- "no" --> A{"Does an Ask rule match,<br/>or is it email, a new tool,<br/>a schedule or a local connector?"}
    A -- "yes" --> ASK["I ask you first"]
    A -- "no" --> AL{"Does an Allow rule cover<br/>every part of it?"}
    AL -- "yes" --> GO["I go ahead"]
    AL -- "no" --> MODE["Your permission mode decides:<br/>Manual asks, Accept edits allows edits,<br/>Auto goes ahead"]
```

**Only you get to change the important settings.** In the desktop app, my permission mode, rules, connectors, schedules, sign-ins, providers, update settings and similar switches change only from my own window, so no other program on your PC can quietly change what I'm allowed to do. Desktop control and tool-building stay off until you switch them on, in Settings or from the card I show when I need them.

---

## New in v0.1.15

> These came in v0.1.15.

- **Office files.** Ask me for a Word, Excel or PowerPoint file and I make it.
- **Rule lists for engines.** In **Settings → Engines**, an engine's own rules become Deny, Ask and Allow lists, one rule per row, with an add-rule line and a read-only list of what's always protected, whatever the rules say.
- **Claude sign-in opens.** I open the sign-in address Claude Code prints, limited to https on claude.ai, claude.com and anthropic.com, in your normal browser.
- **Quick ask that just works.** When a model ignores its tools I run one web search myself; the bar names the tools it really has. (Searching files is done in a Bunny chat; the Quick ask bar offers an **Ask in Bunny** button for it.)
### Your project's instruction files
A folder can carry `AGENTS.md` or `CLAUDE.md` (and Cursor's `.cursorrules`, read as it is, and `.cursor/rules` files marked `alwaysApply`, which I add after the main file). The first time you open such a folder in a chat, I show them in a card instead of quietly obeying them: **Read** shows the text, **Follow them** uses it, and **Not now** asks again later.

Once you follow a folder, **Bunny, Claude Code and Codex CLI all get the same text, the text you were shown**, and none of them reads the files by itself. If somebody edits a file afterwards, the Working folder card says **changed since it was read** and keeps using the old text until you choose **Read again**, which shows the difference first; **Use the new text** or **Keep the old text** then decides. A file that isn't used is listed as such, and **Ask me again for this folder** forgets your answer. Only my own window can answer, not a phone.

<p align="center"><img src="docs/images/folder-trust.png" alt="The card &quot;Trust this folder?&quot; with two separate questions: follow the folder's instruction files, and run in Auto here" width="700" /></p>

The same card asks a second question, **Run in Auto here?**: **Trust this folder for Auto** lets commands and changes run without asking you, unless Bunny's check stops them or a rule asks, and **Not now, ask me each time** keeps asking. You can change it any time in **Settings → Permissions**, under **Trusted folders**.

<p align="center"><img src="docs/images/project-instructions-changed.png" alt="The Working folder card's Project instructions block, with AGENTS.md marked &quot;changed since it was read&quot;" width="700" /></p>
- **Rewind.** A list of a chat's checkpoints, one per reply that changed files, so you can go back further than one reply and see what each step restores before you confirm.
### Switch a chat to another engine
Open the engine chip in a Code chat and pick **Switch this chat to…**. Bunny, Claude Code and Codex CLI are listed. An engine that can't take the chat says why on its row, with the button that fixes it (**Switch**, **Download**, **Sign in** or **Open Engines**), and a chat needs a working folder first.

Before it happens, I say what the new engine gets: this chat's folder, the folder's instruction files you chose to follow, a summary of the conversation and the list of files this chat changed. Answers that used files from your PC are left out. Your files and **Undo** stay as they are, and a line in the chat shows where the engine changed. A switch waits until the current reply has finished, and only my own window can do it, not a phone.

<p align="center"><img src="docs/images/engine-switch-menu.png" alt="The engine chip's menu &quot;Switch this chat to…&quot; listing Bunny, Claude Code and Codex CLI" width="520" /></p>

<p align="center"><img src="docs/images/engine-switch-confirm.png" alt="The confirm card &quot;Switch this chat to Codex CLI?&quot; saying what the new engine gets" width="700" /></p>
- **A clearer Settings,** after every setting has been checked to work, stick and read clearly.

---

## Get started (I'll wait. Not long.)

**Download for Windows**

Grab the **Bunny-AI-Setup** installer from the [latest release](../../releases/latest), run it, open **Providers**, connect a model (Nvidia and OpenRouter have free ones), and say hi.

I'm not code-signed yet, so Windows SmartScreen may say it doesn't recognise me. Choose **More info**, then **Run anyway**.

**Or build me yourself**

```bash
npm install
npm run dist
```

This writes the installer to `dist/`.

**Updates**

I check GitHub Releases about 15 seconds after I start and then every six hours. A newer version downloads in the background and is checked against the fingerprint published with it; a bar then offers **Restart to update**, and if you just quit, I install it then. Switch this off, or check at once, in **Settings → About**.

**Run me in your browser instead**

```bash
npm install
npm start
```

Then open the address I print.

**Publishing a new version**

1. Raise `version` in `package.json` (installed copies only move to a higher number).
2. `npm run dist`
3. `npm run release` (uses the GitHub CLI; add `-- --notes-file notes.md` for your own notes)

`npm run release -- --dry-run` runs every check and prints all the ones that fail, publishing nothing. `--target <sha>` names the commit to release (default `HEAD`). A release is refused unless the checked-out commit is the target and is exactly `origin/main`, the working tree has no uncommitted or untracked files, and `dist/build-sha.txt` (written by `npm run dist`) names the same commit, so the installer is always built from what is released.

**Run the tests**

```bash
npm run test:all
```

`node scripts/gate.mjs` runs the unit tests, the end-to-end tests, a dependency audit and a secret scan together. `docs/FEATURE-TALLY.md` lists features with the test that proves each one. Trust, but verify.

---

## What I keep to myself

- Your chats, artifacts, memories and settings are stored in your user folder on this computer.
- Keys and sign-in tokens are encrypted with Windows' own protection and never shown again in full.
- What I send out: your requests to the model provider you chose; the pages you or I open; the search words I send to DuckDuckGo when I run a web search; the mail, calendar and Drive requests I make when you allow Google; GitHub or Google when you sign in; a check for updates on GitHub Releases; and, when the network seems down, a tiny "am I online?" check to Google, Cloudflare or Apple connectivity addresses (no data, cookies or identifiers).
- A phone or other computer signed in over your home network talks to me on that network only. Its chats go to the model provider you chose, the same as chats in my window.
- Pages I build run in a sandbox and can't reach the app. Only my own windows talk to my local server, unless you allow other devices.

<p align="center"><sub>Made with love for people who want a capable AI on their own terms. Now go connect a model. I'm waiting. 🐰</sub></p>
>>>>>>> 979202bb
