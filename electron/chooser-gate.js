// Window-only choosers (Attach, Choose a folder): only Bunny's own page may ask, and one chooser is open per window at a time (a second request while one is
// open is refused, so a page cannot stack dialogs). `busy` is what the refused caller gets back (each handler keeps the shape its page already reads).
export function createChooserGate({ allowedSender }) {
  const open = new Set();
  return {
    guard(handler, busy) {
      return async (event, ...args) => {
        if (!allowedSender(event)) return { ok: false, message: 'Not allowed' };
        const key = event?.sender?.id ?? 'window';
        if (open.has(key)) return typeof busy === 'function' ? busy() : busy;
        open.add(key);
        try { return await handler(event, ...args); } finally { open.delete(key); }
      };
    },
  };
}
