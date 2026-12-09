// N4b-5c: what a Greek phone shows and reads on the teams, opponents, levels,
// rankings and stats screens, for the tests in this folder. Each test file
// passes the English words its own screen moved; expectGreek checks the Greek
// words are there, something is Greek, and none of that English is left.
// Team, player and venue names are sample data and stay as they are.
import { words } from '../n4b5a/words';

export { words };

export const GREEK = /[Ͱ-Ͽ]/;

/** Each of `present` is on screen or read, something is Greek, and no `english` word is left. */
export function expectGreek(english: RegExp, present: string[], allowed: (string | RegExp)[] = []) {
  const all = words();
  for (const word of present) expect({ word, found: all.some((w) => w.includes(word)) }).toEqual({ word, found: true });
  expect(all.some((w) => GREEK.test(w))).toBe(true);
  const ok = (w: string) => allowed.some((a) => (typeof a === 'string' ? a === w : a.test(w)));
  expect(all.filter((w) => !ok(w) && english.test(w))).toEqual([]);
}
