/**
 * LOCAL-MODELS T1, T2, T3 (Tech Lead's review of 521abb71): every model call goes through this wrapper.
 *  - T1: a call to Bunny local is counted while it runs, so the idle stop and a switch to another model wait for it, and each chunk keeps the server awake;
 *  - T2: a call that names no address (Bunny local is stopped: a scheduled run, a helper, another chat) says LM-18's sentence and starts nothing (R2-3);
 *  - T3: a call that names another local model than the one that runs is refused, never answered by the wrong model.
 */
import { LocalError } from './localModels.js';
import { localFetch } from './localFetch.js';

export const LOCAL_WAIT_SECONDS = 600; // one number: a chat's wait and a sitting of the tool check
const STALLED = 'The model on this PC was still reading after 10 minutes. Try a shorter chat or a smaller model.';
const TOO_LONG = "This model's memory on this PC is too small for this chat. Start a new chat, or close other apps and try again.";

/** What a runner's 400 is about, from its own words. The kind goes in the log; the words never do. */
export function refusalKind(message) {
  const m = String(message ?? '');
  if (/context|exceed|too long|n_ctx|tokens/i.test(m)) return 'too-long';
  if (/schema|grammar|parser/i.test(m)) return 'tool-format';
  if (/jinja|template|roles?\b|system (role|message)|alternat/i.test(m)) return 'chat-format';
  return 'other';
}
const REFUSED = {
  'tool-format': "The model on this PC can't read one of Bunny's tools, so it refused this message.",
  'chat-format': "The model on this PC refused this message: its chat format doesn't accept the way it was put.",
  other: 'The model on this PC refused this message.',
};

export function trackLocalCalls({ streamChat, localModels, isFake = () => false }) {
  return async function* tracked(opts) {
    if (!opts.fake && !opts.baseUrl) throw new LocalError('local.notRunning', "Bunny local was stopped, so this run didn't use it.", 409);
    const mine = !opts.fake && Boolean(localModels.ownsAddress?.(opts.baseUrl));
    if (mine) {
      const runs = localModels.runningModelId?.();
      if (runs && opts.model && opts.model !== runs) throw new LocalError('local.notRunning', "Bunny local is running another model, so this run didn't use it.", 409);
    }
    const end = mine ? localModels.beginCall() : null;
    // F4: the server answers only after it has read the whole prompt, so a local model may need minutes before its first words; stop still cancels
    const call = mine ? { ...opts, waitSeconds: LOCAL_WAIT_SECONDS, fetchImpl: (u, init) => localFetch(u, init, { port: new URL(opts.baseUrl).port }), retryWaits: [] } : opts; // nothing is tried again for a call to the runner: each try would read the whole prompt from the start (streamChat reads retryWaits, in every round); // the runner's own address only: no 300-second give-up by the built-in fetch
    try { for await (const delta of streamChat(call)) { if (mine) localModels.touch(); yield delta; } } catch (err) {
      if (mine && err?.name !== 'AbortError' && !opts.signal?.aborted) {
        const refusal = err?.status === 400 ? refusalKind(String(err?.message ?? '').replace(/^The provider answered 400:?/, '')) : undefined;
        const said = String(err?.message ?? '').replace(/^The provider answered 400:? ?/, '');
        const tokens = refusal ? Number(/\((\d+) tokens\)/.exec(said)?.[1]) || undefined : undefined;
        try { localModels.logCall?.({ model: opts.model, status: err?.status, code: err?.code, refusal, tools: refusal ? opts.tools?.length ?? 0 : undefined, tokens }); } catch { /* a note only */ }
        // a request longer than the model's memory on this PC: the server's own words (HTTP 400) are replaced by plain ones
        if (err?.code === 'chat.stalled') throw new LocalError('local.stalled', STALLED, 504);
        // the server's own route reads these to decide what a second, different request may leave out
        const refused = (e) => Object.assign(e, { refusal, runnerSaid: said });
        if (refusal === 'too-long') throw refused(new LocalError('local.tooLong', TOO_LONG, 400));
        // any other refusal: the same request would be refused again, so the person gets the reason, what to do, and the program's own words to copy
        if (refusal) throw refused(new LocalError('local.refused', `${REFUSED[refusal]} Sending it again won't help. Choose another model, or start a new chat. The model program said: ${said.slice(0, 300) || 'nothing'}`, 400));
      }
      throw err;
    } finally { end?.(); }
  };
}
