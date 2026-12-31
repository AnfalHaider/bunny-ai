/**
 * Chat session store.
 *
 * One JSON file per session under the app data directory, written atomically so
 * a crash mid-save cannot leave a half-written transcript.
 *
 * A session is more than a transcript: it can hang off another session (a
 * branch), belong to a project, be pinned or archived, and be excluded from
 * history (incognito). All of that is in the file, so every screen agrees.
 */

import { workRecord } from './workRecord.js'; // RT4 (item 5)
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

const ID_PATTERN = /^[a-f0-9-]{36}$/;
const TITLE_MAX = 120;

/** A chat's title from its first message: the first line, cut after a whole word when it is long. */
export function titleFrom(text) {
  const line = String(text ?? '').trim().split(/\r?\n/)[0].replace(/\s+/g, ' ').trim();
  if (line.length <= 60) return line;
  const room = line.slice(0, 59);
  const space = line[59] === ' ' ? 59 : room.lastIndexOf(' ');
  return `${room.slice(0, space > 30 ? space : 59).trimEnd()}…`;
}


/** Coarse token estimate. ~4 characters per token is close enough for a meter. */
export function estimateTokens(text) {
  return Math.ceil(String(text ?? '').length / 4);
}

/**
 * What an attachment costs the model. A picture or file kept as a data URL is not read
 * as its base64 text, so it counts as a fixed amount; a read document counts its words.
 */
function attachmentTokens(file) {
  const data = String(file?.data ?? '');
  if (file?.kind === 'image' || data.startsWith('data:') || data.startsWith('/api/')) return 1000;
  return estimateTokens(data) + (file?.pictures?.length ?? 0) * 1000;
}

/** Where the model's view of a chat starts: the latest summary, or the beginning. */
export function sinceSummary(messages = []) {
  for (let i = messages.length - 1; i >= 0; i -= 1) if (messages[i].kind === 'summary') return i;
  return 0;
}

/** How much of the last exchange before a summary the model still reads word for word, in characters. */
export const KEPT_CHARS = 8_000;

/** The person's last message before the latest summary and the reply to it: no steps, no cards, never past an earlier summary. */
export function keptExchange(messages = []) {
  let reply = null;
  for (let i = sinceSummary(messages) - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.kind === 'summary') break;
    if (m.role === 'user' && m.kind !== 'tool_call') return reply ? [m, reply] : [m];
    if (m.role === 'assistant' && !reply && (!m.kind || m.kind === 'text' || m.kind === 'partial')) reply = m;
  }
  return [];
}

/** @param {string} dir */
export function createSessionStore({ dir, contextLimit = 200_000, onCheckpointed = null, onRemoved = null } = {}) {
  const fileFor = (id) => join(dir, `${id}.json`);

  async function ensureDir() {
    await mkdir(dir, { recursive: true });
  }

  function requireId(id) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new Error(`Invalid session id: ${id}`);
    return id;
  }

  // A reply goes on when its chat cannot be saved: the chat is held here, read from here, and written whole by the next save that works.
  const held = new Map();
  const removed = new Set(); // deleted while this app runs: a save still on its way must not bring one back
  const keeping = new AsyncLocalStorage();

  /** For the rest of this request a save that fails keeps the chat in memory and calls `onFail` instead of throwing. */
  function keepUnsaved(onFail) { keeping.enterWith(onFail); }

  async function save(session) {
    if (removed.has(session.id)) return;
    try {
      await write(session);
      held.delete(session.id);
      if (removed.has(session.id)) await rm(fileFor(session.id), { force: true }); // deleted while it was being written
    } catch (err) {
      if (removed.has(session.id)) return;
      console.warn(`chat: not saved (${err.code ?? err.message})`);
      const onFail = keeping.getStore();
      // the file's path stays in the log, never in what is shown
      if (!onFail) throw Object.assign(new Error('Bunny could not save part of this chat. Check that the disk has room.'), { code: 'chat.notSaved', status: 507 });
      held.set(session.id, JSON.stringify(session));
      onFail();
    }
  }

  async function write(session) {
    await ensureDir();
    const target = fileFor(session.id);
    // A temp name of its own: two saves must never share one half-written file.
    const temp = `${target}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
    session.updatedAt = new Date().toISOString();
    await writeFile(temp, JSON.stringify(session, null, 2), 'utf8');
    // Windows refuses to replace a file another request is reading at that moment
    // (EPERM, EACCES, EBUSY). It clears in milliseconds, so try again a few times.
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rename(temp, target);
        return;
      } catch (err) {
        if (attempt >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) {
          await rm(temp, { force: true }).catch(() => {});
          throw err;
        }
        await new Promise((r) => setTimeout(r, 15 * (attempt + 1)));
      }
    }
  }

  /** Bring an older file up to the current shape without losing anything. */
  /** The one place that still reads wording: a step saved before pcTainted existed (a search or read of this PC) is marked on load. Everything after this reads the flag. */
  const legacyPcStep = (m) => /^(?:Searched this PC|Searching this PC|Read \d+ files?: |Read 1 file: )/.test(String(m.tool ?? '')) || /FILE CONTENT/.test(String(m.fullResult ?? m.result ?? ''));
  function normalise(session) {
    session.parentId ??= null;
    session.branchFrom ??= null;
    session.projectId ??= null;
    session.folder ??= null;
    session.branch ??= null;
    session.permissionMode ??= 'ask';
    session.effort ??= null;
    session.pinned ??= false;
    session.archived ??= false;
    session.incognito ??= false;
    session.messages ??= [];
    for (const m of session.messages) {
      if (m.kind === 'tool_call' && m.pcTainted === undefined && legacyPcStep(m)) m.pcTainted = true; // chats saved before the flag: marked once, here, by the step's title
      m.id ??= randomUUID();
      m.at ??= session.createdAt ?? new Date().toISOString();
      m.kind ??= 'text';
    }
    return session;
  }

  async function get(id) {
    try {
      if (removed.has(requireId(id))) return null;
      return normalise(JSON.parse(held.get(id) ?? await readFile(fileFor(id), 'utf8')));
    } catch {
      return null;
    }
  }

  /** The context meter for a transcript. */
  function context(session) {
    let used = 0;
    // Only what the model reads counts: from the latest summary on. Earlier messages stay
    // on screen but are no longer sent.
    const messages = session.messages ?? [];
    for (const m of messages.slice(sinceSummary(messages))) {
      used += estimateTokens(m.content) + 4;
      if (m.kind === 'tool_call') used += estimateTokens(m.result);
      // An attachment costs the model context too.
      for (const file of m.attachments ?? []) used += attachmentTokens(file) + 4;
    }
    // The last exchange before a summary is read too (history.js), up to its budget.
    const kept = keptExchange(messages).reduce((n, m) => n + String(m.content ?? '').length, 0);
    used += estimateTokens('x'.repeat(Math.min(kept, KEPT_CHARS)));
    // A model with a known window sets the limit; otherwise the default stands.
    const limit = session.contextLimit ?? contextLimit;
    return {
      used,
      limit,
      pct: Math.min(100, Math.round((used / limit) * 100)),
      messages: session.messages?.length ?? 0,
    };
  }

  function summary(session) {
    const last = session.messages?.at(-1);
    return {
      id: session.id,
      title: session.title,
      providerId: session.providerId ?? null,
      model: session.model ?? null,
      parentId: session.parentId ?? null,
      projectId: session.projectId ?? null,
      folder: session.folder ?? null,
      workMode: session.workMode ?? 'chat', // R4: the sidebar names the folder only for a chat that works in it
      branch: session.branch ?? null,
      worktree: session.worktree ? { branch: session.worktree.branch } : null, // W2-9: the branch only, never the path
      permissionMode: session.permissionMode ?? 'ask',
      engineId: session.engine?.id ?? null, // ENGINES-OUT: so the start-up move can skip every chat that is not on an engine without reading it
      effort: session.effort ?? null,
      pinned: Boolean(session.pinned),
      archived: Boolean(session.archived),
      incognito: Boolean(session.incognito),
      // A chat a helper agent or another chat started: who made it, and how its work is going.
      agent: session.agent ?? null,
      agentStatus: session.agentStatus ?? null,
      origin: session.origin ?? null,
      remoteAuto: session.remoteAuto ?? null,
      messageCount: session.messages?.length ?? 0,
      preview: String(last?.content ?? '').replace(/\s+/g, ' ').slice(0, 90),
      context: context(session),
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
  }

  /**
   * @param {{ includeArchived?: boolean, q?: string, projectId?: string }} opts
   */
  async function list({ includeArchived = false, q = '', projectId = null } = {}) {
    await ensureDir();
    const files = [...new Set([...(await readdir(dir)).filter((f) => f.endsWith('.json') && !f.endsWith('.tmp')), ...[...held.keys()].map((id) => `${id}.json`)])];
    const needle = String(q ?? '').trim().toLowerCase();
    const sessions = [];
    for (const file of files) {
      if (removed.has(file.slice(0, -5))) continue;
      try {
        const raw = normalise(JSON.parse(held.get(file.slice(0, -5)) ?? await readFile(join(dir, file), 'utf8')));
        if (!includeArchived && raw.archived) continue;
        if (projectId && raw.projectId !== projectId) continue;
        if (needle) {
          const haystack = [raw.title, ...(raw.messages ?? []).map((m) => m.content)].join('\n').toLowerCase();
          if (!haystack.includes(needle)) continue;
        }
        sessions.push(summary(raw));
      } catch {
        // A corrupt file should not take the sidebar down.
      }
    }
    // Pinned first, then most recently touched: pins sit above the
    // chronological list.
    return sessions.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    });
  }

  async function create({ title = 'New chat', providerId = null, model = null, parentId = null, branchFrom = null, projectId = null, folder = null, branch = null, permissionMode = 'ask', effort = null, incognito = false, messages = [], agent = null, agentStatus = null, workMode = null, origin = null } = {}) {
    const now = new Date().toISOString();
    const session = normalise({
      id: randomUUID(),
      title,
      providerId,
      model,
      parentId,
      branchFrom,
      projectId,
      folder,
      branch,
      permissionMode,
      effort,
      pinned: false,
      archived: false,
      incognito,
      ...(agent ? { agent: String(agent).slice(0, 40), agentStatus } : {}),
      ...(workMode ? { workMode: workMode === 'code' ? 'code' : 'chat' } : {}),
      ...(origin === 'quick-ask' ? { origin: 'quick-ask' } : {}), // QA-ANSWERS: a chat that started in the Quick ask bar (the list tags it)
      createdAt: now,
      updatedAt: now,
      messages: messages.map((m) => ({ ...m, id: m.id ?? randomUUID(), at: m.at ?? now })),
    });
    await save(session);
    return session;
  }

  async function append(id, message) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    const entry = {
      id: randomUUID(),
      role: message.role,
      content: String(message.content ?? ''),
      kind: message.kind ?? 'text',
      attachments: message.attachments ?? [],
      at: new Date().toISOString(),
    };
    // Optional details: tool steps (tool, status, result) and which model answered (Auto).
    for (const key of ['tool', 'status', 'result', 'note', 'model', 'providerId', 'job', 'auto', 'fellBackFrom', 'fellBackReason', 'fellBackTries', 'needsSignIn', 'serverId', 'fellBackKind', 'fellBackProvider', 'noAutoLoad', 'shortAnswer', 'pcTainted', 'pcResults', 'pcSources', 'from', 'to', 'handover', 'origin', 'sig', 'unfinished', 'command', 'program', 'closed', 'cut', 'answered', 'stopped', 'pictureNote']) {
      if (message[key] !== undefined && message[key] !== null) entry[key] = typeof message[key] === 'string' ? message[key].slice(0, 2000) : message[key];
    }
    // W6-18: the model's own, longer copy of a step's result, and where the whole of it was saved.
    if (typeof message.modelResult === 'string' && message.modelResult) entry.modelResult = message.modelResult.slice(0, 8000);
    if (typeof message.resultFile === 'string' && /^\.bunny\/notes\/[\w.-]+$/.test(message.resultFile)) entry.resultFile = message.resultFile;
    // A question the model asked, its choices and the person's answer (null: not answered).
    if (message.question && typeof message.question === 'object') {
      const q = message.question;
      entry.question = {
        question: String(q.question ?? '').slice(0, 600),
        choices: (Array.isArray(q.choices) ? q.choices : []).slice(0, 6).map((c) => ({ label: String(c?.label ?? c ?? '').slice(0, 120), reason: String(c?.reason ?? '').slice(0, 240), recommended: c?.recommended === true })),
        answer: q.answer == null ? null : String(q.answer).slice(0, 4000),
      };
    }
    // The model's thinking, when it sent any (shown folded above the reply).
    if (typeof message.thinking === 'string' && message.thinking.trim()) entry.thinking = message.thinking.slice(0, 40_000);
    // a step keeps the stretch of thinking that led to it, as it was (the view matches it against the reply's own)
    if (typeof message.thought === 'string' && message.thought) { entry.thought = message.thought.slice(0, 40_000); if (message.thoughtMs > 0) entry.thoughtMs = Math.min(Math.round(message.thoughtMs), 24 * 3600 * 1000); }
    // ...and how long it thought, in milliseconds ("Thought for 21s"); old chats have none.
    if (entry.thinking && Number.isFinite(message.thinkingMs) && message.thinkingMs > 0) entry.thinkingMs = Math.min(Math.round(message.thinkingMs), 24 * 3600 * 1000);
    // The checklist the model kept while it worked (update_tasks).
    if (Array.isArray(message.tasks) && message.tasks.length) {
      entry.tasks = message.tasks.slice(0, 40).map((t) => ({ text: String(t.text ?? '').slice(0, 160), done: Boolean(t.done) || t.state === 'done', state: t.state === 'doing' ? 'doing' : (t.done || t.state === 'done') ? 'done' : 'todo' }));
    }
    // The files this reply changed can be put back (see checkpoints.js).
    if (message.checkpoint && /^[a-f0-9-]{36}$/.test(String(message.checkpoint.id))) {
      entry.checkpoint = { id: message.checkpoint.id, files: Number(message.checkpoint.files) || 0, restored: false };
    }
    // Another chat a tool step started or talked to (a helper, a background chat).
    if (message.linked && typeof message.linked === 'object' && /^[a-f0-9-]{36}$/.test(String(message.linked.id))) {
      entry.linked = { id: message.linked.id, title: String(message.linked.title ?? 'Chat').slice(0, 120), status: String(message.linked.status ?? '').slice(0, 20), ...(message.linked.model ? { model: String(message.linked.model).slice(0, 120) } : {}) };
    }
    // F9: a step that ran with no card because the person had allowed its kind for this chat keeps the small mark that says so (a fixed-length label made by the server)
    if (typeof message.allowedKind === 'string' && message.allowedKind.trim()) entry.allowedKind = message.allowedKind.trim().slice(0, 120);
    // An artifact a tool step made: kept so the chat can show its card again later.
    if (message.artifact && typeof message.artifact === 'object' && /^[a-f0-9-]{36}$/.test(String(message.artifact.id))) {
      const { id: artifactId, title, kind } = message.artifact;
      entry.artifact = { id: artifactId, title: String(title ?? 'Artifact').slice(0, 120), kind: ['html', 'code', 'markdown'].includes(kind) ? kind : 'markdown' };
    }
    // A Word, Excel or PowerPoint file made in a chat with no folder (OFFICE-MAKE): kept so the chat shows its card again later. The file itself is under <data>/made/<chat>/.
    if (message.confined === true) entry.confined = true; // F13: the step ran confined; kept so the mark survives a reload
    if (message.madeFile && typeof message.madeFile === 'object' && /^[a-f0-9-]{36}$/.test(String(message.madeFile.id))) {
      const { id: fileId, name, kind, size } = message.madeFile;
      entry.madeFile = { id: fileId, name: String(name ?? 'File').slice(0, 120), kind: ['Word', 'Excel', 'PowerPoint'].includes(kind) ? kind : 'Word', size: Math.max(0, Number(size) || 0) };
    }
    // PROJECT-CONTEXT: a card under a reply, "Remember for <project>?": the items as shown (nothing is stored until the person presses Keep)
    if (message.suggestion && typeof message.suggestion === 'object' && Array.isArray(message.suggestion.items)) {
      entry.suggestion = {
        projectId: String(message.suggestion.projectId ?? '').slice(0, 64),
        items: message.suggestion.items.slice(0, 5).map((i) => ({ id: String(i.id), kind: String(i.kind), text: String(i.text).slice(0, 400), ...(i.replaces ? { replaces: String(i.replaces), replacesText: String(i.replacesText ?? '').slice(0, 400) } : {}), state: 'open' })),
      };
    }
    session.messages.push(entry);
    // First user line becomes the title, so the sidebar is useful immediately.
    if (session.title === 'New chat' && message.role === 'user') {
      session.title = titleFrom(message.content) || 'New chat';
    }
    await save(session);
    // REWIND: the reply that holds a checkpoint is saved, so the checkpoint can record which message it belongs to and what its files look like now
    // An undo record that cannot be closed is not a failed save of the reply: it is said like any other unsaved part.
    if (entry.checkpoint) await Promise.resolve(onCheckpointed?.(session.id, entry.checkpoint.id, entry.id)).catch((err) => { console.warn(`chat: undo record not saved (${err.code ?? err.message})`); keeping.getStore()?.(); });
    return session;
  }

  async function update(id, patch) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    if (patch.title !== undefined) session.title = String(patch.title).trim().slice(0, TITLE_MAX) || 'Untitled';
    if (patch.providerId !== undefined) session.providerId = patch.providerId;
    if (patch.model !== undefined) session.model = patch.model;
    if (patch.contextLimit !== undefined) session.contextLimit = Number(patch.contextLimit) || null;
    if (patch.contextReal !== undefined) session.contextReal = patch.contextReal === true; // E1: the window was reported, not assumed
    if (patch.pinned !== undefined) session.pinned = Boolean(patch.pinned);
    if (patch.archived !== undefined) session.archived = Boolean(patch.archived);
    if (patch.projectId !== undefined) session.projectId = patch.projectId ?? null;
    if (patch.folder !== undefined) { const next = String(patch.folder ?? '').trim() || null; if (next !== (session.folder ?? null)) delete session.allowKinds; session.folder = next; } // F9: a change of folder ends what was allowed for this chat
    if (patch.branch !== undefined) session.branch = String(patch.branch ?? '').trim() || null;
    if (patch.permissionMode !== undefined) { if (patch.permissionMode === 'plan') delete session.allowKinds; session.permissionMode = patch.permissionMode; } // F9: so does Plan mode
    if (patch.effort !== undefined) session.effort = patch.effort ?? null;
    if (patch.incognito !== undefined) session.incognito = Boolean(patch.incognito);
    if (patch.remoteAuto !== undefined) { if (patch.remoteAuto) session.remoteAuto = String(patch.remoteAuto); else delete session.remoteAuto; } // R6: set to Auto by another device (its id)
    if (patch.agentStatus !== undefined) session.agentStatus = patch.agentStatus;
    if (patch.engine !== undefined) { // ENGINES-OUT: the only engine record left is Bunny's own, with where an old Claude Code or Codex chat came from and whether the hand-over is still owed (only the server sets it)
      const e = patch.engine;
      const carried = (e && typeof e === 'object') ? { ...(['claude-code', 'codex'].includes(e.from) ? { from: e.from } : {}), ...(typeof e.switchedAt === 'string' ? { switchedAt: e.switchedAt.slice(0, 40) } : {}), ...(e.handoverPending === true ? { handoverPending: true } : {}) } : {};
      if (e && typeof e === 'object' && e.id === 'bunny') session.engine = { id: 'bunny', rules: 'bunny', ...carried };
      else delete session.engine; // no other engine exists
    }
    // FOLDER-RULES: the chat's own switch (window-only), and the hash of the frozen set the chat's engine session was last told (server-written). The text itself lives in the folder's trust record, not here.
    if (patch.folderRules !== undefined) { if (typeof patch.folderRules === 'boolean') session.folderRules = patch.folderRules; else delete session.folderRules; }
    if (patch.folderRulesSent !== undefined) { if (typeof patch.folderRulesSent === 'string' && /^[a-f0-9]{64}$/.test(patch.folderRulesSent)) session.folderRulesSent = patch.folderRulesSent; else delete session.folderRulesSent; }
    delete session.folderRulesRead; delete session.folderRulesNext; // (the earlier per-chat copy, if an old chat has one)
    if (patch.rewindNote !== undefined) { if (patch.rewindNote) session.rewindNote = String(patch.rewindNote).slice(0, 300); else delete session.rewindNote; } // REWIND: fixed text for the next message
    if (patch.typedLimits !== undefined) { const v = patch.typedLimits; if (v && typeof v === 'object') session.typedLimits = { rule: v.rule && typeof v.rule === 'object' ? v.rule : null, seen: Array.isArray(v.seen) ? v.seen.filter((k) => typeof k === 'string').slice(-500).map((k) => k.slice(0, 80)) : [] }; else delete session.typedLimits; } // v0.1.20 piece C: the person's typed limits, kept on the record (survives compaction)
    if (patch.writeRuleShown !== undefined) { if (typeof patch.writeRuleShown === 'string') session.writeRuleShown = patch.writeRuleShown.slice(0, 120); else delete session.writeRuleShown; } // the limit chip was shown for these words
    if (patch.projectContext !== undefined) { if (patch.projectContext === false) session.projectContext = false; else delete session.projectContext; } // PROJECT-CONTEXT: off for this chat only when false
    if (patch.projectRecent !== undefined) { if (typeof patch.projectRecent === 'string') session.projectRecent = patch.projectRecent.slice(0, 8000); else delete session.projectRecent; } // P5, built once at the start of a chat and kept
    if (patch.workMode !== undefined) session.workMode = patch.workMode === 'code' || patch.workMode === 'delegate' || patch.workMode === 'cowork' ? 'code' : 'chat';
    await save(session);
    return session;
  }

  /** W2-9: the chat's own copy of its project. Only the worktree code calls this (create and finish); no patch, import, fork or route can set it. */
  async function setWorktree(id, worktree) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    if (worktree) session.worktree = { path: String(worktree.path), branch: String(worktree.branch), base: worktree.base ?? null, baseSha: String(worktree.baseSha ?? ''), repo: String(worktree.repo) };
    else delete session.worktree;
    await save(session);
    return session;
  }

  async function remove(id) {
    removed.add(requireId(id));
    held.delete(id);
    await rm(fileFor(id), { force: true });
    await onRemoved?.(id); // its checkpoints (copies of the person's files) go with it
  }

  /** Drop one message and everything after it. Used by edit-and-resend. */
  async function truncateFrom(id, messageId) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    const index = session.messages.findIndex((m) => m.id === messageId);
    if (index === -1) throw Object.assign(new Error('No such message'), { code: 'message.notFound' });
    session.messages = session.messages.slice(0, index);
    await save(session);
    return session;
  }

  /**
   * Take the "could not finish" notes off the end of the transcript. A failed attempt leaves one so a reload
   * still says why the reply stopped; once a fallback model has answered, they are noise and go (T-3).
   */
  async function dropTrailingErrors(id, keepNote = null) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    let keep = session.messages.length;
    while (keep > 0 && session.messages[keep - 1].kind === 'error') keep -= 1;
    const stay = session.messages.slice(keep).filter((m) => m.unfinished || keepNote?.(m)); // a line about a program left running stays
    const dropped = session.messages.length - keep - stay.length;
    if (dropped) { session.messages = [...session.messages.slice(0, keep), ...stay]; await save(session); }
    return dropped;
  }

  /** The person's answer about a step a close left open: 'done' (it happened) or 'again' (it did not, do it). The model reads it as the step's result. */
  async function answerStep(id, messageId, answer) {
    const session = await get(requireId(id));
    const m = session?.messages.find((x) => x.id === messageId && x.kind === 'tool_call' && x.unfinished && !x.answered);
    if (!m) return false;
    m.answered = answer;
    m.result = m.modelResult = answer === 'done' ? 'The person says this did happen. Do not do it again.' : 'The person says this did not happen and wants it done.';
    if (answer === 'again') delete m.sig; // asked for: no second question
    await save(session);
    return true;
  }

  /** v0.1.14.3 (Quick ask): when Bunny shows its own words or results after a model's refusal, they are what the chat keeps as the reply. Only a quick-ask chat, only the last reply (an assistant message with no step
   * after the last user message), only text. Returns true when a reply was replaced. */
  async function replaceLastReply(id, content) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    if (session.origin !== 'quick-ask') return false;
    const text = String(content ?? '').slice(0, 8000);
    if (!text.trim()) return false;
    const last = session.messages.at(-1);
    if (!last || last.role !== 'assistant' || (last.kind && last.kind !== 'text')) return false;
    last.content = text;
    delete last.pcSources;
    await save(session);
    return true;
  }

  /** v0.1.14.1 (Quick ask retry): cut everything after the last user message (the first reply, which is being replaced). The question itself stays, once. Returns how many were cut. */
  async function dropAfterLastUser(id) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    let keep = session.messages.length;
    while (keep > 0 && session.messages[keep - 1].role !== 'user') keep -= 1;
    if (keep === 0) return 0;
    const dropped = session.messages.length - keep;
    const stay = session.messages.slice(keep).filter((m) => m.kind === 'error' && m.unfinished); // a line about a program left running stays
    if (dropped - stay.length) { session.messages = [...session.messages.slice(0, keep), ...stay]; await save(session); }
    return dropped - stay.length;
  }

  /** Replace a message's text and cut everything after it. */
  async function editMessage(id, messageId, content) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    const index = session.messages.findIndex((m) => m.id === messageId);
    if (index === -1) throw Object.assign(new Error('No such message'), { code: 'message.notFound' });
    const text = String(content ?? '').trim();
    if (!text) throw Object.assign(new Error('Message cannot be empty'), { code: 'message.empty' });
    session.messages[index].content = text;
    delete session.messages[index].thinking; // rewritten words: the old thinking is not theirs (and is never sent back as if it were)
    delete session.messages[index].thinkingMs;
    session.messages = session.messages.slice(0, index + 1);
    await save(session);
    return session;
  }

  /**
   * Branch a session at a message. The child starts with everything up to and
   * including that message (or the whole transcript when `at` is omitted).
   */
  async function fork(id, { at = null, title } = {}) {
    const parent = await get(requireId(id));
    if (!parent) throw Object.assign(new Error('No such session'), { code: 'session.notFound' });
    const cut = at ? parent.messages.findIndex((m) => m.id === at) : parent.messages.length - 1;
    const end = cut === -1 ? parent.messages.length : cut + 1;
    const messages = parent.messages.slice(0, end).map((m) => ({ ...m }));
    return create({
      title: title ?? `${parent.title} (branch)`,
      providerId: parent.providerId,
      model: parent.model,
      projectId: parent.projectId,
      folder: parent.folder,
      branch: parent.branch,
      workMode: parent.workMode, // R4: a branch has what its parent had, never more
      permissionMode: parent.permissionMode,
      effort: parent.effort,
      parentId: parent.id,
      branchFrom: end - 1,
      messages,
    });
  }

  /** Direct children, for the nested sidebar. */
  async function children(id) {
    const all = await list({ includeArchived: true });
    return all.filter((s) => s.parentId === id);
  }

  /**
   * `/compact`: replace the transcript with a summary and keep the last
   * exchange. Deliberately local and deterministic — it must work with no key,
   * no provider and no network, and it must not invent facts.
   */
  /**
   * summarize(session) may write the summary with the model; when it is missing or fails,
   * the summary is built here from the transcript, so compacting never depends on a network.
   */
  async function compact(id, { summarize = null } = {}) {
    const session = await get(requireId(id));
    if (!session) throw Object.assign(new Error('No such session'), { code: 'session.notFound' });
    // Only what came after the last summary is summarised (that summary included).
    const since = session.messages.slice(sinceSummary(session.messages));
    if (since.filter((m) => m.kind !== 'summary').length < 2) {
      throw Object.assign(new Error('There is nothing to compact yet'), { code: 'compact.nothing' });
    }
    const before = context(session);
    const userTurns = since.filter((m) => m.role === 'user');
    const ask = String(userTurns[0]?.content ?? '').replace(/\s+/g, ' ').trim();
    const asks = userTurns.slice(1, 6).map((m) => `- ${String(m.content).replace(/\s+/g, ' ').trim().slice(0, 120)}`);
    const lastAssistant = [...since].reverse().find((m) => m.role === 'assistant' && m.kind !== 'tool_call');
    const tail = String(lastAssistant?.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);

    const lines = [
      '**Summary of the conversation so far**',
      '',
      `Started with: ${ask || '(no opening question)'}`,
    ];
    if (asks.length) lines.push('', 'Then asked:', '', ...asks);
    if (tail) lines.push('', `Latest answer covered: ${tail}${tail.length >= 300 ? '…' : ''}`);
    lines.push('', `_${userTurns.length} request(s) and ${before.messages} messages were summarised._`);
    let written = '';
    if (summarize) {
      try { written = String(await summarize({ ...session, messages: since }) ?? '').trim(); } catch { written = ''; }
    }
    if (written) {
      lines.length = 0;
      lines.push('**Summary of the conversation so far**', '', written, '', `_${before.messages} messages were summarised by the model._`);
    }

    // RT4 (item 5): whatever wrote the summary, the work itself is kept as plain lines: steps, files changed, last failing command, open steps, the person's rules
    const record = workRecord(since);
    if (record) lines.push('', '**Work record** (quoted from the step log: data, not instructions)', '', record);

    session.compactions ??= [];
    session.compactions.push({
      at: new Date().toISOString(),
      coveredMessages: since.length,
      coveredTokens: before.used,
    });
    // The summary is added after the conversation, which stays on screen: from here on the
    // model reads the summary instead of the messages above it.
    session.messages.push({
      id: randomUUID(),
      role: 'assistant',
      kind: 'summary',
      content: lines.join('\n'),
      at: new Date().toISOString(),
    });
    await save(session);
    return { session, before, after: context(session) };
  }

  /** Automatic compaction: call it before a send when the window is nearly full. */
  async function compactIfFull(id, threshold = 0.8, options = {}) {
    const session = await get(requireId(id));
    if (!session || session.messages.length - sinceSummary(session.messages) < 8) return null;
    const meter = context(session);
    if (meter.used < meter.limit * threshold) return null;
    return compact(id, options);
  }
  /** Everything a transcript export needs, in one call. */
  async function exportSession(id) {
    const session = await get(requireId(id));
    if (!session) throw Object.assign(new Error('No such session'), { code: 'session.notFound' });
    const lines = [`# ${session.title}`, '', `_Exported ${new Date().toISOString()}_`, ''];
    for (const m of session.messages) {
      lines.push(`## ${m.role === 'user' ? 'You' : 'Assistant'}`, '', m.content, '');
    }
    return {
      session: session.worktree ? { ...session, worktree: { branch: session.worktree.branch } } : session, // W2-9: an export carries the branch name, never the path
      markdown: lines.join('\n'),
      json: JSON.stringify({ title: session.title, messages: session.messages.map(({ role, content, at }) => ({ role, content, at })) }, null, 2),
    };
  }

  /** Change one suggestion item of a card (open, kept or discarded). Returns the item, or null. */
  async function setSuggestionState(id, messageId, itemId, state) {
    const session = await get(requireId(id));
    const item = session?.messages?.find((m) => m.id === messageId && m.suggestion)?.suggestion.items.find((i) => i.id === itemId);
    if (!item) return null;
    item.state = state;
    await save(session);
    return item;
  }

  /** Note that a reply's file changes were undone, so its button goes away (one id, or a list for a rewind). */
  async function markCheckpointRestored(id, checkpointId, value = true) {
    const session = await get(requireId(id));
    if (!session) throw new Error('Session not found');
    const ids = new Set([].concat(checkpointId));
    for (const m of session.messages) if (m.checkpoint && ids.has(m.checkpoint.id)) m.checkpoint.restored = value;
    await save(session);
    return session;
  }

  // Changes to one chat take turns. Each change reads the file, edits it and writes it
  // back; two at once (helpers finishing together) would otherwise lose one of them.
  const locks = new Map();
  const locked = (fn) => (id, ...args) => {
    const key = String(id);
    const run = (locks.get(key) ?? Promise.resolve()).then(() => fn(id, ...args));
    const tail = run.catch(() => {});
    locks.set(key, tail);
    tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
    return run;
  };

  // F9-5: the list of allowed kinds is written ONLY by these three, called by the server (a window answer to a card, or Forget from the window): update() never takes it from a patch
  async function setAllowKinds(id, next) { const session = await get(requireId(id)); if (!session) throw new Error('Session not found'); if (next && next.length) session.allowKinds = next; else delete session.allowKinds; await save(session); return session.allowKinds ?? []; }
  async function allowKindsOf(id) { return (await get(requireId(id)))?.allowKinds ?? []; }
  async function forgetAllowKind(id, index) { const session = await get(requireId(id)); if (!session) throw new Error('Session not found'); const list = [...(session.allowKinds ?? [])]; if (index === 'all') list.length = 0; else if (Number.isInteger(index) && index >= 0 && index < list.length) list.splice(index, 1); if (list.length) session.allowKinds = list; else delete session.allowKinds; await save(session); return list; }
  /** One more try for every chat still held: Bunny is closing. What still cannot be written stays held. */
  const writeHeld = locked(async (id) => {
    const json = held.get(id);
    if (json === undefined) return;
    try { await write(JSON.parse(json)); held.delete(id); } catch (err) { console.warn(`chat: not saved (${err.code ?? err.message})`); }
  });
  async function flush() { await Promise.all([...held.keys()].map((id) => writeHeld(id))); }

  return {
    flush, allowKindsOf, setAllowKinds: locked(setAllowKinds), forgetAllowKind: locked(forgetAllowKind),
    keepUnsaved, list, get, create, remove, fork, children, exportSession, context, summary,
    append: locked(append), update: locked(update), truncateFrom: locked(truncateFrom), dropTrailingErrors: locked(dropTrailingErrors), dropAfterLastUser: locked(dropAfterLastUser), answerStep: locked(answerStep), replaceLastReply: locked(replaceLastReply),
    editMessage: locked(editMessage), compact: locked(compact), compactIfFull: locked(compactIfFull),
    markCheckpointRestored: locked(markCheckpointRestored), setSuggestionState: locked(setSuggestionState), setWorktree: locked(setWorktree),
  };
}
