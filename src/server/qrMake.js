// make_qr: a QR code of a text as a new .png or .svg file. The code is built in the file worker; this module checks the call and words it.
import { inWorker } from './csvRead.js';

const MAX_TEXT = 1500;

export const qrToolDefinition = () => ({
  type: 'function',
  function: {
    name: 'make_qr',
    description: 'Make a QR code picture that holds exactly the given text (a link, Wi-Fi details, a note) and save it as a new .png or .svg file in the folder. It never replaces a file. At most 1,500 characters.',
    parameters: { type: 'object', properties: { text: { type: 'string', description: 'What the code holds, exactly as given' }, path: { type: 'string', description: 'The new file, ending in .png or .svg' } }, required: ['text', 'path'] },
  },
});

export const describeQr = (args = {}) => `Make a QR code ${String(args.path ?? '').slice(0, 100)}`;

/** The checked call, or an Error in plain words. The text is not trimmed or changed. */
export function validateQr(args = {}) {
  const text = typeof args.text === 'string' ? args.text : '';
  const path = String(args.path ?? '').trim();
  if (!text) throw new Error('make_qr needs "text": what the code should hold. Nothing was written.');
  if (text.length > MAX_TEXT) throw new Error(`The text is ${text.length.toLocaleString('en-US')} characters; a code here holds at most 1,500 characters. Nothing was written.`);
  const type = /\.(png|svg)$/i.exec(path)?.[1]?.toLowerCase();
  if (!type) throw new Error('make_qr needs "path", a new file ending in .png or .svg. Nothing was written.');
  return { text, path, type };
}

/** What the card shows: where the file goes, then the text, whole. */
export const qrCard = ({ text, path }) => `Save a QR code as ${path}\n\nThe code will hold exactly this text:\n${text}`;

export async function buildQr({ text, type }) {
  const made = await inWorker({ job: 'qr', text, type }).catch((err) => {
    throw new Error(/too big/i.test(err.message) ? 'That is too much for one QR code: use a shorter text. Nothing was written.' : `The code could not be made (${err.message}). Nothing was written.`);
  });
  return Buffer.from(made.bytes);
}
