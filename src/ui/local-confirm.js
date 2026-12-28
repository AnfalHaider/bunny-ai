// LOCAL-MODELS: the person's yes to a warning counts for ONE download. It is kept only between pressing Download on the warning and the start of that download
// (the folder question may come in between), and is forgotten on Not now, on closing the card, and when the start does not go through.
export function createConfirmations() {
  const ids = new Set();
  return {
    give: (id) => { ids.add(id); },
    has: (id) => ids.has(id),
    forget: (id) => { ids.delete(id); },
    clear: () => { ids.clear(); },
    get size() { return ids.size; },
  };
}
