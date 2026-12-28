/**
 * The instructions follow the tools: when a rule denies a tool, Bunny's own words stop naming it. With nothing denied, every text is returned as it came.
 * Only for text Bunny wrote; never for the person's words or a file's.
 */
export const NAMED_TOOLS = ['run_command', 'start_process', 'check_environment', 'ask_user', 'update_tasks', 'request_capability'];
export const CANNOT_RUN = 'You cannot run commands in this chat. Check by reading the files, or by looking if you have a browser tool. Never ask the person to run a command.';

// sentences that say something still true without the tool they name: that part stays
const SHORTER = [
  ['start_process', ' (or start_process for anything that keeps running)', ''],
  ['request_capability', 'do not work around it: call request_capability so the person can give it to you (code_mode for files, commands and programs; computer_use to control this computer; new_tool for anything else) straight away, without asking in words first.', 'do not work around it.'],
  ['request_capability', ': if that is needed, call request_capability with code_mode straight away. Do not ask in words first: the card is the question, and the person answers it with one click.', '.'],
];

/** What the model is told about running commands: the usual words, naming only what is left, or that it cannot when both ways are denied. */
export function runWords(usual, denied) {
  if (!denied.has('run_command')) return usual;
  if (denied.has('start_process')) return CANNOT_RUN;
  return usual.replace('run_command (or start_process for anything that keeps running)', 'start_process');
}

/** The answer to a question that only asks the person to run commands: written for each case, never filtered, so never empty. */
export function dontAskToRun({ folder, plan }, denied) {
  const no = 'Do not ask the person to run commands.';
  const ask = (how) => (denied.has('request_capability') ? '' : how);
  if (!folder) return `${no} You have no folder to run them in yet${ask(': call request_capability with code_mode') }.`;
  if (plan) return `${no} This chat is in Plan mode: write the commands as part of your plan${ask(', and if they should be run now, call request_capability with leave_plan_mode')}.`;
  const left = ['run_command', 'start_process'].filter((n) => !denied.has(n));
  if (!left.length) return CANNOT_RUN;
  return `${no.slice(0, -1)}: you have ${left.join(' and ')}, so run ${left.length > 1 ? 'them' : 'it'} yourself.`;
}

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
