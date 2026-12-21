// VOICE-INPUT: the one permission Bunny's windows may be given, the microphone, for Bunny's own pages in a Bunny window and nothing else.
// The default session is shared by the main window, the Quick ask bar and artifact windows, so ONE handler lives on it (main.js) and refuses everything it does not name:
// camera, screen, location, notifications, any other permission, audio together with video, any page that is not one of Bunny's own pages (the bar is a file page, an artifact is
// a model-written page, a browser panel is another site), and any web contents that is not a Bunny window of its own (a panel view is not).
import { isOwnPage } from './own-pages.js';

/**
 * @param {{ permission: string, mediaTypes?: string[], mediaType?: string, url: string, origin: string, inBunnyWindow: boolean }} ask
 * `mediaTypes` is what a permission REQUEST carries; `mediaType` is what a permission CHECK carries.
 */
export function mediaAllowed({ permission, mediaTypes, mediaType, url, origin, inBunnyWindow }) {
  if (permission !== 'media') return false;
  const audioOnly = Array.isArray(mediaTypes) ? mediaTypes.length === 1 && mediaTypes[0] === 'audio' : mediaType === 'audio';
  return audioOnly && inBunnyWindow === true && isOwnPage(url, origin);
}

/** Put the handlers on a session. `windowOf(webContents)` returns the Bunny window that owns those contents, or null (a panel view, a bar that is gone). */
export function installMediaPermission(ses, { getOrigin, windowOf }) {
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(mediaAllowed({ permission, mediaTypes: details?.mediaTypes, url: details?.requestingUrl ?? contents?.getURL?.(), origin: getOrigin(), inBunnyWindow: Boolean(windowOf(contents)) }));
  });
  ses.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => mediaAllowed({
    permission, mediaType: details?.mediaType, url: details?.requestingUrl ?? requestingOrigin, origin: getOrigin(), inBunnyWindow: Boolean(contents && windowOf(contents)),
  }));
}
