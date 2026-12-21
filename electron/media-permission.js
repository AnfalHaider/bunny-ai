// The permissions Bunny's own pages are given on the shared default session, and nothing else. The default session is shared by the main window, the Quick ask bar and artifact windows, so ONE handler
// lives on it (main.js) and refuses everything it does not name. Named, for Bunny's own page in a Bunny window only:
//   media (VOICE-INPUT: the microphone, audio ONLY, never video or audio with video), notifications (the "reply is ready" notice), fullscreen (the full-screen view),
//   clipboard-sanitized-write (the Copy buttons).
// Refused: every other permission (camera, screen, location, clipboard-read, midi, openExternal, ...), and any page that is not one of Bunny's own pages (the bar is a file page, an artifact is a
// model-written page, a browser panel is another site), and any web contents that is not a Bunny window of its own (a panel view is not).
import { isOwnPage } from './own-pages.js';

export const OWN_PAGE_PERMISSIONS = Object.freeze(['notifications', 'fullscreen', 'clipboard-sanitized-write']);

/**
 * @param {{ permission: string, mediaTypes?: string[], mediaType?: string, url: string, origin: string, inBunnyWindow: boolean }} ask
 * `mediaTypes` is what a permission REQUEST carries; `mediaType` is what a permission CHECK carries.
 */
export function permissionAllowed({ permission, mediaTypes, mediaType, url, origin, inBunnyWindow }) {
  if (inBunnyWindow !== true || !isOwnPage(url, origin)) return false;
  if (permission === 'media') return Array.isArray(mediaTypes) ? mediaTypes.length === 1 && mediaTypes[0] === 'audio' : mediaType === 'audio';
  return OWN_PAGE_PERMISSIONS.includes(permission);
}

/** Put the handlers on a session. `windowOf(webContents)` returns the Bunny window that owns those contents, or null (a panel view, a bar that is gone). */
export function installMediaPermission(ses, { getOrigin, windowOf }) {
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(permissionAllowed({ permission, mediaTypes: details?.mediaTypes, url: details?.requestingUrl ?? contents?.getURL?.(), origin: getOrigin(), inBunnyWindow: Boolean(windowOf(contents)) }));
  });
  ses.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => permissionAllowed({
    permission, mediaType: details?.mediaType, url: details?.requestingUrl ?? requestingOrigin, origin: getOrigin(), inBunnyWindow: Boolean(contents && windowOf(contents)),
  }));
}
