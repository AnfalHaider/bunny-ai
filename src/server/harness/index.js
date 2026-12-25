/**
 * v0.1.20 P0: the harness seam. app.js and chat.js call these hooks at fixed places and nothing else in the release edits those two files. Each hook lives in its own file, owned by one piece (see the spec,
 * docs/plans/2026-12-22-v0.1.20-spec.md). After P0 every hook is a no-op or returns what fixes-0120 did, so behaviour is unchanged.
 * `hooks` is one mutable object so a test can replace a hook and see it reach the model, the dispatcher or the end of the reply (test/harness-seam.test.js).
 *
 * ctx (built once per reply by app.js): { chatId, workMode, permissionMode, root, project, typed, model, providerId, vision, settings, readLog, offered, state }
 *   typed: the person's own typed messages, oldest first. offered: the tool definitions offered (set once they are assembled). state: scratch for the hooks: { checklist, tasks, asked, sources, limits, approvals }.
 */
import { startContext } from './startContext.js';
import { offeredTools } from './toolSet.js';
import { checkArgs } from './toolArgs.js';
import { buildChecklist, firstToolChoice, taskUpdate, finishCheck } from './checklist.js';
import { askGate, answered } from './askGate.js';
import { limitFor, limitGate, limitToolDefinitions } from './limits.js';
import { decide, recordAllow, judgeModel, approvalsFor, forgetChat } from './approvals.js';
import { researchGate, sawSource, uncitedLinks } from './research.js';
import { scopeFor, loadScoped, saveScoped } from './memoryScope.js';
import { afterTool } from './afterTool.js';

export const hooks = {
  startContext, offeredTools, checkArgs,
  buildChecklist, firstToolChoice, taskUpdate, finishCheck,
  askGate, answered,
  limitFor, limitGate, limitToolDefinitions,
  decide, recordAllow, judgeModel, approvalsFor, forgetChat,
  researchGate, sawSource, uncitedLinks,
  scopeFor, loadScoped, saveScoped,
  afterTool,
};
export const emptyState = () => ({ checklist: [], tasks: [], asked: [], sources: [], limits: null, limitsSeen: [], approvals: {}, refused: false });
