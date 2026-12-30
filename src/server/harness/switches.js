/**
 * For measuring what a check is worth: BUNNY_CHECKS_OFF=name,name leaves those end checks and plan rules out.
 * Nothing that protects a file, limits a step or asks the person has a name here.
 */
export const CHECKS = [
  'plan-list', // the checklist made from the request, and the steps it adds to the plan
  'first-plan', // the first round asked to start with the plan
  'go-on', // sent on when it asks leave to carry on
  'no-write', // a change was ordered and no file was written
  'run-check', // files changed after the last check
  'paste-data', // the job handed back for pasted data
  'named-files', // a folder or file named in the request is not there
  'page-refs', // a saved page names a file that is not there
  'unread-claim', // "cannot read it" without trying
  'list-check', // items of the checklist not done
  'doc-check', // the end check of a written document
  'unread-files', // files named as not opened yet, still not opened
  'links', // links in the reply that were never opened
  'stale-line', // the closing line about replaced text still in a file
];
const listed = () => String(process.env.BUNNY_CHECKS_OFF ?? '').split(/[,\s]+/).filter(Boolean);
export const isOff = (name) => listed().includes(name);
export const unknownChecks = () => listed().filter((n) => !CHECKS.includes(n));
