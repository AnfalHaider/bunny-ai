// The mark beside a connected provider whose key is not proven, or null. keyCheckable comes from the server: the provider refuses a chat without a valid key.
export function keyMarkOf(p) {
  if (p.status !== 'connected' || p.kind !== 'apiKey') return null;
  if (p.keyRefused) return { text: 'key refused', warn: true, title: 'The provider refused this key on the last reply. Use Change key.' };
  if (p.keyVerified !== false) return null;
  return p.keyCheckable
    ? { text: 'not used yet', title: 'This provider’s model list answers anyone, so the key is checked by the first reply that uses it.' }
    : { text: 'can’t be checked', title: 'Bunny can’t tell whether this provider needs a key, so a reply proves nothing. If your chats work, you needn’t do anything.' };
}
