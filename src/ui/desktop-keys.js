// Ctrl+N (new chat), Ctrl+J (Workbench) and Ctrl+B (sidebar) belong to the desktop app only: in a browser tab they are the browser's own keys
// (new window, downloads, bookmarks), and on a phone there is no keyboard to speak of. One place decides which key it is and whether it may act.

/** The desktop app has the preload bridge; a browser tab never does. */
export const isDesktopApp = (win = globalThis.window) => Boolean(win?.bunnyDesktop);

const ACTIONS = { n: 'new-chat', j: 'workbench', b: 'sidebar' };

/**
 * Which desktop shortcut a key press is, or null. Nothing outside the desktop app, no Shift/Alt, no key repeat, and no Ctrl+B
 * where a text editor uses it for bold (an editable element that is not a plain text box).
 * @param {{ key: string, ctrlKey?: boolean, metaKey?: boolean, shiftKey?: boolean, altKey?: boolean, repeat?: boolean, target?: any }} e
 */
export function desktopKeyAction(e, win = globalThis.window) {
  if (!isDesktopApp(win)) return null;
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.repeat) return null;
  const action = ACTIONS[String(e.key).toLowerCase()];
  if (!action) return null;
  const t = e.target;
  if (action === 'sidebar' && t?.isContentEditable) return null;
  return action;
}
