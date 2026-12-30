// Pasting and dropping into the message box: what is taken, and what a picture must be. No page access, so it is tested directly.
export const MAX_PICTURE_PIXELS = 40_000_000;
const MAX_PER_MESSAGE = 8;
const NOT_A_PICTURE = 'was not added: it is not a PNG, JPEG, WebP or GIF picture.';

/** The kind and size of a picture, read from its header bytes (nothing is decoded); null for anything else. */
export function sniffPicture(b) {
  const at = (i, text) => [...text].every((c, n) => b[i + n] === c.charCodeAt(0));
  const be = (i, n) => b.subarray(i, i + n).reduce((v, x) => v * 256 + x, 0);
  const le = (i, n) => b.subarray(i, i + n).reduceRight((v, x) => v * 256 + x, 0);
  const found = (type, ext, width, height) => (width > 0 && height > 0 ? { type, ext, width, height } : null);
  if (b.length >= 24 && at(0, '\x89PNG\r\n\x1a\n') && at(12, 'IHDR')) return found('image/png', 'png', be(16, 4), be(20, 4));
  if (b.length >= 10 && (at(0, 'GIF87a') || at(0, 'GIF89a'))) return found('image/gif', 'gif', le(6, 2), le(8, 2));
  if (b.length >= 30 && at(0, 'RIFF') && at(8, 'WEBP')) {
    if (at(12, 'VP8X')) return found('image/webp', 'webp', le(24, 3) + 1, le(27, 3) + 1);
    if (at(12, 'VP8L')) return found('image/webp', 'webp', (le(21, 4) & 0x3fff) + 1, ((le(21, 4) >>> 14) & 0x3fff) + 1);
    if (at(12, 'VP8 ')) return found('image/webp', 'webp', le(26, 2) & 0x3fff, le(28, 2) & 0x3fff);
    return null;
  }
  if (b.length >= 4 && b[0] === 255 && b[1] === 216) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 255) return null;
      const mark = b[i + 1];
      if (mark === 255) { i += 1; continue; }
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return found('image/jpeg', 'jpg', be(i + 7, 2), be(i + 5, 2));
      i += mark === 0x01 || (mark >= 0xd0 && mark <= 0xd9) ? 2 : 2 + be(i + 2, 2);
    }
  }
  return null;
}

/** What a paste attaches. With any text on the clipboard the text is pasted and nothing is attached (Word, Excel and web pages add a picture of the text). Only picture files are taken; pasted HTML is never read. */
export function pastedPictures({ text, items }) {
  if (text) return [];
  return [...items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean);
}

const stamp = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;

/** The files that may be attached, and a line for each that may not. A pasted file must be a picture and is renamed; a dropped file that is not one goes through as with the + button. */
export async function takeIn(list, { pasted, held, now = new Date(), used = [] }) {
  const files = [];
  const problems = [];
  const names = new Set(used);
  for (const file of list) {
    if (held + files.length >= MAX_PER_MESSAGE) { problems.push(`A message holds ${MAX_PER_MESSAGE} files; the rest were not added.`); break; }
    if (!pasted && !file.type.startsWith('image/')) { files.push(file); continue; }
    const label = pasted ? 'The pasted picture' : file.name;
    const picture = sniffPicture(new Uint8Array(await file.arrayBuffer()));
    if (!picture) { problems.push(`${label} ${NOT_A_PICTURE}`); continue; }
    if (picture.width * picture.height > MAX_PICTURE_PIXELS) { problems.push(`${label} was not added: it is too large (${picture.width} × ${picture.height} pixels).`); continue; }
    let name = file.name;
    if (pasted) {
      const base = `Pasted picture ${stamp(now)}`;
      name = `${base}.${picture.ext}`;
      for (let n = 2; [...names].some((x) => x.replace(/\.\w+$/, '') === name.replace(/\.\w+$/, '')); n += 1) name = `${base} (${n}).${picture.ext}`;
    }
    names.add(name);
    files.push(name === file.name && picture.type === file.type ? file : new File([file], name, { type: picture.type }));
  }
  return { files, problems };
}
