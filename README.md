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

> **A note on what's shipped.** This describes v0.1.27, the current build.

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
| Changes you didn't want | Put every file a reply changed back with one **Undo file changes** button |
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
**You say (in a chat with your folder chosen):** *The tests in this project fail. Find out why and fix it.*
**I do:** Read the project, search it (regular expressions and file patterns), show my plan as a checklist that ticks off as I go, edit the files, run your tests and keep going until they pass or I need you to decide something. In **Manual** mode I ask before each edit and command; in **Accept edits** I make the edits and still ask before commands.
**You see:** a ticking checklist, the test output, and an **Undo file changes** button on every reply that changed files.

<p align="center"><img src="docs/images/plan-undo.png" alt="A checklist ticked off step by step, tests passing, and an Undo button" width="900" /></p>

**How I work on a job (0.1.19):** from three steps I make a plan where each step is to do, doing or done, and exactly one is "doing", shown in bold. After my last change I run your project's own check (tests, build, lint, or a look at the result) before I say it is done; if I changed files and have not checked, I am nudged once and I say so plainly on a line starting "Not checked:". I end a job in a folder with three short paragraphs: **Changed**, **Checked** (the command and what it showed) and **Left**. When a tool fails I get the error with a next step, and if the same call fails twice I am told to do something different before I ask you. If you click No on something, I am told plainly what you declined, not to do it and not to get the same result another way, and to carry on with the rest of the job or ask you. Whether I am finished comes from my task list (steps still open, no question waiting for you), not from how my last sentence is worded, so it works in any language. A long job with steps still open is not stopped by the "no new progress" card (up to three times in a reply), but the spending card (tokens) is never waived by my own task list; when there is a card it is in plain words ("running for 40 minutes, 120 steps") and you can say "keep going, and don't ask again for this job" (that lasts for the message you said it in). When you give me a large or unclear request I ask up to three questions first, one at a time with a recommended choice, and write the plan to `.bunny/plan.md` for your go. I will not overwrite a file I have not read in this chat, or one that changed since I read it: I read it first. After a chat is compacted, my summary still lists the steps, the files I changed, the last failing command, what is still open and the rules you gave me. A rewind puts back the files I changed with my file tools; changes made by commands I ran (installs, builds, scripts) are not undone, and the rewind panel says so.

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

**How a task is doing** shows on its own line under it, on the **Schedules** page (in the sidebar):

- **The last run failed: …** means that run ended in an error, whatever text came before it (a provider with no credits, a model that was removed, a connection that stopped). Look at the reason, fix what it names (add credits, pick another model for the task, reconnect the provider) and the next run starts as usual.
- **Paused after 3 failed runs: …** means three runs in a row failed, so I stopped trying and told you once. Fix the reason, then turn the task back on with its switch.
- **Ran on X; Y failed: …** (in amber, not red) means the task worked, but its own model didn't answer, so another model did the job and the line says which. If that keeps happening, choose another model for the task.

<p align="center"><img src="docs/images/automation-status.png" alt="The Schedules page: a paused task with the reason, a failed run, and a run that another model carried out, each on its own line under the task" width="560" /> <img src="docs/images/automation-status-390.png" alt="The same Schedules rows at phone width" width="240" /></p>

### 9. "Use two helpers to review this code"
**You say:** *Have two helpers review this code, one for bugs and one for readability, and combine their reports.*
**I do:** Call helper agents that work side by side, each on a model that suits its part, then put their reports together. Every helper's work is kept as a chat under yours.
**You see:** nested chats in the sidebar and one combined answer.

<p align="center"><img src="docs/images/helpers.png" alt="Two helpers reviewed the code and wrote a product blurb; their chats are nested in the sidebar" width="900" /></p>

### 10. "Run the dev server and check the page"
**You say:** *Start the dev server, open the page and tell me if the header looks broken.*
**I do:** Start the program, read its output, open the page in my browser, and stop it when I'm done. It gets its own tab under **Terminal** in the **Workbench**, with live output and a Stop button. You can have several terminals, each in its own tab: up to 5 in a chat, 20 in all. When I close, the programs I started close with me. If one was still running, its chat says so the next time you open me, and I ask before starting that same command again. That does not cover a program that the command itself started, or commands in your own terminal.
**You see:** the terminal tab, the page, and my verdict.

<p align="center"><img src="docs/images/terminal.png" alt="A preview server started by Bunny, with its own tab and live output in the Workbench" width="900" /></p>

### 11. "Use Bunny from my phone"
**You do:** Turn on **Allow other devices to open Bunny**, open the address on your phone and sign in. In my window, give that device a level: **Chats** (the default) or **Everything**.
**I do:** Serve the chat to the phone over your network only. A chip in my top bar shows signed-in devices; tap it for each device's level, last-seen time and **Activity**, which lists tool names and setting changes (never the details) for the last 500 entries or 30 days.
**You see:** me on your phone, with the same chats.

If your PC has more than one network connection (Wi-Fi, Ethernet, a VPN, the virtual adapters that Docker or WSL add), **Settings → Phone and browser** names the one I open on and why. Open the **Network adapter** list to pick another: I mark the virtual ones, which a phone usually can't reach, and the ones that are a VPN (everyone on that VPN could reach me, though they still need your passcode). Changing it while access is on opens me at the new address and signs the devices out, and they sign in again. Leave it on **Let Bunny pick** unless the address I show doesn't work from your phone.

<p align="center"><img src="docs/images/phone-adapter.png" alt="Settings, Phone and browser: the row naming the network adapter Bunny opens on, with a list to choose another" width="560" /> <img src="docs/images/phone-adapter-390.png" alt="The adapter row at phone width" width="240" /></p>

### 12. "Do this one in Claude Code" (removed in 0.1.19)
Claude Code and Codex CLI are no longer part of Bunny. Chats that work in a folder run on my own engine, the one they already used by default.
**You do:** nothing. A chat that was on Claude Code or Codex carries on here, with a line in the chat saying so, and everything it did is still in the transcript.
**You see:** the same chat on my engine. If you downloaded either program, **Settings → Usage and data** has a group, **Left over from Claude Code and Codex**, that says what is still on your PC and has one button, which signs out of Claude Code first and then deletes the downloaded programs. Nothing is deleted until you press it and confirm.

> - **Make Office files.** Ask for a Word, Excel or PowerPoint file and I create it.

---

## Everything I do

### I keep going until the job is done
I keep a task list and tell you "Still working · step 140". If a model gives up, another takes the task over: how long I wait first is yours to set under **Settings → How Bunny works → Wait for a first reply** (15, 30, 60, 90 or 120 seconds, or your own number from 10 to 600; 30 is the default; reasoning, image and video models get twice that, up to 600). I stop when it's finished, when you press **Stop**, or when I truly need you, and then I ask with a card.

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
Apps, games and landing pages open as **artifacts** beside the chat, each in its own sandbox, and every change is kept as a new version. **Artifacts** in the sidebar shows them all in one place, with search, and you can rename them. An HTML artifact also opens in Bunny's browser panel (desktop app): ask Bunny to try it, or paste its address there. In the panel it has a sandbox of its own and can load pictures and scripts from the web. When Bunny makes or changes an HTML page, the desktop app loads it off screen with no network and tries its number fields, so Bunny can repair script errors, NaN and the like. It cannot tell that a sum is wrong, and it presses no buttons.

### No folder needed, until there is
A chat needs no folder. When the work needs files or commands, I ask for one, and only your choice gives that chat its tools. The folder menu in the message box lists up to five folders you used before (on this PC only) and has **No folder**. I refuse a folder that is, or holds, Windows, the program folders, your whole user folder or my own data. A folder inside Windows or Program Files is not refused by this, so choose with care. On a whole drive I ask before every change, and only this PC can use that chat. I also refuse a command that names my own protected files; that stops careless commands only.

### Real coding, with a plan and an undo button
With a folder chosen I read your project, search it (regular expressions, file patterns, context lines), edit files (one change, every match, or several at once), run your tests and show my plan as a checklist. Every reply that changed files gets an **Undo file changes** button that puts them back exactly as they were. Changes made by commands I ran are not undone, and I say so. In the **Workbench**'s **Changes** tab, **Commit** takes a message and the files you tick and makes a local commit (I never push), and **Undo all** takes back every change I made to files in the chat, after telling you how much that is.

### I ask for what I need. Nicely.
When a job needs something I don't have yet (a folder to work in, controlling the desktop, building a new tool, finding a plugin) I say so with one card. One click and I carry on in the same reply.

<p align="center"><img src="docs/images/capability.png" alt="A card saying Bunny needs a folder, with the reason and the buttons Choose a folder and Not now" width="820" /></p>

### I bring friends, and I run your servers
**Helper agents** work in parallel and report back. Programs that keep running (a dev server, a watcher) get their own Terminal tab.

### Tidy answers
Long code arrives folded with **Show all**, **Copy** and **Save as artifact**. Tables, highlighting and Markdown render while I'm still typing.

<p align="center"><img src="docs/images/folded-code.png" alt="A 253-line script folded to a few lines with a Show all button" width="820" /></p>

### Keys that do things
**Ctrl+/** (**⌘+/** on a Mac) shows every keyboard shortcut; so does **Keyboard shortcuts** in the command palette (**Ctrl+K**) and in Settings → About. Open dialogs keep the keyboard inside them, **Esc** closes them, and focus goes back to the button that opened them. While editing a message, **Esc** cancels and **Ctrl+Enter** saves and resends.

### A first run that explains itself
A brand-new install shows a short card in the empty chat: what Bunny is, then three steps: pick a model (one on this PC, or your own key), choose a folder if you want, try a first message. The message box stays off until a model is connected, **Add a provider** opens Settings (beside the sidebar on a wide window; your draft stays), and the card goes at your first message or on **Hide this**.

### Questions in Bunny's own words
Every "are you sure?" is one dialog in Bunny's own look, with the action named on its button (**Delete chat**, **Remove provider**, **Add connector**). **Cancel** is on the left, has the focus, and always means stop. Deleting a chat that has its own copy of the project is one question with a tick box for the branch, off by default.

### I work with GitHub
Search repositories, read files, issues and pull requests (with their checks), open issues and pull requests, comment and clone private repositories. Anything that writes to GitHub, I ask first.

### Any model, from anywhere
ModelScope, SiliconFlow, Gitee AI, DeepSeek, Moonshot (Kimi), Zhipu (GLM), Alibaba Qwen, Groq, Together, Mistral, xAI, Fireworks, Cerebras, OpenAI, Anthropic, Google, OpenRouter, Nvidia, Vercel, GitHub Copilot, OpenCode and Ollama on your own machine. Where you paste an API key there is a **Get a key** link; GitHub Copilot, OpenCode and Ollama have none. Any other OpenAI-compatible server is one form away. When you first connect a provider, I tell you if my "free models only" filter is hiding some of its models, and show you all of them with one click.

<p align="center">
  <img src="docs/images/providers.png" alt="Popular providers such as Nvidia and OpenCode Console, each with a Connect or Sign in button" width="440" />
  <img src="docs/images/custom-provider.png" alt="The form to add a custom OpenAI-compatible provider" width="440" />
</p>

**When a model fails, Auto moves on.** With Auto on, if the model I picked has no credits, is busy, was removed or doesn't answer, I try the next best model for the job in the same message and carry on from what's already done, steps and screenshots included. The model chip shows the model being asked now, and the reply says which model answered and why the earlier one didn't (for example "no credits"). A model that has just refused rests for a while so I don't ask it first again; **Settings** has a switch for moving on when a model is busy. If every model fails, the chat says why and what to do next (add credits at that provider, check a key, or choose another model). A chat only takes a model as its own once that model has answered.

### Models that run on this PC
**Bunny local** runs models on your own PC, with no other app and no key. On the **Models** page (in the sidebar), under **On this PC**, choose **Set up Bunny local**. I download my runner program (llama.cpp, from GitHub) and check it against a fixed fingerprint. Then I offer two models to start with, Qwen3 4B and Granite 4.1 3B, from Hugging Face. Each one says whether it fits your PC's memory before you download it. Downloads are checked by fingerprint too, and they can pause and pick up where they stopped, also after a restart. Until you choose a folder, every download asks where to save it; the free space shown is that drive's. Uncensored and other third-party models can be used like the others: I show one warning before each such download. Auto never chooses one while you're online; when this PC has no internet, I answer with your chat's model if it runs on this PC, otherwise with a model from my list or another app on this PC, and I tell you which. Among my own offline models, I never pick a third-party or uncensored one, a file of your own, or one you found by search: it answers only when your chat is already on it, and if nothing else is here, I ask you to choose one. If none can start, your message waits until you're back online. If Wi-Fi or the cable is still connected but the internet behind it is down, I notice that after a request has failed. When you pick a model on this PC by hand, the chat stays with it: if it can't answer, I don't pass the chat to another model by myself. From a phone, I don't switch to an offline model because the network is gone, and I don't start one; a model already running on the PC can answer a chat that is set to it.

**Search Hugging Face** from the same page for a model that suits this PC. Each result shows who uploaded it, its licence and its size. I show only models that need no Hugging Face sign-in and have a published fingerprint, which I check after the download; models split into several files aren't shown. Whether one fits is an estimate until the file is here. A found model starts as chat only. After a download, I try the model on practice files in a folder of its own and turn its tools on only if it passes. You can cancel this, or start it yourself with **Check tools**. A model that passes can still be fooled. Searching and checking work only in my window, not from a phone.

On NVIDIA graphics cards I use the card; turn off **Use graphics card** to use only the processor, which is slower but works everywhere. **Memory and performance** shows the order I use: the graphics card, then memory. Two experimental choices sit there too. **Use the SSD too** can help a model start that fits neither the card nor memory; it can be very slow, and such a model answers without tools. **Share a model with the graphics card** offers Automatic, Split by layers, and Experts in memory for mixture-of-experts models. Changes take effect the next time a model starts; a start I make by myself uses neither. I send Bunny local models shorter messages: the memories that match, one line per skill and a small set of tools; the model can look up more. If the card runs out of memory as a model starts, I start it once more in memory only and tell you. **Keep my PC responsive** runs the model politely so your other apps stay quick. Turn it off only if answers are too slow. A model that nearly fills this PC's memory answers slowly, and I mark it before you download it. Your first message starts the model ("Starting your local model…"), and it stops by itself after the idle time you choose, or when you press **Stop now**. The runner only listens on this PC and needs a key only I hold. Phones and other devices can chat with it while it runs, but only my own window can set it up, start it or change it.

**Your own model files.** **Add a model from this PC…** takes any `.gguf` file, for example one from LM Studio. I use it where it is and never copy, change or delete it. I read it once before using it, and say so if it looks damaged. The add card shows the file's facts, whether it may not fit in memory, and its chat format. A format I don't know is shown as **Unknown chat format**, with **Show the template** so you can read it. **Don't add** is the main button. Tools are off for files you add until you switch them on for that model. I refuse files I can't run safely: anything that isn't a GGUF file, incomplete or split files, vision helper files, links, and files on network drives.

**Model folders and the download place.** Add folders and I list the model files in them, three folders deep counting the one you add. LM Studio's models folder is found automatically and listed first. Each folder has **Refresh** and **Remove**, and I only ever read them. **Change…** picks where I save the models I download. I save into a **Bunny models** folder there. When you change the place, I offer to move your models, checking each copy before I delete the old one, or to leave them where they are. A model folder can't be a network drive, a whole drive, a system folder, your profile folder or my own data. The download place also can't be Downloads, Desktop, a project folder, or a folder that overlaps your model folders. A USB drive can be the download place.

**Remove…**, then **Remove everything**, deletes the runner and the models I downloaded, wherever they are, and tells you about any I left behind. It never touches files or folders you added.

When a chat's model is a Bunny local model and you haven't chosen a checking model, Smart asks you before risky steps, because a small local model is a weak check. Choose a checking model in **Settings → Permissions** to let Smart decide.

### Sign in with GitHub or Google
Link your GitHub or Google account if you want. There's still no cloud account: your chats and keys stay on this computer.

<p align="center"><img src="docs/images/sign-in.png" alt="GitHub and Google sign-in in Settings" width="720" /></p>

### Claude Code and Codex CLI were removed (0.1.19)
Bunny no longer runs chats on Claude Code or Codex CLI, and nothing downloads them. Chats that used them continue on my own engine; the chat says so in one line and its messages, steps and checkpoints stay.

- **Settings → Usage and data → Left over from Claude Code and Codex** appears only while their downloaded programs or your Claude sign-in are still on this PC (a small dot on **Usage and data** says so). It lists exactly what is there, and its button asks you to confirm, signs out of Claude Code first, then deletes the downloaded programs and the saved login. If the sign-out fails nothing is deleted, and you can try again or delete anyway. It cannot be undone, and only Bunny's window can press it, not a phone.
- **The engine chip, the switch and the engine settings** are gone from the chat box and from Settings.

<p align="center"><img src="docs/images/engines-left-over.png" alt="Settings, Usage and data: the group &quot;Left over from Claude Code and Codex&quot;, saying what is still on this PC and offering one button to delete it" width="620" /></p>

<p align="center"><img src="docs/images/engines-moved-chat.png" alt="A chat that used Claude Code, with the one line saying it now runs on Bunny's own engine" width="620" /></p>



### Everything says Bunny
Plugins, skills and downloads from other apps are shown in my words: a `SKILL.md` is a skill file, a `CLAUDE.md` is my instructions. Plugins made in another app's layout install and work in me. Hooks and scripts made for other apps are listed and say plainly that they don't run in me yet.

### And, fine, a lot more
- **I read your documents:** PDF, Word (even ancient .doc), Excel, PowerPoint, OpenDocument, EPUB and RTF, plus the words inside pictures and scanned pages, using text recognition built into Windows. CSV and TSV files I read as a table, with the rows and columns counted; when I write one, the card says how many cells Excel would run as formulas.
- **I see pictures** with models that can, and read their text for models that can't.
- **I use a browser panel:** I open pages, read them, click and type, with you watching.
- **I can control the desktop** when you allow it: look at the screen, click, type and press keys.
- **I build my own tools** when nothing else fits: small scripts you read and approve before I save them.
- **I remember** lasting facts you share (read, change or remove them in **Settings → Memory**), and **I run tasks on a schedule** (**Schedules** in the sidebar).
- **A saved file I can't read is kept, not written over:** if your memory, projects, skills, scheduled tasks, usage counts, account details, connectors or model folders are damaged, I keep the entries I can read (or start that list afresh when I can read none), keep the old file in my data folder under a name ending in `.unreadable-` and the time, and show a card until you close it. If I can't save part of a chat, I say so in the chat.
- **If Bunny cannot read your settings**, a band at the top of Bunny's main page says so. Until you choose, Bunny asks before it does anything, Auto is off and scheduled tasks do not run. **Restore** brings back the last good copy; **Start fresh** goes back to what a new Bunny has. The old file is kept in Bunny's data folder. If it is your hooks, your connections or your own providers that cannot be read, the same band offers the same two choices. Until you choose, Auto asks before each step and computer use is off; adding and changing providers waits (connections and your own providers); and no hooks run (hooks).
- **Auto picks the model** for each message, moves on when one doesn't answer, and tells you who answered.
- **Branches, search, incognito chats, voice input, read-aloud, import and export.** A chat exports as Markdown, JSON or **PDF**.
- **Search everything** (**Ctrl+K**) finds chats, places, actions and settings.
- **Schedules at fixed times:** every day, weekdays or one weekday, and every schedule has **Run now** (in Bunny's window).
- **Usage:** **Settings → Usage and data** shows the last seven days as a chart.
- **Settings** is ten sections, with a search.
- **In the Windows app:** **Ctrl+N** starts a chat, **Ctrl+J** opens the **Workbench** and **Ctrl+B** hides the sidebar. While a chat has no folder, the Workbench's empty **Changes** tab has a **Choose a folder** button, the same picker as the folder button under the message box.
- **Projects** (in the sidebar): a folder and standing instructions that several chats share. You can also choose **Files Bunny always reads**: up to 10 text files, 32 KB each and 64 KB in all, sent to the model’s provider with every message in that project. A phone set to **Chats** only does not get them. Files in OneDrive, Dropbox or Google Drive folders inside your user folder are refused; a cloud drive with its own drive letter is not recognised, so do not add files from one.
- **Connectors (MCP), skills and plugins** for even more of me, including local connectors that run as a program on your PC (you confirm the exact command). They are on the **Tools** page, in the sidebar.
- **Gmail, Calendar and Drive** when you allow them at Google sign-in: I search and read mail, write drafts (sending always asks), see and add events, and read Docs and Sheets.
- **Your phone or another computer:** with **Allow other devices to open Bunny** on, a signed-in device reaches me on your network. You give each device a level from my window only: **Chats** (the default) or **Everything**. A device at Everything is signed out after 30 minutes idle (Chats: 2 hours). A chip in my top bar shows the devices signed in; there's no banner. The setting stays on after a restart, and on a different network, such as a café's Wi-Fi, I don't open myself again on my own.
- **What a phone may do:** a phone or other device set to **Everything** can give a chat tools, but only in a folder that was chosen in Bunny's window on this PC since Bunny was started. It can also use my terminal. From a device, replacing text across files always asks first, and a protected file (one that changes what other programs do, such as `.env`) is not changed at all: ask for that change in Bunny on your computer. Devices set to **Chats** have no tools and no switch for them.
- **Phones fit:** on a phone the chat top bar becomes a menu, the title, the devices chip and a more button; a bar at the bottom has **Chats**, **New**, **Artifacts** and **More**; Settings is a list that opens each section. In an open project, **Save** and **Cancel** appear once you change something. A schedule has **Run now**, a switch marked **On** or **Off** and its menu on a line of their own.
- **The + button** in my window offers **Files or pictures**, **Find a file on this PC** and **Take a screenshot**; you see what you picked before you send it. If it says **A file chooser is already open.** finish or close that one first; if it says **The file chooser didn't open; try again.** press + again. A file over 30 MB, or one that isn't a plain file, is skipped, and the message names it.
- **My browser, and your accounts:** before I click or type on a page I look at it first, and I look again after each step because the page changes. I stop at a CAPTCHA or a sign-in page and tell you, and I never solve a bot check or type a password. Actions that act for you on a site (posting, sending, liking, following, buying, deleting) always ask you first, in every mode. Signing in is yours: I stop at the sign-in page and you sign in yourself.
- **What I can do on a page:** I pick from a drop-down list, and fill several fields in one go (at most 20). Filling never sends the form, and I leave password, card and code fields for you and say which ones I left. A page with a password box counts as a sign-in page, so I type nothing on it. Filling several fields always asks first, in every mode, with one card that shows every field and its whole text. In **Accept edits** and **Auto** I also ask before typing a long text on a site your messages don't name; pieces I type on the same site in one reply count together. Your **Never** and **Ask** website rules cover my clicks and typing on a page, not only opening it. I can check the open page for accessibility problems and list them worst first; for any address that is not on this PC I ask once before doing it. I don't click a button that is switched off or has something on top of it: I tell you what is in the way. On a long page I say how much of it I read, and can look for words further down. I can wait up to 15 seconds for words to appear, and **Stop** ends the wait.
- **Try another way before asking, and always save what I can:** when a step fails (a command errors, a file or page will not open, a search finds nothing), I say what failed and try a different approach: another tool, another source, another method. For a web page that means my page-reading tool, then the browser panel, then the page's other public forms (a mobile or basic address, an embed address, the post's own address), then search results and news. I am told to try up to 4 different ways at one problem, and after 12 failed steps in a reply to stop, save what I have and tell you what I tried. If a site showed a CAPTCHA, a bot check or a sign-in page, I do not try that site's other addresses (mobile, basic, embed) for the same content, because that would be getting past it: I use other sources (search results, other sites) or tell you. Other addresses stay fine after an error, an empty page or a page that won't load. I say a site wants a sign-in only if a page I opened showed one, and I name it. What you asked me to make is always saved: if part is missing I save the rest and the raw data in the folder you named, with a section called "What is missing and why". The stop rules above do not change: I never get past a CAPTCHA or sign-in page, type a password, or post, send, like, follow, buy or delete without asking.
- **Tighter rows:** connectors, skills, plugins and the other lists take one row per item, with the switch on the same line.
- **Quick ask:** a light floating bar for a quick question, with the answer opening below it. It can search the web and read pages, cites its sources, and in the bar I can only search the web and read pages; I don't look at your files there (ask in a chat; the bar offers **Ask in Bunny**), and I can't change files or run anything. **Ctrl+Enter** opens the chat in me, and with no model connected it offers **Open Bunny settings**.
- **13 fonts and instant themes:** Inter, Source Sans 3, IBM Plex Sans, Atkinson Hyperlegible, Lexend, Nunito, Quicksand, Lora, Literata, Source Serif 4, Noto Serif, JetBrains Mono and IBM Plex Mono are built in. Changing the theme applies at once everywhere. Licences are under **Settings → About**.
- **Chats open without a reload:** Back and Forward work, and Ctrl-click a chat link to open it the way your browser would.
- **Settings stay put:** what you change is kept after a restart, and each Settings section shows only its own settings.

---

## The house rules

You decide what I may do. I'll grumble, but I'll obey.

| Mode | What I do |
|---|---|
| **Manual** | I ask before every edit, command or click |
| **Accept edits** | I make file edits; commands and desktop clicks still ask |
| **Auto** | I work on my own; I still ask before building a new tool, setting up a schedule that changes things, adding a local connector, or sending email |
| **Plan** | I only look, and propose a plan |

**Permission rules** go further: in **Settings → Permissions** you can tell me "always allow `npm test*`", "always ask before `git push*`" or "never touch `secrets/**`", for every folder or just one. A **Never** rule always wins, Plan mode still means look-only, and **Try a command** shows what I'd do without running anything. The rules are a guard rail against my mistakes, not a sandbox.

<p align="center">
  <img src="docs/images/permission-rules.png" alt="Settings, Permissions: permission rules with Never, Ask and Allow lists" width="440" />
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

## New in v0.1.28

Repairs, and clearer words when something goes wrong.

- **A refused file no longer costs you the message.** If a file is too large or can't be read, your words and the file go back into the message box, and no other model answers without it. More than 8 files on one message is said before sending.
- **Long chats open quickly.** On our test PC, a chat with 1,000 short messages took 17 seconds to open, and again after each message you sent. It now takes about half a second.
- **After a broken connection, the page shows what was already written**, and Stop reacts at once.
- **Typing a command such as /help while I answer** no longer removes the reply or a waiting question. If I can't show a question or permission card, the notice stays until the reply ends or you press Stop.
- **I tell you when one of my own files is damaged or can't be read,** instead of quietly starting with an empty one. A damaged file is kept. For your settings, hooks, connections and own providers I keep a last good copy: restore it, or start fresh.
- **If part of a chat can't be saved, the chat says so.**
- **On a phone,** the model has its own row in the message box with larger buttons below it, projects and schedules are easier to use, and empty pages say what to do next.
- **The Changes panel offers "Choose a folder"** when a chat has none.

## New in v0.1.27

A small update with one repair. A message you send while I'm still answering now gets its whole reply on the page, and a fault on the page or a broken connection to me no longer sends your message a second time by itself. A message that never arrived goes back into the box.

## New in v0.1.26

### The Artifacts page

Every artifact is a card. Sort them, show only old ones or one kind, or group them by chat. The star keeps one safe: a group delete never takes it. The bin deletes one, with 10 seconds to Undo; a starred one asks first. **Select** deletes several after one question, on the PC only, and that cannot be undone. A card with more than one version opens them, to open or make one current. A page or drawing without a picture yet says "No picture yet". Private chats save no artifacts.

### Pasting and dropping

Paste a copied picture into the message box with Ctrl+V, or drag files onto it. Up to 8 files a message, pictures included. Pasting takes pictures only; for other files, drag them or use **+**.

### Writing while I work

A message you send while a reply is still being written waits in line and goes when the reply ends. Stop, or a failed reply, puts it back in the box.

### The key mark

**not used yet** beside a provider means no reply has proved the key yet. **can’t be checked** means a reply would prove nothing: if your chats work, there is nothing to do. **key refused** means the provider turned the key down: use **Change key**.

## New in v0.1.15

> These came in v0.1.15.

- **QR codes.** Ask me for a QR code of a link or a note and I save it as a new .png or .svg picture in your folder. The card shows the exact text first, up to 1,500 characters, and I never replace a file with one.
- **Office files.** Ask me for a Word, Excel or PowerPoint file and I make it.
- **Quick ask that just works.** When a model ignores its tools I run one web search myself; the bar names the tools it really has. (Searching files is done in a Bunny chat; the Quick ask bar offers an **Ask in Bunny** button for it.)
### Your project's instruction files
A folder can carry `AGENTS.md` or `CLAUDE.md` (and Cursor's `.cursorrules`, read as it is, and `.cursor/rules` files marked `alwaysApply`, which I add after the main file). The first time you open such a folder in a chat, I show them in a card instead of quietly obeying them: **Read** shows the text, **Follow them** uses it, and **Not now** asks again later.

Once you follow a folder, **Bunny gets the text you were shown**, and does not read the files by itself. If somebody edits a file afterwards, the Working folder card says **changed since it was read** and keeps using the old text until you choose **Read again**, which shows the difference first; **Use the new text** or **Keep the old text** then decides. A file that isn't used is listed as such, and **Ask me again for this folder** forgets your answer. Only my own window can answer, not a phone.

<p align="center"><img src="docs/images/folder-trust.png" alt="The card &quot;Trust this folder?&quot; with two separate questions: follow the folder's instruction files, and run in Auto here" width="700" /></p>

The same card asks a second question, **Run in Auto here?**: **Trust this folder for Auto** lets commands and changes run without asking you, unless Bunny's check stops them or a rule asks, and **Not now, ask me each time** keeps asking. You can change it any time in **Settings → Permissions**, under **Trusted folders**.

<p align="center"><img src="docs/images/project-instructions-changed.png" alt="The Working folder card's Project instructions block, with AGENTS.md marked &quot;changed since it was read&quot;" width="700" /></p>
- **Rewind.** A list of a chat's checkpoints, one per reply that changed files, so you can go back further than one reply and see what each step restores before you confirm.
- **A clearer Settings,** after every setting has been checked to work, stick and read clearly.

---

## Get started (I'll wait. Not long.)

**Download for Windows**

Grab the **Bunny-AI-Setup** installer from the [latest release](../../releases/latest), run it, open **Models** in the sidebar, connect a model (Nvidia and OpenRouter have free ones), and say hi.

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
