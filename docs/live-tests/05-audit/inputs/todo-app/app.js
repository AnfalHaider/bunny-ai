const list = document.getElementById('list');
const tasks = [];
function render() {
  list.innerHTML = '';
  tasks.forEach((t, i) => {
    const li = document.createElement('li');
    li.innerHTML = t.text;
    li.onclick = () => { t.done = !t.done; render(); };
    if (t.done) li.style.textDecoration = 'line-through';
    list.appendChild(li);
  });
}
document.getElementById('add').onclick = () => {
  const text = document.getElementById('task').value;
  tasks.push({ text, done: false });
  render();
};
document.getElementById('clear').onclick = () => {
  for (let i = 0; i < tasks.length; i++) { if (tasks[i].done) tasks.splice(i, 1); }
  render();
};
