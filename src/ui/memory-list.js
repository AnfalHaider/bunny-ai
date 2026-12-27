// R7: "Your memories", inside Settings, Memory: the list, the suggestions from the open chat (?s=) and the add form.
import { tightRow } from './tight-rows.js';
import { ux } from './ux-words.js';

export function mountMemory({ getJSON, sendJSON, doc = document }) {
  const $ = (id) => doc.getElementById(id);
  const el = (tag, className, textContent) => Object.assign(doc.createElement(tag), { className, ...(textContent === undefined ? {} : { textContent }) });
  const fail = (err) => { $('memory-error').textContent = err?.message ?? 'That did not work.'; };
  const run = (fn) => async (...args) => { $('memory-error').textContent = ''; try { await fn(...args); } catch (err) { fail(err); } };

  async function renderSuggestions() {
    const host = $('memory-suggestions');
    // Suggestions come from the chat that is open, if there is one.
    const chatId = new URLSearchParams(location.search).get('s');
    if (!chatId) { host.hidden = true; return; }
    const suggestions = await sendJSON('/api/memory/suggestions', 'POST', { sessionId: chatId });
    host.replaceChildren();
    if (!suggestions.length) { host.hidden = true; return; }
    const head = el('div', 'row');
    head.append(el('div', 'name', 'Suggestions from this chat'), el('div', 'desc', 'Nothing is remembered until you accept it.'));
    host.append(head);
    for (const suggestion of suggestions) {
      const line = el('div', 'kv');
      const left = el('span', 'k', suggestion.text);
      left.append(el('div', 'desc', suggestion.reason));
      const right = el('span', 'v');
      const accept = el('button', 'primary small', 'Remember');
      accept.type = 'button';
      accept.addEventListener('click', run(async () => {
        await sendJSON('/api/memory', 'POST', { text: suggestion.text, source: 'chat' });
        await renderSuggestions();
        await renderMemory();
      }));
      right.append(accept);
      line.append(left, right);
      host.append(line);
    }
    host.hidden = false;
  }

  async function renderMemory() {
    const host = $('memory-list');
    const rows = await getJSON('/api/memory');
    host.replaceChildren();
    if (!rows.length) {
      const empty = el('div', 'row empty-list');
      empty.append(el('div', 'desc', ux('automation.empty.memory')));
      host.append(empty);
      return;
    }
    for (const m of rows) {
      const from = { chat: 'from a chat', auto: 'learned from a chat', import: 'imported from another assistant' }[m.source] ?? '';
      const toggle = el('label', 'switch');
      const box = el('input', '');
      box.type = 'checkbox';
      box.checked = Boolean(m.enabled);
      box.setAttribute('aria-label', `${m.text}: ${m.enabled ? 'Remembered' : 'off'}`);
      box.addEventListener('change', run(async () => {
        await sendJSON(`/api/memory/${m.id}`, 'PATCH', { enabled: box.checked });
        await renderMemory();
      }));
      toggle.append(box, el('span', '', m.enabled ? 'on' : 'off'));
      const remove = run(async () => { await sendJSON(`/api/memory/${m.id}`, 'DELETE'); await renderMemory(); });
      host.append(tightRow(doc, { name: m.text, dim: from, toggleNode: toggle, boxSpace: false, items: [{ label: 'Delete', danger: true, run: remove }] }));
    }
  }

  $('memory-form').addEventListener('submit', run(async (e) => {
    e.preventDefault();
    await sendJSON('/api/memory', 'POST', { text: $('memory-text').value });
    $('memory-text').value = '';
    await renderMemory();
  }));

  return run(async () => { await renderMemory(); await renderSuggestions(); });
}
