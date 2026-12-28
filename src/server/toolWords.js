/**
 * The instructions follow the tools: when a rule denies a tool, Bunny's own words stop naming it. With nothing denied, every text is returned as it came.
 * Only for text Bunny wrote; never for the person's words or a file's.
 */
export const NAMED_TOOLS = ['run_command', 'start_process', 'check_environment', 'ask_user', 'update_tasks', 'request_capability'];
export const CANNOT_RUN = 'You cannot run commands in this chat. Check by reading the files, or by looking if you have a browser tool. Never ask the person to run a command.';

// sentences that say something still true without the tool they name: that part stays
const SHORTER = [
  ['start_process', ' (or start_process for anything that keeps running)', ''],
  ['request_capability', ': if that is needed, call request_capability with code_mode straight away. Do not ask in words first: the card is the question, and the person answers it with one click.', '.'],
];

/** @param {string} text @param {Set<string>} denied the names of NAMED_TOOLS a rule denies */
export function fitToTools(text, denied) {
  if (!denied?.size || !text) return text;
  let out = String(text);
  for (const [tool, from, to] of SHORTER) if (denied.has(tool)) out = out.replace(from, to);
  const named = new RegExp(`\\b(?:${[...denied].join('|')})\\b`);
  if (!named.test(out)) return out;
  // whole sentences go; the line breaks between the others stay
  return out.split('\n').map((line) => line.split(/(?<=[.!?]["')]?) +/).filter((s) => !named.test(s)).join(' ')).join('\n');
}
