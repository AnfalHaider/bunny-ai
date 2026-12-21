// Fakes shaped like Electron's: an IPC event has a `sender` (a WebContents), and BrowserWindow.fromWebContents wants that WebContents, not the event.
// A fake that accepts anything hid a real bug in 0.1.18 (windowOf(event) in the Attach picker and Save as: "e.getOwnerBrowserWindow is not a function"). These fail the same way.
export const fakeWebContents = () => ({ id: 1, getOwnerBrowserWindow: () => ({ fakeWindow: true }) });
export const fakeEvent = (extra = {}) => ({ sender: fakeWebContents(), ...extra });
/** Like main.js windowOf: takes a WebContents. Anything else throws, as Electron does. */
export const strictWindowOf = (sender) => {
  if (typeof sender?.getOwnerBrowserWindow !== 'function') throw new TypeError('e.getOwnerBrowserWindow is not a function');
  return sender.getOwnerBrowserWindow();
};
