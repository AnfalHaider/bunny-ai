/** Every chat call also says what it showed about the key it used: answered, or refused (401). No request is sent for this, and the key goes nowhere else. */
export function watchKey(streamChat, registry, changed) {
  return async function* watched(args) {
    let ticket = args.apiKey && !args.fake ? registry.keyTicket(args.baseUrl) : null;
    const answered = (status) => { if (ticket && registry.keyAnswered(ticket, status)) changed(); ticket = null; };
    try {
      for await (const delta of streamChat(args)) { answered(200); yield delta; }
    } catch (err) {
      if (err?.status === 401) answered(401);
      throw err;
    }
  };
}
