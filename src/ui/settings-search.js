// R7: search Settings down to one setting. Used when the page shows every section (settings.html?embed=1&q=...).

/** Every word of the query is somewhere in the text. */
export function matches(text, query) {
  const hay = String(text).toLowerCase();
  return String(query).toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}

/**
 * Show only the rows that match; an empty query shows everything again.
 * A class hides them, so the `hidden` state the page's own scripts set is left alone.
 * @returns {number} how many rows are showing
 */
export function filterSettings(root, query) {
  const q = String(query ?? '').trim();
  let shown = 0;
  for (const section of root.querySelectorAll('section[data-section]')) {
    let inSection = 0;
    for (const group of section.querySelectorAll('.group')) {
      let heading = group.previousElementSibling;
      while (heading && !/^H[23]$/.test(heading.tagName)) heading = heading.previousElementSibling;
      const words = `${section.querySelector('h2')?.textContent ?? ''} ${heading?.textContent ?? ''}`;
      let inGroup = 0;
      for (const row of group.children) {
        const hit = !q || (!row.closest('[hidden]') && matches(`${words} ${row.textContent}`, q));
        row.classList.toggle('q-miss', !hit);
        if (hit) inGroup += 1;
      }
      group.classList.toggle('q-miss', Boolean(q) && !inGroup);
      inSection += inGroup;
    }
    // a heading stays only when the group under it has something to show
    for (const heading of section.querySelectorAll('h3')) {
      let group = heading.nextElementSibling;
      while (group && !group.classList.contains('group')) group = group.nextElementSibling;
      heading.classList.toggle('q-miss', Boolean(q) && (!group || group.classList.contains('q-miss')));
    }
    section.classList.toggle('q-miss', Boolean(q) && !inSection);
    shown += inSection;
  }
  return shown;
}
