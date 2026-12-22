/**
 * v0.1.21 L4: when a model asks the person for a capability, a tool Bunny already has may do the job (a picture or document in the work folder is read_file;
 * a web page is read_url). The model is told the exact tool and path instead of the person being shown a card. Also: what a refusal leaves, and a check that a
 * file said to be unreadable was really tried. General: nothing here knows a particular file or test.
 */
import { readdirSync } from 'node:fs';
import { findElsewhere } from './namedOutputs.js';

const PICTURE_EXT = 'png|jpe?g|gif|webp|bmp';
const DOC_EXT = 'pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|md|csv|json|html?';
const FILE_RE = new RegExp(`(?:^|[\\s"'\`(])([\\w][\\w./\\\\ -]{0,80}?\\.(?:${PICTURE_EXT}|${DOC_EXT}))(?=$|[\\s"'\`),.;:!?])`, 'gi');
const NAME_RE = new RegExp(`[\\w][\\w.-]*\\.(?:${PICTURE_EXT}|${DOC_EXT})\\b`, 'gi');
const PICTURE_ONLY = new RegExp(`\\.(?:${PICTURE_EXT})$`, 'i');
const PICTURE_WORDS = /\b(?:screenshots?|pictures?|images?|photos?|pngs?|jpe?gs?)\b/i;
// Withheld only when the need is PURELY to read or look at content. An action, an app, or how something renders is a real need for the capability.
const ON_SCREEN = /\b(?:click|double-click|type into|keyboard|mouse|on[- ]screen|(?:the|my|your|this) screen|the desktop|open (?:the |an? )?\w+ app)\b/i;
const ACTION = /\b(?:crop|resize|rotate|edit|annotate|draw|print|save|export|fill(?:ed)?(?: in)?|submit|upload|send|install|launch|automate|record|take a screenshot|screenshot of|screen capture|build (?:me )?an? tool|make (?:me )?an? tool|write an? tool|create an? tool|paint|edge|chrome|firefox|safari|word|excel|powerpoint|photoshop|notepad|app|form|renders?|rendered|looks? (?:right|correct|ok|okay|fine|good|wrong|broken)|layout|display(?:s|ed)?|every|each)\b/i;
const READ_NEED = /\b(?:read|look(?:ing)? at|view|see|check|summari[sz]e|go through|what(?:'s| is| does)|contents?|says?|text|words|timeline|compare|extract|list|transcribe)\b/i;
const REPLACEABLE = new Set(['computer_use', 'custom_tools', 'new_tool']);
const base = (p) => String(p ?? '').replace(/\\/g, '/').split('/').pop().toLowerCase();

const namesIn = (text) => [...new Set([...String(text ?? '').matchAll(NAME_RE)].map((m) => m[0]))];
const existing = (root, names) => names.filter((n) => root && findElsewhere(root, n)).map((n) => {
  const full = findElsewhere(root, n);
  return String(full).replace(/\\/g, '/').slice(String(root).replace(/\\/g, '/').length).replace(/^\//, '') || n;
});
const picturesIn = (root) => { try { return readdirSync(root, { withFileTypes: true }).filter((e) => e.isFile() && PICTURE_ONLY.test(e.name)).map((e) => e.name).sort().slice(0, 6); } catch { return []; } };

/** @returns {string|null} what to tell the model instead of showing the person a card */
export function alreadyHave({ capability, reason, typed, root, offered, seen = null }) {
  if (!REPLACEABLE.has(capability)) return null;
  if (seen?.has(capability)) return null; // once per capability in a reply: a second request is the person's to answer, with the reason on the card
  const have = new Set(offered ?? []);
  const text = `${reason ?? ''}\n${(typed ?? []).at(-1) ?? ''}`;
  if (ON_SCREEN.test(text) || ACTION.test(text) || !READ_NEED.test(text)) return null;
  const answer = pureRead({ capability, text, root, have });
  if (answer && seen) seen.add(capability);
  return answer;
}

function pureRead({ capability, text, root, have }) {
  if (have.has('read_file') && root) {
    let files = existing(root, namesIn(text));
    if (!files.length && PICTURE_WORDS.test(text)) files = picturesIn(root);
    if (files.length) {
      const pictures = files.some((f) => PICTURE_ONLY.test(f));
      return `You do not need ${capability.replace(/_/g, ' ')} for that: read_file already opens ${pictures ? 'pictures (you get the words in them, and the picture itself if this model can look at pictures)' : 'documents and text files'} in the work folder. `
        + `Call read_file with path "${files[0]}"${files.length > 1 ? ` (then ${files.slice(1, 6).map((f) => `"${f}"`).join(', ')})` : ''} now. The person was not asked for anything.`;
    }
  }
  if (have.has('read_url')) {
    const url = /https?:\/\/[^\s"'<>)]+/i.exec(text)?.[0];
    if (url) return `You do not need ${capability.replace(/_/g, ' ')} for that: read_url reads a web page. Call read_url with url "${url}" now. The person was not asked for anything.`;
  }
  return null;
}

const CAN = [
  [['read_file'], 'read_file: text, code, documents and pictures (with the words in them) in the work folder'],
  [['list_files', 'search_files', 'find_files'], 'list_files / search_files: look through the folder'],
  [['write_file', 'edit_file', 'append_file'], 'write_file / edit_file / append_file: change files in the folder'],
  [['run_command'], 'run_command: run commands in the folder'],
  [['read_url', 'web_search'], 'read_url / web_search: read web pages and search the web'],
];
/** @returns {string} what can still be done with the tools that are really on ('' when none of these) */
export function stillCan(toolNames) {
  const have = new Set(toolNames ?? []);
  const lines = CAN.filter(([names]) => names.some((n) => have.has(n))).map(([, line]) => line);
  return lines.length ? `What you can still do with the tools that are on: ${lines.join('; ')}.` : '';
}

const CANT = /\b(?:can(?:no|')t|cannot|could(?:n't| not)|unable to|not able to|isn't able to|no way to)\b[^.\n]{0,50}\b(?:read|open|view|see|access|look at|process|extract)\b|\b(?:cannot|can't) be (?:read|opened|viewed|accessed)\b/i;
// asking for a file's CONTENT ("type out", "paste the text", "transcribe", "tell me what X says", "describe what is in X"): not "copy X into out/" or "share X with Dana", which are decisions
const ASKS_CONTENT = /\b(?:type (?:it |them |this |that )?out|type (?:in )?(?:what|the (?:text|words|contents?))|paste (?:in |here )?(?:the |its |their )?(?:text|words|contents?|it|them)|re-?type|transcribe|tell me what\b|what (?:does|do|is)\b[^?\n]{0,40}\b(?:say|says|in it|inside)\b|describe (?:what(?:'s| is) in|the contents? of|what it says)|copy (?:out )?the (?:text|words|contents?)|send me the (?:text|words|contents?)|write out (?:what|the (?:text|words|contents?)))/i;
const TYPE_OUT = ASKS_CONTENT;
/** @returns {string|null} a nudge, once: the reply says a file cannot be read (or asks the person to type it out) but read_file was never tried on it */
export function unreadClaim({ text, typed, root, tried }) {
  const said = String(text ?? '');
  const triedSet = new Set((tried ?? []).map(base));
  const named = existing(root, namesIn(`${said}\n${(typed ?? []).join('\n')}`));
  const claim = CANT.test(said) || (TYPE_OUT.test(said) && existing(root, namesIn(said)).length > 0);
  if (!claim) return null;
  let files = named;
  if (!files.length && PICTURE_WORDS.test(`${said}\n${(typed ?? []).join('\n')}`)) files = picturesIn(root);
  const unread = files.filter((f) => !triedSet.has(base(f)));
  if (!unread.length) return null;
  const list = unread.slice(0, 4).map((f) => `"${f}"`).join(', ');
  return `You said a file cannot be read, or asked the person to type it out, but read_file has not been tried on ${list}. read_file opens pictures (you get the words in them, and the picture itself if this model can look at pictures) and documents. Call read_file with path ${list.split(', ')[0]} now, and only say it cannot be read if that fails.`;
}

/** The files a question asks the person to type out, that are in the folder and were never tried. */
export function typedOutFiles({ question, root, tried }) {
  if (!ASKS_CONTENT.test(String(question ?? ''))) return [];
  const triedSet = new Set((tried ?? []).map(base));
  return existing(root, namesIn(question)).filter((f) => !triedSet.has(base(f)));
}

/** A picture read that returns only the words recognised in it says so; null when no words were found (the existing message stands). */
export function picturesWordsResult(label, words, { vision } = {}) {
  if (!words) return null;
  return `Words read from the picture (${label}): this is text recognised in it by Bunny, not a description of the picture. Cite these words as read; what the picture shows beyond them (layout, people, colours) is not known to you${vision === false ? ', because this model cannot look at pictures (the picker marks the models that can)' : ''}.\n${words}`;
}
