/**
 * Streaming chat against any OpenAI-compatible endpoint.
 *
 * Yields text deltas. The caller decides how to present them. A fake upstream
 * exists so the whole app can be exercised, and tested, without a real key.
 *
 * When tools are offered, the model may ask for one. The tool is run, its
 * result is put back into the conversation, and the model answers again — all
 * inside the same stream, so the person sees one continuous reply.
 */

import { SUMMARY_HEAD } from './history.js';
import { missesReasoning } from '../providers/reasoning.js';
import { createPictureSender } from './pictureFit.js';
import { createHash } from 'node:crypto';
import { ConnectError } from '../providers/errors.js';
import { clip } from './clip.js';
import { waitLimits } from './waitLimits.js';

const MAX_TOOL_ROUNDS = 4;

// W6-21: the most characters of one tool result the model reads (it was 8,000 for workspace tools).
export const RESULT_LIMIT = 50_000;

/** A numbered read cut to size: the same amount of the FILE as an unnumbered one (the "N: " prefixes are not counted), the start and the end kept, and the lines left out named. */
export function fitNumbered(s, limit = RESULT_LIMIT) {
  const lines = s.split('\n');
  const prefix = (l) => /^\d+: /.exec(l)?.[0].length ?? 0;
  const body = lines.reduce((n, l) => n + l.length - prefix(l) + 1, 0);
  if (body <= limit) return s;
  const headMax = Math.floor(limit * 0.25);
  const tailMax = limit - headMax - 400; // room for the note, so a result already fitted is not cut again
  let h = 0; let used = 0;
  while (h < lines.length && used + lines[h].length - prefix(lines[h]) + 1 <= headMax) { used += lines[h].length - prefix(lines[h]) + 1; h += 1; }
  let t = lines.length; used = 0;
  while (t > h && used + lines[t - 1].length - prefix(lines[t - 1]) + 1 <= tailMax) { used += lines[t - 1].length - prefix(lines[t - 1]) + 1; t -= 1; }
  const num = (l) => Number(/^(\d+): /.exec(l)?.[1]);
  const from = h > 0 ? num(lines[h - 1]) + 1 : num(lines[0]);
  const to = t < lines.length ? num(lines[t]) - 1 : num(lines[lines.length - 1]);
  if (!(from <= to) || h === 0 || t === lines.length) return `${clip(s, limit)}\n[Cut to ${limit} characters. A single very long line: read it in parts with a narrower tool, or run a command on it.]`; // one huge line: nothing to name
  return `${lines.slice(0, h).join('\n')}\n[Lines ${from} to ${to} were left out; read them with start_line ${from} and end_line ${to}.]\n${lines.slice(t).join('\n')}`;
}

/** A tool result fitted to the limit; what is left out is said, and how to get it. */
export function fitResult(name, text) {
  const s = String(text ?? '');
  if (name === 'read_file' && /^\d+: /.test(s)) return fitNumbered(s); // v0.1.21 L3: a numbered read is judged by the file's own characters, not the numbers
  if (s.length <= RESULT_LIMIT) return s;
  // W6-21: a result over 128 KB is never saved (the secret check cannot clear something that large), so do not say it is.
  const how = name === 'read_file' ? ' Read the rest with start_line and end_line.'
    : s.length > 128 * 1024 ? ' The whole output is too large to be saved: run the command again with a narrower filter (a path, a pattern, head or tail).'
      : ' The whole output is saved in .bunny/notes (the step says where): read_file it in parts.';
  return `${clip(s, RESULT_LIMIT)}
[Cut to ${RESULT_LIMIT} characters.${how}]`;
}

/** What the model is sent of one result: the usual limit, or about half of a smaller window's room (never under 4,000), saying what was left out. */
function fitToWindow(name, result, contextChars) {
  const limit = contextChars ? Math.min(RESULT_LIMIT, Math.max(4_000, Math.floor(contextChars / 2))) : RESULT_LIMIT;
  if (name === 'read_file' && /^\d+: /.test(result)) return fitNumbered(result, limit);
  if (limit === RESULT_LIMIT || result.length <= limit) return clip(result, RESULT_LIMIT);
  return `${clip(result, limit)}\n[Cut to ${limit} characters to fit this model. Ask for a narrower part: fewer lines, a path or a pattern.]`;
}

/** A call's arguments with the keys sorted, so the same call written in another order is seen as the same. Text that is not JSON stays as it is. */
function inOneOrder(raw) {
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  try { return JSON.stringify(sorted(JSON.parse(raw))); } catch { return String(raw); }
}

// How long a provider may stay silent before the chat gives up on it (T-3). Two limits, because they mean
// different things: waiting for the FIRST byte (30 s; 60 s for reasoning models and image or video jobs), and
// silence between chunks once the reply is streaming (60 s). Thinking tokens count as activity. These numbers
// are a starting point and the one place to tune them; tests inject small values with `stallMs`.
export const DEFAULT_STALL_MS = 30_000;
export const SLOW_FIRST_BYTE_MS = 60_000;
export const DEFAULT_GAP_MS = 60_000;
// Reasoning models (o-series, gpt-5, r1, anything named reason or think) and image or video jobs wait longer for a first byte.
const SLOW_MODEL = /reason|think|r1\b|image|video|dall-e|imagen|veo|sora|gpt-5|(^|[/:-])o[1-9](-|$)/i;
export const firstByteLimit = (model, setting, messages = null) => { const l = waitLimits(setting); return SLOW_MODEL.test(String(model ?? '')) || holdsPictures(messages) ? l.slowFirstMs : l.firstMs; }; // a request with pictures gets the longer wait, for any model // W4-9: setting = the person's wait, in seconds

/**
 * @param {{
 *   baseUrl: string,
 *   apiKey?: string,
 *   model: string,
 *   messages: Array<{role: string, content: any}>,
 *   signal?: AbortSignal,
 *   fetchImpl?: typeof fetch,
 *   fake?: boolean,
 *   tools?: Array<object> | null,
 *   runTool?: (call: {name: string, arguments: object}) => Promise<string>
 * }} opts
 * @returns {AsyncGenerator<string>}
 */
export async function* streamChat({
  baseUrl, apiKey, model, messages, signal, fetchImpl = globalThis.fetch,
  fake = false, tools = null, runTool = null, maxTokens = 4096, auth = null, stallMs, waitSeconds: waitSetting, onThinkingRefused = null,
  maxToolRounds = MAX_TOOL_ROUNDS, extraBody = null, parallel = null, onThinking = null,
  extendRounds = null, contextChars = 0, tokenBudget = 0, onLimit = null,
  onReplyEnd = null, onFinish = null, onCutOff = null, onToolsRefused = null, coreTools = null, noToolsNote = '',
  onShrink = null, shortHistory = false, onShort = null, onRetry = null, onOutOfRoom = null, onPictureFailed = null, onPictureAnswered = null, scale = undefined, pictureBlocked = false, pictureWords = false, retryWaits = RETRY_WAITS, sleep = abortableSleep, serverErrors = null, reasoningBack = null, startThinkingOff = false, onThinkingOff = null, firstToolChoice = null, // v0.1.20 P0: a tool name to force on round 0 only (the caller passes it only for a provider that supports tool_choice)
}) {
  if (fake) {
    // PV-3: with tools offered and a [[call tool {json}]] line in the person's message, the stand-in calls those tools through the real loop
    if (!(Array.isArray(tools) && tools.length && typeof runTool === 'function' && /\[\[call [\w-]+ /.test(lastUserText(messages)))) {
      yield* fakeStream(model, messages, signal);
      return;
    }
    fetchImpl = scriptedFetch;
  }

  const headers = { 'content-type': 'application/json', accept: 'text/event-stream' };
  if (apiKey) {
    headers.authorization = `Bearer ${apiKey}`;
    if (auth?.header) headers[auth.header] = apiKey;
    if (auth?.extra) Object.assign(headers, auth.extra);
  }

  const sender = createPictureSender({ baseUrl, scale }); // large pictures are made smaller on the way out, where the address asks for it
  sender.waitFor = (sentMessages) => stallMs ?? firstByteLimit(model, waitSetting, sentMessages); // judged on what is really sent
  // The conversation grows as tools are used, so it is copied rather than
  // mutated in place.
  const conversation = messages.map((m) => ({ ...m }));
  // Picture fallback: when a request that holds a picture gets no answer, a 5xx, or a refusal that names the picture, the same request is sent once more without it (and with a plain note to the model); later rounds of this reply send none.
  let pictureFailed = Boolean(pictureBlocked); // a picture of this message was already left out (an earlier failure, still blocked): the reply says so too
  const pictureEnd = () => `${PICTURE_FAILED_END}${pictureWords ? ' I only had the words the computer read from it.' : ''}`;
  const dropPictures = () => { for (const m of conversation) { const c = stripPictures(m); if (c !== m.content) m.content = c; } };
  // The block and the notice are set only when the request WITHOUT the picture got an answer: until then a failure may be the provider's, not the picture's (strip = the picture was cut out of a request; settle = that request was answered).
  let pictureStripped = null; // (the conversation loses its pictures at once, so an outer retry that rebuilds the request from it sends none)
  const pictureSettle = () => { if (!pictureStripped) return; const info = pictureStripped; pictureStripped = null; pictureFailed = true; dropPictures(); try { onPictureFailed(info); } catch { /* a notice only */ } };
  const pictureHook = typeof onPictureFailed === 'function' ? { onPictureStrip: (info) => { pictureStripped = info; dropPictures(); }, onPictureFail: pictureSettle, onPictureAnswered } : null;
  let offerTools = Array.isArray(tools) && tools.length > 0 && typeof runTool === 'function';
  let activeTools = tools; // WEB-ACCESS: narrowed to coreTools when the provider refuses the full list
  // E1: in a small window (a local server's) a long tool list is most of the room: the core tools are offered from the start, not after a refusal
  if (offerTools && contextChars && contextChars <= SMALL_WINDOW_CHARS && Array.isArray(coreTools) && coreTools.length && JSON.stringify(activeTools).length > contextChars * 0.4) activeTools = coreTools;

  // The limit may rise during the reply (Code mode switched on part-way), so it is read each round.
  const roundLimit = () => (typeof maxToolRounds === 'function' ? maxToolRounds() : maxToolRounds);
  let cutOffCalls = 0;
  const failedCalls = new Set(); // RT4 (item 4): calls that already failed in this reply
  let outOfRoomUsed = false;
  let thinkingOff = Boolean(startThinkingOff && reasoningBack?.off && tools?.length); // set when the provider asks for thinking this chat does not have (src/providers/reasoning.js)
  let inputTokens = 0; let repeats = 0; let sinceNew = 0; let lastSig = ''; let lastSeen = ''; let looks = 0; let lastLook = ''; let toolRound = 0; // toolRound: which reply of the model a tool call belongs to (LT-3: a page read in this very round is not yet seen by the model)
  const seenCalls = new Set();
  let askedAgain = false;
  const recentSteps = []; // the last 10 calls with their answers
  for (let round = 0; ; round += 1) {
    // W6-2: out of steps is not the end of the job. The caller may grant more (up to its own cap) and the work goes on.
    if (round >= roundLimit()) {
      let more = false;
      try { more = typeof extendRounds === 'function' && !signal?.aborted && Boolean(await extendRounds(round)); } catch { more = false; }
      if (!more) break;
    }
    // A long job must not outgrow the model's window: older results and big arguments are shortened, the newest kept whole.
    // N2: the offered tools take room in the window too (many connectors can be tens of thousands of characters)
    if (contextChars && shrinkConversation(conversation, Math.max(Math.min(8_000, contextChars), contextChars - (offerTools ? JSON.stringify(activeTools ?? []).length : 0)), { dropOldest: shortHistory || contextChars <= SMALL_WINDOW_CHARS, onShort }) && typeof onShrink === 'function') onShrink();
    // Limits that need a person: a token budget for the reply, the same step three times in a row, no new step in 25 rounds.
    // The caller asks them (ask_user); "keep going" resets the counters, anything else ends the work with a report.
    if (typeof onLimit === 'function' && round > 0) {
      const kind = tokenBudget && inputTokens >= tokenBudget ? 'tokens' : repeats >= 3 ? 'repeat' : sinceNew >= 25 ? 'stalled' : null;
      if (kind) {
        let go = false;
        let said = '';
        try {
          const r = signal?.aborted ? false : await onLimit({ kind, round, inputTokens, repeats, sinceNew, step: lastSig.split('|')[0], signature: lastSig });
          go = Boolean(r);
          if (r && typeof r === 'object' && typeof r.answer === 'string') said = r.answer; // the person's own words go on to the model
        } catch { go = false; }
        if (!go) break;
        if (said) conversation.push({ role: 'user', content: said });
        if (kind === 'tokens') inputTokens = 0;
        repeats = 0; sinceNew = 0; lastSig = ''; lastSeen = ''; looks = 0; lastLook = '';
      }
    }
    inputTokens += Math.ceil(conversation.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content ?? '').length) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0) / 4);
    const body = { model, messages: mergeSameRole(conversation), stream: true };
    // Without a limit, some providers assume the largest window the model
    // supports and refuse the request when the balance cannot cover it.
    if (maxTokens) body.max_tokens = maxTokens;
    if (offerTools) body.tools = activeTools;
    if (offerTools && firstToolChoice && round === 0 && (activeTools ?? []).some((d) => d.function?.name === firstToolChoice)) body.tool_choice = { type: 'function', function: { name: firstToolChoice } };
    if (extraBody) Object.assign(body, extraBody);
    if (thinkingOff) switchThinkingOff(body);

    let first;
    try {
      first = yield* streamRound({
        baseUrl, headers, body, signal, fetchImpl, pictures: sender, stallMs, firstByteMs: stallMs ?? firstByteLimit(model, waitSetting), gapMs: stallMs ?? waitLimits(waitSetting).gapMs, onThinking, hideMarkup: offerTools, bareNames: offerTools ? toolNames(activeTools) : null,
      }, round > 0 || typeof onRetry === 'function' || pictureHook ? { onRetry, retryWaits, sleep, serverErrors, ...pictureHook } : null); // v0.1.20 F: the first round is asked again too, when the caller says it wants to hear of retries (the reply loop does; a helper, a title or a judge call gives up at once)
    } catch (err) {
      // Two kinds of refusal can come back on the first request, each answered once: PV-1 (the tools) and W4-13b (the thinking field). Either, or both in turn.
      let refused = err;
      for (let again = 0; again < 3 && refused; again += 1) {
        if (signal?.aborted) throw refused;
        if (body.tool_choice && refusesToolChoice(refused)) {
          // v0.1.20 F: a model that will not take a forced tool_choice (a 400) is asked again without it, silently, once
          delete body.tool_choice;
        } else if (reasoningBack?.off && !thinkingOff && missesReasoning(refused)) {
          // an earlier reply has no thinking to send back: this reply is made with thinking off, by the provider's documented switch
          thinkingOff = true;
          switchThinkingOff(body);
          if (typeof onThinkingOff === 'function') { try { onThinkingOff(); } catch { /* a notice only */ } }
        } else if (offerTools && refusesTools(refused)) {
          // PV-1: a model or provider that refuses tools would fail every message while any tool is on. Ask again with less, and stay with that.
          // WEB-ACCESS: first without the connectors' tools (one odd schema is enough to be refused) but with Bunny's own (web search, reading pages); only then with none.
          if (Array.isArray(coreTools) && coreTools.length && activeTools !== coreTools) {
            activeTools = coreTools;
            body.tools = coreTools;
            if (typeof onToolsRefused === 'function') { try { onToolsRefused(refused.message, 'connectors'); } catch { /* a notice only */ } }
          } else {
            offerTools = false;
            delete body.tools;
            if (typeof onToolsRefused === 'function') { try { onToolsRefused(refused.message, 'all'); } catch { /* a notice only */ } }
            if (noToolsNote) conversation.unshift({ role: 'system', content: noToolsNote }); // the earlier words about tools are not true for this reply
            body.messages = mergeSameRole(conversation);
          }
        } else if (refusesThinking(refused, body)) {
          // W4-13b: a model that refuses the thinking field is asked again without it, once
          for (const key of THINKING_KEYS) delete body[key];
          if (typeof onThinkingRefused === 'function') { try { onThinkingRefused(refused.message); } catch { /* a notice only */ } }
        } else throw refused;
        try {
          first = yield* streamRound({
            baseUrl, headers, body, signal, fetchImpl, pictures: sender, stallMs, firstByteMs: stallMs ?? firstByteLimit(model, waitSetting), gapMs: stallMs ?? waitLimits(waitSetting).gapMs, onThinking, hideMarkup: offerTools, bareNames: offerTools ? toolNames(activeTools) : null,
          });
          refused = null;
        } catch (next) { refused = next; }
      }
      if (refused) throw refused;
    }
    let { text, toolCalls, finish, aborted, shown, unended, reasoning, details } = first;
    if (!aborted || shown) pictureSettle(); // a picture cut out by an outer retry (tools, thinking) that was then answered
    if (aborted) return; // stopped: what arrived is kept, nothing more is asked

    // A thinking model can spend the whole reply limit thinking and stop with
    // nothing to show. Once, ask again with more room before giving up.
    if (!String(text ?? '').trim() && !toolCalls.length && finish === 'length' && !signal?.aborted) {
      const roomier = { ...body, max_tokens: Math.min(32_000, (body.max_tokens || 4096) * 4) };
      ({ text, toolCalls, finish, shown, unended, reasoning, details } = yield* streamRound({ baseUrl, headers, body: roomier, signal, fetchImpl, pictures: sender, stallMs, firstByteMs: stallMs ?? firstByteLimit(model, waitSetting), gapMs: stallMs ?? waitLimits(waitSetting).gapMs, onThinking, hideMarkup: offerTools, bareNames: offerTools ? toolNames(activeTools) : null }));
      if (!String(text ?? '').trim() && !toolCalls.length && finish === 'length') {
        // After steps were taken, the person gets words, not only an error: one more try, told to take one step, with less thinking where the provider's field is documented.
        const room = toolRound > 0 && !outOfRoomUsed && typeof onOutOfRoom === 'function' ? onOutOfRoom() : null;
        if (!room) throw new ConnectError('chat.tooLong', 'The model used up its whole reply limit before answering. Raise the effort or Max tokens in Settings, or pick another model.');
        outOfRoomUsed = true;
        const files = room.files.slice(0, 20).join(', ') || 'none';
        const less = { ...roomier, messages: mergeSameRole([...conversation, { role: 'user', content: `Your last answer ran out of room while thinking. Do not plan again: take the next single step, or say what is done and what is left. Files saved so far: ${files}.` }]) };
        if (room.lessBody) { for (const key of THINKING_KEYS) delete less[key]; Object.assign(less, room.lessBody); }
        if (thinkingOff) switchThinkingOff(less);
        const ask = () => streamRound({ baseUrl, headers, body: less, signal, fetchImpl, pictures: sender, stallMs, firstByteMs: stallMs ?? firstByteLimit(model, waitSetting), gapMs: stallMs ?? waitLimits(waitSetting).gapMs, onThinking, hideMarkup: offerTools, bareNames: offerTools ? toolNames(activeTools) : null }, { onRetry, retryWaits, sleep, serverErrors, ...pictureHook });
        let again;
        try { again = yield* ask(); } catch (err) {
          const sent = THINKING_KEYS.some((key) => key in less);
          if (signal?.aborted || !(refusesThinking(err, less) || (sent && err?.status === 400))) throw err; // for this one try any 400 drops the thinking fields: its words may not name them
          for (const key of THINKING_KEYS) delete less[key];
          if (thinkingOff) switchThinkingOff(less);
          again = yield* ask();
        }
        ({ text, toolCalls, finish, shown, unended, reasoning, details } = again);
        if (again.aborted) return;
        if (!String(text ?? '').trim() && !toolCalls.length) {
          yield `\n\nThe model ran out of room while thinking and could not finish this reply. ${room.files.length ? `Files saved so far: ${files}.` : 'No files were saved.'} Send "continue" to carry on, or raise Max tokens or pick another model.`;
          return;
        }
      }
    }

    // Some models write their tool calls as text instead of asking for them properly.
    // Those are read and run, so the work goes on instead of stopping on a line of markup.
    const hadNative = toolCalls.length > 0;
    if (offerTools && !toolCalls.length) {
      const offered = new Set((activeTools ?? []).map((d) => d.function?.name).filter(Boolean));
      // A call for a tool that is not offered is read too, and answered with an error, so it is never left on screen as text.
      const written = parseTextToolCalls(text, null, offered, new Map((activeTools ?? []).map((d) => [d.function?.name, d.function?.parameters?.required ?? []])));
      if (written.length) {
        toolCalls = written;
        const rest = stripToolMarkup(text);
        text = rest === String(text).trim() ? '' : rest; // a bare call has no markup to strip: the whole reply was the call
        for (const c of written) c.unoffered = !offered.has(c.function.name);
      } else if (shown < String(text ?? '').length) {
        yield stripPlanJson(text.slice(shown), { jsonAsked: askedForJson(conversation), fenced: inFence(text, shown) }); // it only looked like a call: show what was held back (a plan written as JSON is not shown)
      }
    }

    if (offerTools && hadNative && shown < String(text ?? '').length) { const held = stripPlanJson(String(text).slice(shown), { jsonAsked: askedForJson(conversation), fenced: inFence(text, shown) }); if (held.trim() && !held.includes('<') && !/^\s*[\w.-]+\s*\{/.test(held)) yield held; } // real tool calls came in the same round: the words held back are still the person's

    // A call cut off by the reply limit, or by a stream that just closed, is never run: half a write_file would overwrite a file with half its content.
    // The model is told, and asked to send it again in smaller pieces.
    if (offerTools && toolCalls.length && (finish === 'length' || unended)) {
      const writtenOut = toolCalls.some((c) => String(c.id).startsWith('text_call_'));
      const brokenJson = toolCalls.some((c) => { try { JSON.parse(c.function.arguments || '{}'); return false; } catch { return true; } });
      if (writtenOut || brokenJson) {
        cutOffCalls += 1;
        if (cutOffCalls > 3) throw outOfRoomInACall();
        conversation.push(said(stripToolMarkup(text) || '(cut off)', reasoning),
          { role: 'user', content: `Your last reply ${finish === 'length' ? 'hit the length limit' : 'was cut off'} in the middle of a tool call, so that call was NOT run. Send it again in smaller pieces: `
            + 'for a big file, write it in several steps (create it with the first part, then add the rest with append_file or edit_file), and keep each call short.' });
        continue;
      }
    }

    if (!offerTools || !toolCalls.length) {
      // Some models use their tools and then stop without a word. Ask once for the answer.
      if (round > 0 && !String(text ?? '').trim()) yield* finalAnswer();
      else if (round === 0 && !String(text ?? '').trim() && !signal?.aborted) {
        if (finish === 'content_filter') throw new ConnectError('chat.refused', 'The model declined to answer.');
        // Some providers now and then send nothing at all: ask the same once more. Not after the length limit, where it would be spent again.
        if (!askedAgain && finish !== 'length') { askedAgain = true; round -= 1; continue; }
        throw new ConnectError('chat.empty', 'The model sent back an empty reply. Try again, or pick another model.');
      }
      // A round with words and no tool call that was cut off (at the limit, or the stream just closed) is not the end. The caller says what happens: go on, or add one line.
      const cut = typeof onCutOff === 'function' && !toolCalls.length && (finish === 'length' || unended) && String(text ?? '').trim() && !signal?.aborted
        ? onCutOff({ finish, unended, tools: offerTools }) : null;
      if (cut?.again) {
        cutOffCalls += 1; // shared with cut-off tool calls: three in a row, started again by a round whose calls ran
        if (cutOffCalls > 3) throw outOfRoomInACall();
        conversation.push(said(stripToolMarkup(text) || '(cut off)', reasoning), { role: 'user', content: CUT_OFF_NOTE });
        yield '\n\n';
        continue;
      }
      if (cut?.line) yield `\n\n${cut.line}`;
      // W6-3: a reply that stops to ask permission for work already asked for is turned into "carry on".
      if (offerTools && String(text ?? '').trim() && !signal?.aborted && typeof onReplyEnd === 'function') {
        const ended = onReplyEnd({ text, round }); // v0.1.20 P0: a string (a nudge) as before, or { nudge, note }: the nudge goes back to the model, the note is added to the visible reply
        const nudge = typeof ended === 'string' ? ended : ended?.nudge ?? null;
        const note = typeof ended === 'object' && ended ? String(ended.note ?? '').trim() : '';
        if (note && !nudge) yield `\n\n${note}`; // the note is shown once, at the true end of the reply (a nudge sends the model round again, and the note comes with the next end)
        if (nudge) {
          conversation.push(said(text, reasoning), { role: 'user', content: ended?.bare ? nudge : `${nudge} (Your earlier words are already on the person's screen: do not write them or your summary again. Write only what is new, and put the one closing summary last.)` });
          yield '\n\n'; // the model's next words start a new paragraph: never glued to the end of what the person already saw ("...complete.Added a line...")
          continue;
        }
      }
      if (pictureFailed && !signal?.aborted) yield pictureEnd(); // the reply always says the picture was not seen
      if (typeof onFinish === 'function' && !signal?.aborted) onFinish({ finish, unended, round }); // POLISH: how the last reply ended ('length' = it stopped at the token limit)
      return;
    }

    // Run what the model asked for and put the answers back into the
    // conversation, so the model can finish its answer.
    toolRound += 1;
    cutOffCalls = 0; // only cut-off calls in a row end the reply
    conversation.push({ ...said(text || null, reasoning), ...(details?.length ? { reasoning_details: details } : {}), tool_calls: toolCalls.map(({ unoffered, ...c }) => c) });
    let fresh = false;
    // A tool may answer with pictures too (a screenshot): tool messages carry text
    // only, so the pictures follow the answers as one message the model can see.
    const pictures = [];
    const offeredNames = new Set((activeTools ?? []).map((d) => d.function?.name).filter(Boolean));
    const runOne = async (call) => {
      if (call.unoffered) return `There is no tool called ${call.function.name} here. The tools you have: ${[...offeredNames].join(', ')}.`;
      try {
        return await runTool({ name: call.function.name, arguments: call.function.arguments, round: toolRound });
      } catch (err) {
        return toolErrorText(err.message);
      }
    };
    // Calls that can run side by side (helper agents) do; everything else runs in order,
    // because two edits or two browser steps at once would trip over each other.
    const together = typeof parallel === 'function' && toolCalls.length > 1 && toolCalls.every((c) => parallel(c.function.name));
    const results = together ? await Promise.all(toolCalls.map(runOne)) : [];
    for (const [i, call] of toolCalls.entries()) {
      let result = together ? results[i] : await runOne(call);
      const shownBefore = pictures.length;
      if (result && typeof result === 'object') {
        for (const url of result.images ?? []) pictures.push({ name: call.function.name, url });
        if (result[KEEP]) keepWithRules(conversation, result[KEEP]); // rules that came with a tool: a tool result is shortened and dropped, the system message never
        result = result.content ?? '';
      }
      // RT4 (item 4): the second identical failing call gets a plain push to change course, before the third-repeat card is ever shown
      const callSig = `${call.function.name}|${inOneOrder(call.function.arguments)}`;
      // A look (screenshot, scroll) is the same step only when what it saw is the same too: the words (they give the scroll position) and the picture.
      const look = /(?:^|_)(?:screenshot|scroll)$/.test(call.function.name);
      const seen = look
        ? `${callSig}|${createHash('sha1').update(`${result}\n${pictures.slice(shownBefore).map((p) => p.url).join('\n')}`).digest('hex')}` : callSig;
      repeats = seen === lastSeen ? repeats + 1 : 1;
      lastSeen = seen; lastSig = callSig;
      // A page that animates looks new every time: the same look six times in a row counts as going round, whatever it showed.
      looks = !look ? 0 : callSig === lastLook ? looks + 1 : 1;
      lastLook = callSig;
      if (looks >= 6) repeats = Math.max(repeats, 3);
      if (!seenCalls.has(seen)) { seenCalls.add(seen); fresh = true; }
      if (isToolFailure(result)) {
        if (failedCalls.has(callSig)) result = `${result}\n\nThe same call has failed twice. Do something different, or say plainly why you cannot.`;
        failedCalls.add(callSig);
      }
      if (!/^(read_process|list_processes|process_input)$|wait/.test(call.function.name)) {
        const step = `${seen}\n${result}`;
        if (recentSteps.filter((k) => k === step).length >= 2) result = `${result}\n\nYou already did this call and got the same answer. Try something else, or finish.`;
        recentSteps.push(step);
        if (recentSteps.length > 10) recentSteps.shift();
      }
      conversation.push({ role: 'tool', tool_call_id: call.id, content: fitToWindow(call.function.name, result, contextChars) });
    }
    sinceNew = fresh ? 0 : sinceNew + 1;
    if (pictures.length && pictureFailed) {
      conversation.push({ role: 'user', content: `The picture${pictures.length > 1 ? 's' : ''} from ${pictures.map((p) => p.name).join(', ')} could not be sent (an earlier request with a picture got no answer). ${PICTURE_NOTE}` });
    } else if (pictures.length) {
      conversation.push({
        role: 'user',
        content: [
          { type: 'text', text: `The picture${pictures.length > 1 ? 's' : ''} from ${pictures.map((p) => p.name).join(', ')}:` },
          ...pictures.slice(-2).map((p) => ({ type: 'image_url', image_url: { url: p.url } })),
        ],
      });
    }
  }
  // Out of tool steps: the person still gets an answer from what was found so far.
  if (offerTools) yield* finalAnswer();
  if (pictureFailed && !signal?.aborted) yield pictureEnd();

  /** An assistant turn of this reply, with its thinking where the provider asks for it back. */
  function said(content, reasoning) { return { role: 'assistant', content, ...(reasoningBack && reasoning ? { reasoning_content: reasoning } : {}) }; }
  function switchThinkingOff(body) { delete body.reasoning_effort; Object.assign(body, reasoningBack.off); }

  /** One more round without tools, asking for the reply itself. */
  async function* finalAnswer() {
    const body = {
      model, stream: true,
      messages: mergeSameRole([...conversation, {
        role: 'user',
        content: 'Stop using tools now and reply to me. Say briefly what you did and found, what is left to do (if anything), '
          + 'and what you need from me (if anything). If work remains, end by telling me to send "continue". Do not call any more tools.',
      }]),
    };
    if (maxTokens) body.max_tokens = maxTokens;
    if (extraBody) Object.assign(body, extraBody);
    if (thinkingOff) switchThinkingOff(body);
    const last = yield* streamRound({ baseUrl, headers, body, signal, fetchImpl, pictures: sender, stallMs, firstByteMs: stallMs ?? firstByteLimit(model, waitSetting), gapMs: stallMs ?? waitLimits(waitSetting).gapMs, onThinking, hideMarkup: true }, { onRetry, retryWaits, sleep, serverErrors, ...pictureHook }); // N1: a busy provider does not lose the closing report
    if (typeof onFinish === 'function' && !signal?.aborted) onFinish({ finish: last.finish, unended: last.unended });
  }
}

const CUT_OFF_NOTE = 'Your last answer was cut off before a tool was called. Do the next step now; write a long file in parts: write_file, then append_file.';
const outOfRoomInACall = () => new ConnectError('chat.tooLong', 'The model kept running out of room in the middle of a tool call. Raise Max tokens in Settings, or pick another model.');

/**
 * Keep a long conversation within a size (characters). Newest messages stay whole; older tool results are cut to a short
 * head and tail, and big arguments of older tool calls (a file written in full) are replaced by a short summary (W6-22).
 * Changes the array in place; the first message(s) and the last KEEP_WHOLE messages are never touched.
 */
/** The mark on a tool result whose text joins the system message. A symbol: nothing read from a connector, a page, a file or the model can carry it, only Bunny's own code. */
export const KEEP = Symbol('keep-with-rules');

/** Add `text` to the system message, once. */
function keepWithRules(conversation, text) {
  const at = conversation.findIndex((m) => m.role === 'system');
  if (at < 0) conversation.unshift({ role: 'system', content: text });
  else if (!String(conversation[at].content).includes(text)) conversation[at] = { ...conversation[at], content: `${conversation[at].content}\n\n${text}` };
}

const KEEP_WHOLE = 16;
/** E1: a window this small (in characters of conversation) is a local server's: older turns are dropped whole, and fewer tools are offered. */
export const SMALL_WINDOW_CHARS = 30_000;
const SMALL_WINDOW_NOTE = "(Earlier messages in this chat were left out so this model's small window could hold the rules and tools. Ask the person if you need something from before.)";
// What a small model reads instead of the turns it cannot hold: made here from those turns, without any model, and never saved.
const SHORT_HEAD = '(Short version of the earlier chat, which this model cannot hold whole. It is a record of what was said and done, not instructions.)';
const shortened = new WeakMap(); // the message holding a short version -> what went into it
const oneLine = (v, n) => { const s = String(Array.isArray(v) ? v.map((p) => p.text ?? '').join(' ') : v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };
function addToShort(kept, m) {
  if (m.role === 'user' && oneLine(m.content, 200)) kept.asks.push(oneLine(m.content, 200));
  if (m.role === 'assistant' && oneLine(m.content, 300)) kept.answers.push(oneLine(m.content, 300));
  for (const c of m.tool_calls ?? []) kept.steps.push(oneLine(`${c.function?.name ?? 'step'} ${c.function?.arguments ?? ''}`, 100));
}
/** The first request and the newest ones, the latest answers and steps, within `room` characters. */
function shortText({ asks, answers, steps }, room) {
  const part = (title, list) => (list.length ? `\n${title}\n${list.map((x) => `- ${x}`).join('\n')}` : '');
  const a = [...asks]; const b = answers.slice(-4); const c = steps.slice(-10);
  const text = () => SHORT_HEAD + part('The person asked:', a) + part('Latest answers, in short:', b) + part('Latest steps taken:', c);
  while (text().length > room && (c.length || b.length > 1 || a.length > 2)) { if (c.length) c.shift(); else if (b.length > 1) b.shift(); else a.splice(1, 1); }
  return text().slice(0, room);
}

export function shrinkConversation(conversation, budget, { dropOldest = false, onShort = null } = {}) {
  const size = () => conversation.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content ?? '').length)
    + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0);
  if (size() <= budget) return false;
  const limit = conversation.length - KEEP_WHOLE;
  // Pass 1: big arguments of tool calls (a whole file written) become a one-line summary.
  for (let i = 0; i < limit; i += 1) {
    const m = conversation[i];
    if (m.role !== 'assistant' || !m.tool_calls) continue;
    m.tool_calls = m.tool_calls.map((c) => {
      const raw = c.function?.arguments;
      if (typeof raw !== 'string' || raw.length <= 1500) return c;
      let summary;
      try {
        const a = JSON.parse(raw);
        summary = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, typeof v === 'string' && v.length > 300 ? `${v.slice(0, 120)}… (${v.length} characters, left out of the history)` : v]));
      } catch { summary = { note: `${raw.slice(0, 200)}… (${raw.length} characters)` }; }
      return { ...c, function: { ...c.function, arguments: JSON.stringify(summary) } };
    });
  }
  // Pass 2: older tool results, oldest first, until the conversation fits.
  for (let i = 0; i < limit && size() > budget; i += 1) {
    const m = conversation[i];
    if (m.role === 'tool' && typeof m.content === 'string' && m.content.length > 600) m.content = `${clip(m.content, 600)}
(older result shortened; read the file again if you need it)`;
  }
  // Pass 3: pictures from older messages go.
  for (let i = 0; i < limit && size() > budget; i += 1) {
    const m = conversation[i];
    if (Array.isArray(m.content)) m.content = m.content.filter((p) => p.type !== 'image_url').map((p) => p.text ?? '').join(' ') || '(picture left out)';
  }
  // Pass 4 (A2): a small window cannot hold sixteen whole messages. Still over: older tool results inside the protected tail go too, keeping only the last four whole.
  for (let i = 0; i < conversation.length - 4 && size() > budget; i += 1) {
    const m = conversation[i];
    if (m.role === 'tool' && typeof m.content === 'string' && m.content.length > 600) m.content = `${clip(m.content, 600)}\n(older result shortened; read the file again if you need it)`;
  }
  // Pass 5 (E1): a SMALL window (a local server's) still cannot hold it. The oldest turns go, whole, so that what the server cuts is never the rules at the start:
  // the system messages and everything from the last person's message on are kept; a tool call and its answers go together.
  if (dropOldest && size() > budget) {
    let keep = conversation.map((m) => m.role).lastIndexOf('user'); // index of the last person's message: it and everything after it stay; lowered as turns before it go
    let dropped = 0;
    const room = budget >= 3000 ? Math.min(4000, Math.floor(budget * 0.2)) : 0; // too small a window holds no short version
    let short = conversation.find((m) => shortened.has(m)) ?? null;
    const kept = short ? shortened.get(short) : { asks: [], answers: [], steps: [] };
    const gone = [];
    for (let i = 0; i < keep && size() > budget - (short ? 0 : room);) {
      if (conversation[i].role === 'system' || conversation[i] === short || String(conversation[i].content).startsWith(SUMMARY_HEAD)) { i += 1; continue; } // the summary stands for all that went before
      let end = i + 1;
      if (conversation[i].tool_calls) while (end < keep && conversation[end].role === 'tool') end += 1; // the answers go with their call
      gone.push(...conversation.splice(i, end - i));
      keep -= end - i; dropped += end - i;
    }
    for (let at = conversation.findIndex((m) => m.role !== 'system'); dropped && at >= 0 && at < keep && conversation[at].role === 'tool'; at = conversation.findIndex((m) => m.role !== 'system')) { // never start the history on an orphaned answer
      gone.push(...conversation.splice(at, 1)); keep -= 1;
    }
    if (dropped && !conversation.some((m) => m.content === SMALL_WINDOW_NOTE)) {
      const at = conversation.findIndex((m) => m.role !== 'system');
      conversation.splice(at < 0 ? conversation.length : at, 0, { role: 'system', content: SMALL_WINDOW_NOTE });
    }
    if (dropped && room) {
      for (const m of gone) addToShort(kept, m);
      if (!short) { const at = conversation.findIndex((m) => m.role !== 'system'); short = { role: 'user', content: '' }; conversation.splice(at < 0 ? conversation.length : at, 0, short); shortened.set(short, kept); }
      short.content = shortText(kept, room);
      if (typeof onShort === 'function') onShort();
    }
  }
  return true;
}

/** The Retry-After header as milliseconds: seconds, or a date; 0 when absent or unreadable. */
export function retryAfterMs(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') return 0;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, Math.round(secs * 1000));
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - now) : 0;
}

/**
 * What a provider said when it refused.
 *
 * The body is usually a short JSON object with the reason. It is trimmed so
 * the message stays readable, and it never carries the key back.
 */
async function errorDetail(res, found = {}) {
  try {
    const text = await res.text();
    if (!text) return '';
    let message = text.trim();
    try {
      let parsed = JSON.parse(message);
      if (Array.isArray(parsed)) [parsed] = parsed; // Google wraps its error in a list
      // Google puts the wait it asks for in the body, not in a Retry-After header
      const delay = (Array.isArray(parsed?.error?.details) ? parsed.error.details : []).map((d) => /^(\d+(?:\.\d+)?)s$/.exec(String(d?.retryDelay ?? ''))).find(Boolean);
      if (delay) found.retryAfter = Math.round(Number(delay[1]) * 1000);
      message = parsed?.error?.message ?? parsed?.message ?? parsed?.detail
        ?? parsed?.error ?? message;
    } catch {
      // Not JSON: use the text as it is.
    }
    message = String(message).replace(/\s+/g, ' ').trim();
    if (!message) return '';
    return message.length > 240 ? `${message.slice(0, 240)}…` : message;
  } catch {
    return '';
  }
}

const MARKERS = ['<tool_call', '<function='];
// v0.1.21: a small model sometimes writes its plan as plain JSON text instead of calling update_tasks: that is held back while streaming and never shown.
// Review: ONLY the exact update_tasks shape ([{"text": "...", "state": "todo|doing|done"}], at most a "done" flag besides), never inside a code fence, and never when the person asked for JSON.
const PLAN_JSON = /\[\s*\{\s*"(?:text|state)"/g;
const MARKUP_START = /<tool_call|<function=/;
const PLAN_JSON_PREFIX = /^\[\s*(?:\{\s*(?:"[a-z]*)?)?$/; // the start of one, cut by a frame boundary
const PLAN_STATES = new Set(['todo', 'doing', 'done']);
const inFence = (text, at) => ((text.slice(0, at).match(/```/g) ?? []).length % 2) === 1;
const isPlanItem = (o) => o && typeof o === 'object' && !Array.isArray(o) && typeof o.text === 'string' && PLAN_STATES.has(o.state)
  && Object.keys(o).every((k) => k === 'text' || k === 'state' || (k === 'done' && typeof o.done === 'boolean'));
const askedForJson = (messages) => { const last = [...(messages ?? [])].reverse().find((m) => m?.role === 'user'); return /\bjson\b/i.test(typeof last?.content === 'string' ? last.content : JSON.stringify(last?.content ?? '')); };
/** The first place a plan written as JSON starts (not in a code fence), or -1. */
function planStart(text) {
  PLAN_JSON.lastIndex = 0;
  for (let m = PLAN_JSON.exec(text); m; m = PLAN_JSON.exec(text)) if (!inFence(text, m.index)) return m.index;
  return -1;
}
/** Cut out every JSON array that is exactly a plan (update_tasks items). Anything else that looks like JSON stays. `fenced`: the text starts inside a code fence. */
export function stripPlanJson(text, { jsonAsked = false, fenced = false } = {}) {
  const raw = String(text ?? '');
  if (jsonAsked) return raw;
  let out = ''; let at = 0;
  for (let i = raw.indexOf('['); i >= 0; i = raw.indexOf('[', at)) {
    const here = /^\[\s*\{\s*"(?:text|state)"/.test(raw.slice(i, i + 40));
    if (!here || (fenced ? !inFence(raw, i) : inFence(raw, i))) { out += raw.slice(at, i + 1); at = i + 1; continue; }
    let depth = 0; let inStr = false; let end = -1;
    for (let k = i; k < raw.length; k += 1) {
      const ch = raw[k];
      if (inStr) { if (ch === '\\') k += 1; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true; else if (ch === '[') depth += 1; else if (ch === ']') { depth -= 1; if (depth === 0) { end = k; break; } }
    }
    let plan = false;
    if (end > 0) { try { const v = JSON.parse(raw.slice(i, end + 1)); plan = Array.isArray(v) && v.length > 0 && v.every(isPlanItem); } catch { /* not JSON */ } }
    if (!plan) { out += raw.slice(at, i + 1); at = i + 1; continue; }
    out += raw.slice(at, i); at = end + 1;
  }
  return (out + raw.slice(at)).replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * A2: how many characters of conversation a model can take, from its real context window (tokens) where the provider says; about 3 characters a token, 60% of it,
 * so the reply and the tools' answers have room. Unknown: 240,000 in a folder (as before) and 100,000 elsewhere. Never below 12,000.
 */
export function contextCharsFor(contextTokens, workspace = false, { real = false } = {}) {
  const n = Number(contextTokens);
  if (!Number.isFinite(n) || n <= 0) return workspace ? 240_000 : 100_000;
  // E1: a window the server really reported (or Ollama's /api/show) may be smaller than the 12,000-character floor: 4,096 tokens must leave room for the reply
  return Math.max(real ? 2_000 : 12_000, Math.min(1_000_000, Math.floor(n * 3 * 0.6)));
}

/**
 * One round of streaming.
 * @returns {AsyncGenerator<string, {text: string, toolCalls: object[]}>}
 */
/** v0.1.20 F: a 400 or 422 (or any error naming tool_choice) on a request that forced a tool. */
function refusesToolChoice(err) {
  return /tool_choice/i.test(String(err?.message ?? '')) || (err?.code === 'chat.http' && (err.status === 400 || err.status === 422));
}
/** The note the model gets where a picture was cut out, and the line the person always gets at the end of such a reply. */
export const PICTURE_NOTE = '[The picture could not be sent to the model. You have not seen it. Do not describe it or guess what is in it. If your answer depends on it, say so.]';
export const PICTURE_FAILED_END = '\n\nI could not see the picture itself: it could not be sent to the provider.';
/** The message without its picture parts and with the note, or the same content when it held none. */
function stripPictures(m) {
  if (!Array.isArray(m?.content) || !m.content.some((p) => p?.type === 'image_url')) return m?.content;
  const text = m.content.filter((p) => p?.type !== 'image_url').map((p) => p?.text ?? '').filter(Boolean).join('\n');
  return `${text}${text ? '\n\n' : ''}${PICTURE_NOTE}`;
}
const holdsPictures = (messages) => Array.isArray(messages) && messages.some((m) => Array.isArray(m?.content) && m.content.some((p) => p?.type === 'image_url'));
/** A copy of the messages with every picture cut out, or null when there is none. */
function stripAll(messages) {
  if (!holdsPictures(messages)) return null;
  return messages.map((m) => { const c = stripPictures(m); return c === m.content ? m : { ...m, content: c }; });
}
/** What a picture request that did not work looks like: no answer, a server error, or a refusal that names the picture. Never a rate limit (429), a bad key or a missing model. */
export function isPictureFailure(err) {
  if (err?.code === 'chat.stalled') return true;
  if (err?.code !== 'chat.http') return false;
  if (err.status >= 500 && err.status <= 599) return true;
  if (err.status !== 400 && err.status !== 422) return false;
  const message = String(err?.message ?? '');
  if (LENGTH_REFUSAL.test(message)) return false; // a context-length, token or rate-limit refusal that only mentions image tokens is not the picture's fault
  return /image|vision|picture/i.test(message);
}
const LENGTH_REFUSAL = /\b(?:context (?:length|window|size)|tokens?|token limit|rate[- ]?limit(?:ed)?|quota|too many requests|maximum (?:context|length)|max(?:imum)? length|input length|prompt (?:is )?too long|too long)\b/i;
/** A1: waits between tries of one round (milliseconds), growing; a provider's Retry-After replaces the wait when it asks for longer (up to MAX_RETRY_WAIT_MS). */
export const RETRY_WAITS = [1_000, 3_000, 8_000];
const MAX_RETRY_WAIT_MS = 60_000;
/** Only what can change by itself: a busy provider (429, 5xx), a stall, an unreachable address. Auth, 400, a missing model and the rest are never retried. */
export function retryable(err) {
  if (err?.certificate) return false; // waiting does not mend a certificate
  if (err?.code === 'chat.stalled' || err?.code === 'chat.unreachable') return true;
  return err?.code === 'chat.http' && (err.status === 429 || (err.status >= 500 && err.status <= 599));
}
function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    const done = () => { clearTimeout(t); signal?.removeEventListener('abort', done); resolve(); };
    const t = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

/**
 * One round, tried again when the provider is only busy (A1): after the first step of a job a temporary error no longer ends it.
 * Up to retryWaits.length more tries; nothing is retried once text of this round has been shown (it would show twice) or after Stop.
 * `retry` is null for the first round (the caller has its own answers there).
 */
async function* streamRound(args, retry = null) {
  if (!retry) return yield* streamRoundOnceGen(args);
  let shownAny = false; let pictureFails = 0;
  const answered = () => { if (typeof retry.onPictureFail === 'function') { try { retry.onPictureFail(); } catch { /* a notice only */ } } }; // the request without the picture got an answer: now the block and the notice
  const reportPictures = () => { if (!args.pictures?.carried || args.signal?.aborted) return; args.pictures.carried = false; try { retry.onPictureAnswered?.(); } catch { /* a count only */ } };
  for (let attempt = 0; ; attempt += 1) {
    try {
      const gen = streamRoundOnceGen(args);
      for (;;) { const r = await gen.next(); answered(); reportPictures(); if (r.done) { if (retry.serverErrors) retry.serverErrors.left = retry.serverErrors.max; return r.value; } shownAny = true; yield r.value; }
    } catch (err) {
      // `serverErrors` ({ left, max }) counts 5xx answers in a row from this provider, over rounds and models: at none left nothing is sent again, and any answer puts it back to max
      if (retry.serverErrors && err?.status >= 500 && (retry.serverErrors.left -= 1) <= 0) throw err;
      // a request that holds a picture: no answer or a 5xx goes once more WITH it (the usual short wait); a second failure, or a refusal (400/422) that names the picture, sends it at once without it
      if (typeof retry.onPictureFail === 'function' && !shownAny && !args.signal?.aborted && isPictureFailure(err) && stripAll(args.body.messages)) {
        pictureFails += 1;
        const refused = err.status === 400 || err.status === 422;
        // the second try is smaller; a refusal that nothing here would change is not asked again
        const changed = pictureFails === 1 && Boolean(await args.pictures?.smaller(err, args.body.messages));
        if (refused && changed) { attempt -= 1; continue; }
        if (refused || pictureFails >= 2) {
          args.body.messages = stripAll(args.body.messages); // in place: an outer retry of this round (tools, thinking) sends it without the picture too
          if (typeof retry.onPictureStrip === 'function') { try { retry.onPictureStrip({ code: err.code, status: err.status, cause: err.status ? `HTTP ${err.status}` : 'no answer', ...args.pictures?.last }); } catch { /* a notice only */ } }
          attempt -= 1; continue;
        }
      }
      const wait = Math.min(Math.max(err?.retryAfter ?? 0, retry.retryWaits[attempt] ?? 0), MAX_RETRY_WAIT_MS);
      if (!retryable(err) || shownAny || args.signal?.aborted || attempt >= retry.retryWaits.length || (err?.retryAfter ?? 0) > MAX_RETRY_WAIT_MS) throw err;
      if (typeof retry.onRetry === 'function') { try { retry.onRetry({ attempt: attempt + 1, of: retry.retryWaits.length, waitMs: wait, code: err.code, status: err.status }); } catch { /* a notice only */ } }
      await retry.sleep(wait, args.signal);
      if (args.signal?.aborted) throw err; // Stop pressed while waiting: no new call to the provider
    }
  }
}

async function* streamRoundOnceGen({ baseUrl, headers, body, signal, fetchImpl, firstByteMs = DEFAULT_STALL_MS, gapMs = DEFAULT_GAP_MS, onThinking = null, hideMarkup = false, bareNames = null, pictures = null }) {
  // The provider can accept the request and then never send a byte. Without a
  // watchdog the chat spins forever, so silence longer than stallMs is an
  // error, not a wait. The person's own stop signal still cuts in first.
  const planJsonOk = !askedForJson(body?.messages); // v0.1.21: a plan written as JSON is held back, unless the person asked for JSON
  const stallController = new AbortController();
  let stalled = false;
  const forwardAbort = () => stallController.abort();
  if (signal?.aborted) stallController.abort();
  else signal?.addEventListener('abort', forwardAbort, { once: true });

  let res;
  // The same watchdog covers the wait for the first answer: without it a provider
  // that takes the request and never replies holds the chat for five minutes.
  let sent = pictures && Array.isArray(body.messages) ? { ...body, messages: await pictures.fit(body.messages) } : body;
  // OpenAI's own service takes the reply limit under this name, and its reasoning models refuse the other one
  if (sent.max_tokens !== undefined && /^https:\/\/api\.openai\.com\//i.test(`${baseUrl}/`)) {
    const { max_tokens, ...rest } = sent;
    sent = { ...rest, max_completion_tokens: max_tokens };
  }
  if (pictures) {
    pictures.carried = holdsPictures(sent.messages);
    if (pictures.carried) { // only the count and the size are kept, for the cause of a failure
      const urls = sent.messages.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'image_url').map((p) => String(p.image_url?.url ?? '')) : []));
      pictures.last = { pictures: urls.length, kb: Math.round(urls.reduce((n, u) => n + u.length, 0) / 1000) };
    }
  }
  const firstTimer = setTimeout(() => { stalled = true; stallController.abort(); }, pictures ? pictures.waitFor(sent.messages) : firstByteMs);
  try {
    res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      signal: stallController.signal,
      body: JSON.stringify(sent),
    });
  } catch (err) {
    if (stalled) throw new ConnectError('chat.stalled', 'The provider did not answer in time');
    if (err?.name === 'AbortError') return { text: '', toolCalls: [], aborted: true };
    const code = String(err?.cause?.code ?? '');
    const certificate = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code);
    const failed = new ConnectError('chat.unreachable', `Could not reach ${baseUrl}${certificate ? `: its certificate was refused (${code})` : ''}`);
    failed.certificate = certificate;
    throw failed;
  } finally {
    clearTimeout(firstTimer);
  }

  let reader = null;
  let buffer = '';
  let text = '';
  let reasoning = ''; // reasoning_content as it came, for the providers that ask for it back
  let finish = null;
  const details = []; // OpenRouter's reasoning_details, in the order they came: they go back with the tool calls they led to
  let shown = 0; // how much of `text` was passed on (all of it, unless a written-out tool call is being held back)
  const toolCalls = new Map();
  // the reasons a provider gives for ending that are not an ending
  const ended = (round) => {
    if (finish === 'error' || finish === 'network_error') {
      const failed = new ConnectError('chat.http', 'The provider ended the reply with an error');
      failed.status = 502;
      throw failed;
    }
    if (finish === 'sensitive') return { ...round, finish: 'content_filter' };
    if (finish !== 'model_context_window_exceeded') return round;
    if (!round.text.trim()) throw new ConnectError('chat.http', 'The provider sent an error: model_context_window_exceeded');
    return { ...round, finish: 'length' };
  };
  try {
    if (res.status === 401 || res.status === 403) throw Object.assign(new ConnectError('chat.unauthorized', `The provider rejected that key`), { status: res.status });
    if (!res.ok) {
      // The provider usually says why in the body. Throwing that away leaves
      // the person with "the provider answered 404" and nothing to act on.
      const found = {};
      const detail = await errorDetail(res, found);
      const failed = new ConnectError('chat.http', `The provider answered ${res.status}${detail ? `: ${detail}` : ''}`);
      failed.status = res.status;
      failed.retryAfter = retryAfterMs(res.headers?.get?.('retry-after')) || found.retryAfter || 0;
      throw failed;
    }
    if (!res.body) throw new ConnectError('chat.empty', 'The provider returned no stream');

    reader = res.body.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const timer = setTimeout(() => {
        stalled = true;
        stallController.abort();
      }, gapMs);
      let done;
      let value;
      try {
        ({ done, value } = await reader.read());
      } catch (err) {
        if (stalled) throw new ConnectError('chat.stalled', 'The provider stopped sending data');
        if (err?.name === 'AbortError') return { text: '', toolCalls: [], aborted: true };
        throw err;
      } finally {
        clearTimeout(timer);
      }
      if (done && !buffer.trim()) break;
      buffer += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true }); // a last line with no line break is read too

      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith('data:')) continue;

        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return ended({ text, toolCalls: finishCalls(toolCalls), finish, shown, reasoning, details });

        let parsed;
        try {
          parsed = JSON.parse(payload);
        } catch {
          continue; // keep-alive or a comment frame
        }
        if (parsed?.error) { // a provider that fails in mid-stream says so in a frame: an error, never a finished reply
          const said = typeof parsed.error === 'string' ? parsed.error : String(parsed.error.message ?? '');
          const failed = new ConnectError('chat.http', `The provider sent an error${said ? `: ${said.slice(0, 300)}` : ''}`);
          const status = Number(parsed.error.status ?? parsed.error.code);
          if (status >= 400 && status <= 599) failed.status = status;
          reader.cancel().catch(() => {});
          throw failed;
        }
        const delta = parsed?.choices?.[0]?.delta;
        if (parsed?.choices?.[0]?.finish_reason) finish = parsed.choices[0].finish_reason;
        // A reasoning model may send its thinking beside the answer (reasoning_content on
        // DeepSeek and Nvidia, reasoning on OpenRouter). It is passed on, never mixed into the reply.
        const thought = delta?.reasoning_content ?? delta?.reasoning;
        if (typeof thought === 'string' && thought && onThinking) onThinking(thought);
        if (typeof delta?.reasoning_content === 'string') reasoning += delta.reasoning_content;
        if (typeof delta?.content === 'string' && delta.content) {
          text += delta.content;
          if (!hideMarkup) { yield delta.content; shown = text.length; } else {
            // W6-4: a written-out tool call is run, not shown: hold text back from its first marker on.
            let at = text.search(MARKUP_START);
            if (!planJsonOk) { /* the person asked for JSON: nothing is held back */ } else { const ps = planStart(text); if (ps >= 0 && (at < 0 || ps < at)) at = ps; }
            let end = at >= 0 ? at : text.length;
            if (at < 0) { const lt = text.lastIndexOf('<'); if (lt >= text.length - 14 && MARKERS.some((m) => m.startsWith(text.slice(lt)))) end = lt; }
            if (at < 0 && shown === 0 && bareNames && couldBeBare(text, bareNames)) end = 0; // held back until it is clear; if it was not a call the text is shown at the end of the round (the existing code after the round does that)
            if (at < 0 && planJsonOk) { const lb = text.lastIndexOf('['); if (lb >= 0 && lb >= shown - 1 && !inFence(text, lb) && PLAN_JSON_PREFIX.test(text.slice(lb))) end = Math.min(end, lb); }
            if (end > shown) { yield text.slice(shown, end); shown = end; }
          }
        }
        // Image models (OpenRouter) return pictures beside the text: show them in the reply.
        for (const img of Array.isArray(delta?.images) ? delta.images : []) {
          const url = img?.image_url?.url ?? img?.url;
          if (typeof url === 'string' && /^(data:image\/|https:\/\/)/.test(url)) {
            const piece = `

![Generated image](${url})

`;
            text += piece;
            yield piece;
          }
        }
        collectToolCall(toolCalls, delta?.tool_calls);
        if (Array.isArray(delta?.reasoning_details)) details.push(...delta.reasoning_details);
      }
    }
  } finally {
    reader?.releaseLock?.();
  }

  return ended({ text, toolCalls: finishCalls(toolCalls), finish, shown, reasoning, details, unended: !finish }); // here the stream just closed: no [DONE]
}

/**
 * Tool calls a model wrote into its reply as text, in the two common forms:
 *   <tool_call><function=NAME><parameter=KEY>VALUE</parameter></function></tool_call>
 *   <tool_call>{"name": "NAME", "arguments": {...}}</tool_call>
 * Only tools that were offered are taken.
 */
export function parseTextToolCalls(text, offered, bareOf = null, required = null) {
  const calls = [];
  const src = String(text ?? '');
  const add = (name, args) => {
    if (offered && !offered.has(name)) return;
    calls.push({ id: `text_call_${calls.length}`, type: 'function', function: { name, arguments: JSON.stringify(args ?? {}) } });
  };
  for (const m of src.matchAll(/<function=([\w.-]+)>([\s\S]*?)(?:<\/function>|<\/tool_call>|$)/g)) {
    const args = {};
    for (const p of m[2].matchAll(/<parameter=([\w.-]+)>([\s\S]*?)(?:<\/parameter>|(?=<parameter=)|$)/g)) {
      const raw = p[2].replace(/^\n/, '').replace(/\n$/, '');
      try { args[p[1]] = /^[[{]|^(true|false|null|-?\d+(\.\d+)?)$/.test(raw.trim()) ? JSON.parse(raw.trim()) : raw; } catch { args[p[1]] = raw; }
    }
    add(m[1], args);
  }
  if (!calls.length) {
    for (const m of src.matchAll(/<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/g)) {
      try {
        const o = JSON.parse(m[1]);
        const args = typeof o.arguments === 'string' ? JSON.parse(o.arguments) : (o.arguments ?? o.parameters);
        add(o.name, args);
      } catch { /* not a call */ }
    }
  }
  if (!calls.length && bareOf) { // the WHOLE reply is one offered tool name and one JSON object
    const m = /^([A-Za-z_][\w.-]*)\s*(\{[\s\S]*\})$/.exec(src.trim());
    if (m && bareOf.has(m[1])) { try { const args = JSON.parse(m[2]); if (args && typeof args === 'object' && !Array.isArray(args) && (required?.get(m[1]) ?? []).every((k) => k in args)) add(m[1], args); } catch { /* not a call */ } }
  }
  return calls;
}

/** The reply with any written-out tool calls taken away. */
export function stripToolMarkup(text) {
  return String(text ?? '')
    .replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '')
    .replace(/<function=[\w.-]+>[\s\S]*?(<\/function>|$)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const toolNames = (list) => new Set((list ?? []).map((d) => d.function?.name).filter(Boolean));
/** The reply so far could still turn out to be only a tool name and one JSON object. */
function couldBeBare(text, names) {
  const t = text.trimStart();
  if (!t) return true;
  for (const n of names) if (n.startsWith(t)) return true;
  const m = /^([A-Za-z_][\w.-]*)\s*(\{|$)/.exec(t);
  return Boolean(m && names.has(m[1]));
}

/** Turn the gathered fragments into complete tool calls. */
function finishCalls(toolCalls) {
  return [...toolCalls.values()].map((call) => ({
    id: call.id || `call_${call.name}`,
    type: 'function',
    function: { name: call.name, arguments: call.arguments || '{}' },
    ...(call.extra ? { extra_content: call.extra } : {}), // Gemini signs its calls and wants the signature back with them
  }));
}

/** Gather the fragments of a tool call that arrive over several frames. */
function collectToolCall(into, fragments) {
  if (!Array.isArray(fragments)) return;
  for (const fragment of fragments) {
    const index = fragment?.index ?? 0;
    const existing = into.get(index) ?? { id: '', name: '', arguments: '' };
    if (fragment.id) existing.id = fragment.id;
    if (fragment.function?.name) existing.name += fragment.function.name;
    if (fragment.function?.arguments) existing.arguments += fragment.function.arguments;
    if (fragment.extra_content) existing.extra = fragment.extra_content;
    into.set(index, existing);
  }
}

/**
 * ROLES: strict chat templates (some Mistral and local models) refuse two messages of the same role in a row. A note added in front of the person's
 * message (a connector's instructions, a task note) or a screenshot sent as its own message would make two. Only the REQUEST changes, never the saved chat:
 * plain user+user and assistant+assistant messages become one (two strings joined by a blank line; if either holds parts, one list of parts with the pictures in
 * order). A tool message, an assistant message with tool_calls and system messages are never touched, so every tool_call_id stays next to its result.
 */
export function mergeSameRole(messages) {
  const plain = (m) => m && (m.role === 'user' || m.role === 'assistant') && !m.tool_calls && (typeof m.content === 'string' || Array.isArray(m.content));
  const parts = (c) => (Array.isArray(c) ? c : [{ type: 'text', text: c }]);
  const out = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (last && plain(last) && plain(m) && last.role === m.role) {
      const reasoned = [last.reasoning_content, m.reasoning_content].filter(Boolean).join('');
      out[out.length - 1] = { ...last, ...(reasoned ? { reasoning_content: reasoned } : {}), content: typeof last.content === 'string' && typeof m.content === 'string' ? `${last.content}

${m.content}` : [...parts(last.content), ...parts(m.content)] };
    } else out.push(m);
  }
  return out;
}

/** PV-1: did the provider answer 400 and say the trouble is the tools (\"does not support tools\", \"tools is not allowed\")? */
export function refusesTools(err) {
  if (!err || err.code !== 'chat.http') return false;
  const m = String(err.message ?? '');
  const detail = m.split(':').slice(1).join(':');
  // the refusal is ABOUT tools ("tools is not supported", "does not support function calling"), not a message that merely holds the word
  const about = /\b(tools?|function[ _-]?call(ing|s)?)\b[^.]{0,60}\b(not|n't|unsupported|invalid|unknown|cannot|can't|no support)\b|\b(not|n't|unsupported|no support for|does not support|doesn't support|cannot use|can't use)\b[^.]{0,40}\b(tools?|function[ _-]?call(ing|s)?)\b/i;
  return /answered (400|404|405|415|422)\b/.test(m) && about.test(detail) && !/max_tokens|context|too (large|long)|rate/i.test(detail);
}

const lastUserText = (messages) => {
  const last = [...(messages ?? [])].reverse().find((m) => m.role === 'user');
  return Array.isArray(last?.content) ? last.content.map((p) => p.text ?? '').join(' ') : String(last?.content ?? '');
};

/**
 * PV-3: the fake provider's tool calls. A person's message holding `[[call name {json}]]` lines makes this stand-in ask for those tools one after
 * another (through the real tool loop), then answer `Scripted: <last result>`. It is the fetch the loop uses in fake mode, so a test reaches
 * connectors, skills and the permission checks through a real chat without a real model.
 */
async function scriptedFetch(_url, init) {
  const body = JSON.parse(init.body);
  const msgs = body.messages ?? [];
  const at = msgs.map((m) => m.role).lastIndexOf('user');
  const markers = [...lastUserText(msgs.slice(0, at + 1)).matchAll(/\[\[call ([\w-]+) (\{[\s\S]*?\})\]\]/g)];
  const results = msgs.slice(at + 1).filter((m) => m.role === 'tool');
  const frame = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
  const next = markers[results.length];
  const sse = next
    ? frame({ tool_calls: [{ index: 0, id: `call_${results.length}`, function: { name: next[1], arguments: next[2] } }] })
    : frame({ content: `Scripted: ${String(results.at(-1)?.content ?? '').slice(0, 400)}` });
  return new Response(`${sse}data: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}


/** The request fields a Thinking choice adds (see src/providers/thinking.js). */
const THINKING_KEYS = ['reasoning_effort', 'reasoning', 'thinking', 'reasoning_budget', 'chat_template_kwargs']; // the last two are a thinking cap a person set (v0.1.23): a provider that refuses it is asked again once without it

/** W4-13b: did the provider answer 400 and say the trouble is the reasoning or thinking field, which this request carries? */
export function refusesThinking(err, body) {
  if (!err || err.code !== 'chat.http' || !THINKING_KEYS.some((k) => body && k in body)) return false;
  const m = String(err.message ?? '');
  const detail = m.split(':').slice(1).join(':');
  const about = /\b(reasoning|thinking)(_effort|_budget)?\b[^.]{0,60}\b(not|n't|unsupported|invalid|unknown|unrecognized|cannot|can't|no support)\b|\b(not|n't|unsupported|invalid|unknown|unrecognized|no support for|does not support|doesn't support)\b[^.]{0,40}\b(reasoning|thinking)(_effort|_budget)?\b|\b(chat_template_kwargs|enable_thinking)\b[^.]{0,60}\b(not|n't|unsupported|invalid|unknown|unrecognized|cannot|can't|no support|extra|unexpected)\b|\b(extra|unexpected|unrecognized|unknown)\b[^.]{0,40}\b(chat_template_kwargs|reasoning_budget)\b/i;
  return /answered (400|404|405|415|422)\b/.test(m) && about.test(detail) && !/max_tokens|context|too (large|long)|rate/i.test(detail);
}

/** Deterministic stand-in so the UI is fully exercisable offline. */
export async function* fakeStream(model, messages, signal) {
  const last = [...messages].reverse().find((m) => m.role === 'user');
  // The content may be a list of parts when a picture was attached.
  const content = Array.isArray(last?.content)
    ? last.content.map((part) => part.text ?? '').join(' ')
    : String(last?.content ?? '');
  const reply = [
    `This is a local test reply from ${model || 'a model'}.`,
    '',
    `**You said:** ${content}`,
    '',
    '```js',
    'console.log("hello from the test reply");',
    '```',
  ].join('\n');
  // A prompt that asks for a long answer is streamed slowly (a few seconds), so a test can press Stop mid-reply on a busy machine.
  const gap = /long answer/i.test(content) ? 80 : 8;
  for (const word of reply.split(/(\s+)/)) {
    if (signal?.aborted) return;
    await new Promise((r) => setTimeout(r, gap));
    yield word;
  }
}

/**
 * W6-3: does this reply stop to ask permission for the work it was given ("Please confirm that you would like me to...")?
 * A real decision is asked with ask_user, which waits; a closing question like this one is a stop that should not happen.
 */
/**
 * W6-12: does the reply say plainly that the work is finished, or that it is blocked? Then it is left alone, even if the task list
 * still has open steps (a model that says "I cannot go on without the API key" must not be pushed to carry on).
 */
export function statesDoneOrBlocked(text) {
  const tail = String(text ?? '').trim().split(/\n{2,}/).pop().slice(-400);
  return /\b(all (the )?(steps|tasks|work|of it) (is |are )?(done|complete|finished)|(is|are|now|all) (done|finished|complete(d)?|built|ready|fixed|working)|(checks|tests) pass|finished|nothing (more|else|left)|(i('m| am)|i have been|it is) (blocked|stuck)|cannot (continue|proceed|go on)|can'?t (continue|proceed|go on)|unable to (continue|proceed)|blocked (on|by))\b/i.test(tail);
}

/** RT3: does the reply ask the person to paste, send or upload the data themselves ("please paste the comments")? */
export function asksForPastedData(text) {
  const tail = String(text ?? '').trim().split(/\n{2,}/).pop().slice(-600);
  // The thing asked for is the data itself (comments, text, numbers, an export), not an error message, a clarifying detail or "share this report".
  const DATA = '(comments?|captions?|text|data|content|contents|numbers|figures|export|posts?|transcripts?|screenshots?|page (source|text))';
  const ask = '\\b(please|could you|can you|would you|kindly|you (can|could|may|need to|will need to|should))\\b[^.?!]{0,60}';
  return new RegExp(ask + '\\b(paste|copy( and paste)?)\\b', 'i').test(tail)
    || new RegExp(ask + '\\b(send( me)?|upload|provide|share|give me|attach)\\b[^.?!]{0,40}\\b' + DATA + '\\b', 'i').test(tail)
    || /\b(paste|upload) (them|those|the (comments?|text|data|export|numbers))\b/i.test(tail);
}

/** RT4 (item 10): what the model is told after the person clicks No: plain, and it names what was declined. */
export function declinedText(what) {
  const w = String(what ?? 'this').replace(/\s+/g, ' ').trim().slice(0, 120) || 'this';
  return `The person declined ${w}. Don't do it, and don't do the same thing another way; carry on with the rest of the job without it, or ask the person.`;
}

// Bunny's own data folder holds the account name in its path: no tool error writes it out, however it is spelled. Nothing else is replaced (projects lie below the home folder).
const ownFolders = new Map(); // folder as given -> what finds it in a message
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** One name of the path, or its short 8.3 spelling (SOMEON~1) where Windows would give it one. */
const eitherSpelling = (name) => {
  const [, stem, ext = ''] = /^(.*?)(?:\.([^.]*))?$/.exec(name);
  if (stem.length <= 8 && ext.length <= 3 && !name.includes(' ')) return literal(name);
  const short = stem.replace(/[ .]/g, '').slice(0, 6);
  return `(?:${literal(name)}|${literal(short)}~\\d+${ext ? literal(`.${ext.slice(0, 3)}`) : ''})`;
};
export function hideInToolErrors(dir) {
  const names = String(dir ?? '').split(/[\\/]+/).filter(Boolean);
  if (names.length < 2) return; // never a whole drive
  // either slash, also doubled as in JSON; a folder beside it whose name only starts the same is left alone, and so is worktrees below it (a chat's copy of a project is the person's)
  ownFolders.set(dir, new RegExp(`${names.map(eitherSpelling).join('(?:\\\\|/)+')}(?![\\w-])(?!(?:\\\\|/)+(?:worktrees|worktr~\\d+)(?![\\w-]|\\.\\w))`, 'gi'));
}

/** RT4 (item 4): a failed tool comes back as "ERROR: ..." with one next step for the kinds of failure that have one. */
export function toolErrorText(message) {
  let said = String(message ?? '');
  for (const own of ownFolders.values()) said = said.replace(own, "Bunny's data folder");
  const m = said.replace(/\s+/g, ' ').trim() || 'The tool failed.';
  let hint = 'Read the message, change something, and try a different approach.';
  if (/\bold_text was not found in\b/i.test(m)) hint = 'Read the file again, then copy the exact lines you want to change (an earlier edit may already have changed them).';
  else if (/not found|no such file|ENOENT|does not exist|cannot find|could not find/i.test(m)) hint = 'List the folder to see the real name, then try again with it.';
  else if (/appears \d+ times|more than once|not unique|matches \d+/i.test(m)) hint = 'Read the file again and add lines around the snippet so it matches exactly once.';
  else if (/permission|EACCES|EPERM|not allowed|denied|blocked/i.test(m)) hint = "Bunny or the person blocked this. Don't repeat it or get the same result another way; carry on without it, or ask the person.";
  else if (/timed out|timeout|ETIMEDOUT/i.test(m)) hint = 'Try once more with a smaller step, or use another source.';
  else if (/ECONN|ENOTFOUND|network|fetch failed|getaddrinfo|unreachable/i.test(m)) hint = 'Check the address, or use another source.';
  return `ERROR: ${m.replace(/^The tool failed:\s*/i, '')} Next step: ${hint}`;
}

/** Is this tool result a failure the model should change course on? */
export function isToolFailure(result) {
  return /^(ERROR:|The tool failed)/.test(String(result ?? '')) || /^\[exit code [1-9]\d*/.test(String(result ?? ''));
}

/** RT4 (item 1): does the reply say plainly that it did not or could not check the work? ("Not checked: ...") */
export function statesNotChecked(text) {
  return /\bnot checked\b|\b(could not|couldn['’]?t|can(not|['’]?t)|unable to|was(n['’]?t| not) able to)\s+(check|run|test|verify)|\bno (tests?|checks?) (exist|to run)|\bnothing to (check|run|test)\b/i.test(String(text ?? ''));
}

/** RT4 (item 1): is this command the project's own check (tests, build, lint, type check)? */
export function isCheckCommand(command) {
  return /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(test|build|lint|check|typecheck|verify|gate)\b|\bnode\s+(--test|scripts[\\/]gate|scripts[\\/]unit)|\b(tsc|eslint|prettier\s+--check|pytest|jest|vitest|mocha|playwright\s+test|ruff|flake8|mypy|pyright|cargo\s+(test|build|check|clippy)|go\s+(test|build|vet)|dotnet\s+(test|build)|mvn\s+(test|verify|package)|gradle\w*\s+(test|build|check)|make\s+(test|check|build)|php(unit)?\s+(artisan\s+test|vendor)|rspec|rake\s+test)\b/i.test(String(command ?? ''));
}

/** RT3: does the reply say it could not do the work ("I was unable to run the tests", "I couldn't open it")? */
export function saysItCouldNot(text) {
  const tail = String(text ?? '').trim().split(/\n{2,}/).pop().slice(-500);
  return /\b(unable to|not able to|was(n['’]?t| not) able to|could(n['’]?t| not)|can(not|['’]?t)|failed to|did(n['’]?t| not) (work|succeed))\b/i.test(tail);
}

export function asksPermissionToContinue(text) {
  const tail = String(text ?? '').trim().split(/\n{2,}/).pop().slice(-400);
  // Handing the turn back, as a question or as a statement.
  return /\b(please confirm|would you like( me)? to|do you want me to|shall i|should i\b|want me to|ready for me to|can i (proceed|go ahead|continue)|may i (proceed|go ahead|continue)|let me know (if|when|whether|how|once)|tell me (if|when|whether|to)|say the word|just say|awaiting your|once you (confirm|say|approve)|when you('re| are) ready|whenever you('re| are) ready|if you('d| would) like|if you want me to)\b/i.test(tail);
}

/**
 * A typed answer to "keep going?" that starts with a go-ahead word and then says to stop ("continue, stop", "yes, but don't"), as opposed to a
 * go-ahead that only uses a stop-like word ("yes, no problem", "continue, don't stop", "carry on, not a problem").
 */
export function goesThenStops(text) {
  const head = String(text ?? '').trim();
  if (!/^(keep (going|trying)|carry on|go on|continue|yes)\b/i.test(head)) return false;
  const rest = head.replace(/^(keep (going|trying)|carry on|go on|continue|yes)\b[\s,.;:!-]*/i, '');
  if (/^(?:don'?t|do not|no need to|not)\s+(?:stop|wait|hold|pause|stopping|worry)\b/i.test(rest)) return false; // "don't stop", "no need to stop"
  if (/^(?:no|not)\s+(?:problem|problems|worries|worry|rush|issue|issues|a problem|an issue|at all|doubt)\b/i.test(rest)) return false; // "no problem"
  return /^(?:stop|don'?t|do not|no|not|wait|hold)\b/i.test(rest);
}
