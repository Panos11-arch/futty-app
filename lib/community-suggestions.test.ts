import { fitSuggestions, suggestionRows } from '@/lib/community-suggestions';

const list = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe('suggestionRows: how many rows the space above the keyboard holds', () => {
  it('no limit where the whole list fits, or before the screen is measured', () => {
    expect(suggestionRows(400)).toBe(Infinity);
    expect(suggestionRows(0)).toBe(Infinity);
  });
  it('a small phone: the rows that fit, at least one', () => {
    expect(suggestionRows(255)).toBe(3);
    expect(suggestionRows(40)).toBe(1);
  });
});

describe('fitSuggestions', () => {
  it('everything that fits is shown', () => {
    expect(fitSuggestions(list('p', 2), list('t', 2), 4)).toEqual([list('p', 2), list('t', 2)]);
    expect(fitSuggestions(list('p', 9), list('t', 9), Infinity)).toEqual([list('p', 9), list('t', 9)]);
  });
  it('players and teams share the rows', () => {
    expect(fitSuggestions(list('p', 9), list('t', 9), 3)).toEqual([['p0', 'p1'], ['t0']]);
  });
  it('one kind short: the other takes its rows', () => {
    expect(fitSuggestions(list('p', 9), [], 3)).toEqual([list('p', 3), []]);
    expect(fitSuggestions(list('p', 1), list('t', 9), 3)).toEqual([['p0'], ['t0', 't1']]);
    expect(fitSuggestions([], list('t', 9), 1)).toEqual([[], ['t0']]);
  });
  it('one row: a player first', () => {
    expect(fitSuggestions(list('p', 2), list('t', 2), 1)).toEqual([['p0'], []]);
  });
});
