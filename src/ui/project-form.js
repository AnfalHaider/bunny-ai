// The project's edit form (name, instructions, folder, memory switches, delete), shared by the sidebar and the Projects page.
// Everything it needs from the page comes in `deps`; what happens after a save, a delete or a cancel is the caller's (onSaved, onDeleted, onClose).

export function projectEditForm(current, deps) {
  const { element, button, say, sendJSON, askForPath, askConfirm, memoryPanel, providerSentence, chatCount = 0, onClose, onSaved, onDeleted } = deps;
  const form = element('form', { className: 'project-form', 'aria-label': `Edit project ${current.name}` });
  const name = element('input', { value: current.name, placeholder: 'Project name', 'aria-label': 'Project name' });
  const instructions = element('textarea', {
    rows: 3, placeholder: 'Standing instructions (optional)', 'aria-label': 'Project instructions',
  });
  instructions.value = current.instructions ?? '';
  const err = element('div', { className: 'err', role: 'alert' });
  const close = () => onClose();
  // PROJECT-CONTEXT: the project's folder, the two switches, its memory, and where its text goes
  let folderValue = current.folder ?? '';
  const folderText = element('span', { className: 'pm-folder', textContent: folderValue || 'No folder: new chats here start with no folder' });
  const pick = button('Change', { className: 'ghost small', onclick: async () => {
    let picked = null;
    if (window.bunnyDesktop?.pickFolder) picked = await window.bunnyDesktop.pickFolder();
    else picked = await askForPath(folderValue);
    if (!picked) return;
    try { const r = await sendJSON('/api/folder/check', 'POST', { folder: picked }); folderValue = r.folder; folderText.textContent = folderValue; } catch (ex) { err.textContent = ex.message; }
  } });
  const noFolder = button('Remove', { className: 'ghost small', onclick: () => { folderValue = ''; folderText.textContent = 'No folder: new chats here start with no folder'; } });
  const useMem = element('input', { type: 'checkbox', id: 'project-use-memory' });
  useMem.checked = current.useMemory !== false;
  const shareRecent = element('input', { type: 'checkbox', id: 'project-share-recent' });
  shareRecent.checked = current.shareRecent !== false;
  form.append(name, element('div', { className: 'pm-folder-row' }, element('b', { textContent: 'Folder (optional)' }), folderText, pick, noFolder),
    element('p', { className: 'modal-sub', textContent: 'New chats here use this folder.' }));
  form.append(instructions, element('label', { className: 'pm-tick' }, useMem, ' Use project memory'), element('label', { className: 'pm-tick' }, shareRecent, ' Share recent work between chats'),
    memoryPanel(current, { onChange: () => {} }),
    element('p', { className: 'modal-sub', textContent: providerSentence }));
  form.append(element('div', { className: 'actions' },
    button('Save', { type: 'submit', className: 'primary' }),
    button('Cancel', { className: 'ghost', onclick: close }),
    button('Delete project', {
      className: 'ghost danger-text',
      onclick: async () => {
        const count = chatCount;
        if (!(await askConfirm({ title: say('confirm.deleteProject.title', { name: current.name }), lines: [say(count === 1 ? 'confirm.deleteProject.one' : 'confirm.deleteProject.many', { n: count })], action: say('confirm.deleteProject.go') })).ok) return;
        try {
          await sendJSON(`/api/projects/${current.id}`, 'DELETE');
          await onDeleted();
        } catch (ex) { err.textContent = ex.message; }
      },
    })), err);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!name.value.trim()) { name.focus(); return; }
    try {
      await sendJSON(`/api/projects/${current.id}`, 'PATCH', { name: name.value, instructions: instructions.value, folder: folderValue, useMemory: useMem.checked, shareRecent: shareRecent.checked });
      await onSaved();
    } catch (ex) { err.textContent = ex.message; }
  });
  return { form, focus: () => { name.focus(); name.select(); } };
}
