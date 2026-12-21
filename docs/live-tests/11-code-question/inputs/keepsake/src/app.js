import { validate } from './license/validate.js';
export function start(rawKey) {
  const v = validate(rawKey);
  if (!v.ok) throw new Error('licence ' + v.reason);
  return v.plan;
}
