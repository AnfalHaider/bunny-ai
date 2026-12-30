/** The message that waits in line: typed while a reply runs, sent when that reply ends. Kept in this page only. */
export function createWaitLine({ busy, chat, failed, send, putBack, show }) {
  let held = null; // { text, files, chat }
  const drop = () => { const was = held; held = null; show(null); return was; };
  return {
    held: () => held,
    add(text, files) {
      if (held && held.chat !== chat()) drop(); // never joined to a message typed in another chat
      held = { text: held ? `${held.text}\n${text}` : text, files: [...(held?.files ?? []), ...files], chat: chat() };
      show(held);
    },
    /** Back into the message box: the person's Stop, Edit, or a reply that did not finish. */
    takeBack() { const was = held && drop(); if (was) putBack(was.text, was.files); },
    remove() { if (held) drop(); },
    /** A new chat has been given its id by its first message: what waits in it belongs to that id from here on. */
    bind(id) { if (held && held.chat === null) held.chat = id; },
    /** The person is leaving this chat: it stops waiting, and is handed back so its own chat can keep the words. */
    leave() { return held ? drop() : null; },
    /** A reply ended (or may have). Sends only when nothing runs, into the chat it was typed in. */
    ended() {
      if (!held || busy() || held.chat !== chat()) return;
      if (failed()) { this.takeBack(); return; }
      const was = drop();
      send(was.text, was.files);
    },
  };
}
