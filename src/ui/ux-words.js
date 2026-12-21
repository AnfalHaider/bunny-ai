// UX-AUDIT: the words of the new dialogs, first-run card and empty states, in the page's language (English when a key has no translation).
// Used by the pages that are not the chat (the chat has its own say()).
import { t, fill } from './i18n.js';

/** ux('confirm.deleteChat.go'), ux('confirm.deleteProject.many', { n: 3 }) */
export const ux = (key, vars = {}) => fill(t(key, (document.documentElement.lang || 'en').slice(0, 2)), vars);
