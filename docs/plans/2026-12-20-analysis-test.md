# Analysis test: Bunny reproduces the social media analyst's report (2026-12-20)

## The owner's words

> "after its complete, i want you to run a test, i want bunny AI to extract social media analytics exactly like social media analyst: salon complaint case does for me. run that test identify all deficiencies and fix them success for 0.1.17 is that it can recreate the result exactly as that session."

The question, asked by the Chief of Staff on 2026-12-20:

> The Social media analyst session collected its data with a browser signed in to Instagram, running scripts in the page over several days. Bunny has no browser yet; its own browser is item 3 on your plan. What should count as success for 0.1.17?

The owner's answer: **"Analysis test now (Recommended)"**:

> Ship 0.1.17 after the gate. Then give Bunny the comments already saved and check it reproduces the same counts (31/21/11/8/6/2 of 79), the charts and the report. Fix what fails as 0.1.17.1. The live Instagram collection becomes the pass mark for the browser release.

## What this means

- **v0.1.17** ships on its own gate and sign-offs, unchanged.
- **v0.1.17.1:** Bunny is given the analyst's saved data (comments and labels) from the case folder. It must reproduce:
  - the statement counts: 31 forced, 21 question or other, 11 boycott, 8 paid, 6 sympathy and 2 back the salon, of 79 comments, with 85% of likes on "forced";
  - the charts;
  - the report, as a DOCX or PDF with the same sections.

  "Exactly" means the same figures, the same charts and the same sections. Wording will differ, because a model never writes the same sentence twice.
- **The browser release** has one pass mark: live collection from Instagram, signed in, giving the same raw data.

## Data rules for the test

- The case folder holds a real legal case, with third parties' names and comments. Nothing from it goes into this repo, release notes, help or screenshots.
- Test files and transcripts stay outside the repo.
- The owner's real API keys are never copied into a test app.

## The objective, restated (the owner's word, 2026-12-20)

> "the objective is that bunny can perform all the tasks, we can change the case for example lets ask to it go through all the social media pages of Depilex Women, read comments and interactions of last 3 posts, and make a analytics report of reach, impact, sentiments, improvements etc."

So the test covers the whole task: collection, analysis and the report, not only the analysis.

**The main test, on the installed v0.1.17.** Bunny gets the task in the owner's words for public brand pages (Depilex Women, the last 3 posts). Bunny already has the tools for it:
- the browser panel (`browser_open`, `browser_read`, `browser_click`, `browser_type`);
- `web_search` and `read_url`;
- code mode for Python and charts.

**Yardstick.** The analyst's 20 Dec report sets the standard:
- the metrics: reach, engagement, timing, statement sentiment, themes, likes-weighted sentiment and recommendations;
- charts;
- a DOCX or PDF report.

**Sign-in.** Instagram and Facebook hide comments from visitors who aren't signed in. The owner signs in themselves in Bunny's browser panel; no session types a password.

**Chrome (the owner's word, 2026-12-20):** "i will sign in on my chrome, so bunny should do this excersie there."

v0.1.17 has no direct link to the owner's Chrome; checked in `src/`, which holds no Chrome or remote-debugging code. The only way Bunny can work in Chrome is `computer_use`, which sees the screen and clicks and types. So the run tests Bunny driving a signed-in Chrome through computer use. The Chief of Staff drives only Bunny's own window and never touches Chrome.

If computer use proves too slow or too blind, the fix is the browser release's driver attaching to the owner's own Chrome, like Claude in Chrome. That is a deficiency to record, not to work around during the run.

**Every deficiency** is listed with evidence and fixed in v0.1.17.x or the browser release, whichever fits. The saved-data run (above) stays as a second, fully checkable test.

## Where it runs (the owner's word, 2026-12-20)

> "i want the test to be run on the installed app, since it will have all the keys anyway."

This is a one-test exception to the standing rule that tests use an invented profile and never `%LOCALAPPDATA%\BunnyAI`. The rule is otherwise unchanged. How the exception works:

- The test runs in the owner's installed Bunny, after it has updated to v0.1.17, with the keys already there.
- The Chief of Staff drives the app window by computer use. No keys are read, copied or typed.
- The work folder is `C:\Work\bunny-analysis-test`. The test makes one new chat, which stays in the owner's profile.
- Screenshots and transcripts of the real profile stay on this machine, outside the repo. Deficiencies are written up in docs without case data.
