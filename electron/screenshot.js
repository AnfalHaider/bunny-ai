// One picture of the screen a window is on, taken with that window hidden, used by the Quick ask bar and by Bunny's own window ("Take a screenshot" in the "+" menu).
// The picture is returned as a data URL and kept only by whoever asked; nothing is written to disk. The window is shown again in every case.
import { MAX_IMAGE_BYTES } from './quick-ask-logic.js';

export const SHOT_FAILED = 'Bunny could not take a screenshot.';

/** @param {{ win: any, screen: any, desktopCapturer: any, settleMs?: number, maxBytes?: number, restore?: boolean }} d */
export async function takeScreenshot({ win, screen, desktopCapturer, settleMs = 250, maxBytes = MAX_IMAGE_BYTES, restore = true }) {
  const alive = () => Boolean(win) && !win.isDestroyed?.();
  if (!alive()) return { ok: false, message: SHOT_FAILED };
  try {
    const bounds = win.getBounds();
    const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
    win.hide(); // the window must not be in the picture
    await new Promise((r) => setTimeout(r, settleMs));
    const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const source = sources.find((s) => String(s.display_id) === String(display.id)) ?? sources[0];
    if (!source) return { ok: false, message: SHOT_FAILED };
    let image = source.thumbnail;
    let png = image.toPNG();
    for (let i = 0; i < 5 && png.length > maxBytes; i += 1) { // shrink until it fits what the chat accepts
      const s = image.getSize();
      image = image.resize({ width: Math.max(320, Math.floor(s.width * 0.7)) });
      png = image.toPNG();
    }
    if (!png.length || png.length > maxBytes) return { ok: false, message: 'The screenshot is over 3 MB.' };
    return { ok: true, data: `data:image/png;base64,${png.toString('base64')}` };
  } catch {
    return { ok: false, message: SHOT_FAILED };
  } finally {
    if (restore && alive()) { win.show(); win.focus(); }
  }
}
