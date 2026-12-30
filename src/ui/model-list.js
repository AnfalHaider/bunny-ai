// The model list in the chat: the words of a row and the order of the list's parts (design: review-model-list-1230). No page access, so it is tested directly.

const QUANT = /[-_. ](?:i?q\d+(?:[-_](?:k|[0-9sml]))*(?:[-_][sml])?|[bf](?:16|32))$/i;

const CAPITALS = new Set(['gpt', 'oss', 'glm', 'vl', 'ai', 'it']);
const word = (w) => (CAPITALS.has(w.toLowerCase()) || /^[ae]?\d+(?:\.\d+)?[bkm]$/i.test(w) ? w.toUpperCase() : /^o\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1));

/** A model file's name, or a name that is only the model's id, as words (maker and ":free" left out); a provider's own name is returned as it is. */
export function readableName(name, id) {
  const text = String(name ?? '');
  const file = /\.gguf$/i.test(text) || QUANT.test(text);
  const onlyId = !/\s/.test(text) && (text === id || /^[^/]+\/[^/]/.test(text));
  if (!file && !onlyId) return text;
  let plain = text;
  if (onlyId) plain = plain.slice(plain.lastIndexOf('/') + 1).replace(/:free$/i, '').replace(/:/g, ' ');
  if (/\.gguf$/i.test(text) || QUANT.test(plain)) plain = plain.replace(/\.gguf$/i, '').replace(QUANT, '').replace(/[-_ ]v\d+(?:\.\d+)*(?=$|[-_ ])/i, '').replace(/[-_ ]instruct(?=$|[-_ ])/i, '');
  return plain.split(/[-_ ]+/).filter(Boolean).map(word).join(' ') || text;
}

/** id → the words for it. Two different models never get the same words: then the part of the id that tells them apart follows. */
export function uniqueNames(models) {
  const names = new Map(models.map((m) => [m.id, readableName(m.displayName ?? m.id, m.id)]));
  const same = new Map();
  for (const [id, name] of names) same.set(name, [...(same.get(name) ?? []), id]);
  for (const [name, ids] of same) {
    if (ids.length < 2) continue;
    const maker = (id) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '');
    const tag = (id) => /:([^:/]+)$/.exec(id)?.[1] ?? '';
    const part = [maker, tag].find((f) => new Set(ids.map(f)).size === ids.length);
    for (const id of ids) { const more = part ? part(id) : id; if (more) names.set(id, `${name} (${more})`); }
  }
  return names;
}

const SPEED = { fits: 'Fast', 'fits-gpu': 'Fast', tight: 'Uses most of your memory', slow: 'Slower on this PC', 'too-big': 'Too big for this PC' };

export const localFacts = (m) => [SPEED[m.fit], m.toolsOk ? 'Can use tools' : 'Chat only'].filter(Boolean).join(' · ');

/** For an online model, what follows the Free word. Only what is known is said. */
export const onlineFacts = (m, abilities) => [m.toolsOk === true ? 'Can use tools' : '', abilities.includes('see') ? 'Sees images' : '', abilities.includes('code') ? 'Good at code' : ''].filter(Boolean).join(' · ');

export function pagesLine(tokens) {
  const n = Number(tokens) || 0;
  return n ? `Reads about ${Math.max(1, Math.floor(n / 1300)).toLocaleString('en-US')} pages at once (${n.toLocaleString('en-US')} tokens)` : '';
}

/**
 * The parts of the list, in order. `groups` holds one array per model (its rows, one per provider, the first one tried first), already filtered and sorted.
 * @returns {{ kind: string, heading?: string, state?: string, bad?: string, groups: object[][] }[]}
 */
export function pickerSections({ groups, current, favourites, recent, suggested, job, filtering, problems, sorted = false }) {
  const isCurrent = (g) => Boolean(current) && g.some((r) => r.id === current.id && r.providerId === current.providerId);
  const usable = groups.filter((g) => g[0].fit !== 'too-big' || isCurrent(g)); // a model this PC cannot run is not offered
  const byId = new Map(usable.map((g) => [g[0].id, g]));
  const local = (g) => g[0].providerId === 'bunny-local';
  const out = [];
  const pinned = filtering ? undefined : usable.find(isCurrent);
  if (pinned) out.push({ kind: 'current', heading: 'This chat', groups: [pinned] });
  if (!filtering) {
    out.push({ kind: 'auto', groups: [] });
    const ids = [...new Set([...favourites, ...recent])].filter((id) => byId.has(id) && byId.get(id) !== pinned);
    if (ids.length) out.push({ kind: 'picks', heading: 'Your picks', state: 'favourites and recent', groups: ids.slice(0, 4).map((id) => byId.get(id)) });
  }
  const mine = usable.filter((g) => local(g) && g !== pinned);
  const onThisPc = Boolean(pinned) && local(pinned);
  if (mine.length || !filtering) out.push({ kind: 'local', heading: 'On this PC', state: onThisPc && mine.length ? `${mine.length} more` : '', groups: mine });
  if (!filtering && !(current && current.providerId === 'bunny-local')) {
    const three = suggested.map((id) => byId.get(id)).filter((g) => g && !local(g)).slice(0, 3);
    if (three.length) out.push({ kind: 'suggested', heading: `Suggested for ${job}`, groups: three });
  }
  const online = usable.filter((g) => !local(g));
  if (sorted && online.length) { // a chosen sort runs across providers, so the online models stay one list
    out.push({ kind: 'all', heading: 'All models', groups: online });
  }
  const providers = new Map();
  for (const g of sorted ? [] : online) {
    const { providerName } = g[0];
    if (!providers.has(providerName)) providers.set(providerName, []);
    providers.get(providerName).push(g);
  }
  const failed = new Map((problems ?? []).map((p) => [p.providerName, p.message || 'no answer']));
  if (sorted) for (const [name, message] of failed) out.push({ kind: 'provider', heading: name, state: '', bad: message, groups: [] });
  for (const name of new Set([...providers.keys(), ...(filtering || sorted ? [] : failed.keys())])) {
    const list = providers.get(name) ?? [];
    const free = list.filter((g) => g[0].freeKind).length;
    out.push({ kind: 'provider', heading: name, state: !free ? '' : free === list.length ? 'Free models' : 'Free and paid', bad: failed.get(name), groups: list });
  }
  return out;
}
