// Phone test, 11 December: every flag in Futty Games is the one round Flag
// (components/ui/flag), as in the guess search list. Wrong-guess chips,
// Yesterday's answers, the Grid, the dream team's search list, footballer
// sheet and pitch: each draws Flag (directly, through FootballerFlag or
// PlayerDisc), never a rectangle, an emoji or the old shirt.
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');

const FLAG_PLACES: [string, RegExp][] = [
  ['components/games/wrong-guesses.tsx', /<FootballerFlag\b/],
  ['app/games/index.tsx', /<FootballerFlag\b/],
  ['components/games/grid-board.tsx', /<FootballerFlag\b/],
  ['components/games/category-circle.tsx', /<Flag\b/],
  ['components/games/game-screen.tsx', /<FootballerFlag\b/],
  ['components/games/clue-list.tsx', /<Flag\b/],
  ['components/dream-team/footballer-search-sheet.tsx', /<FootballerFlag\b/],
  ['components/dream-team/footballer-sheet.tsx', /<FootballerFlag\b/],
  ['components/dream-team/dream-slot.tsx', /<PlayerDisc\b[^>]*\bflag=/],
];

describe('one round flag in Futty Games', () => {
  it.each(FLAG_PLACES)('%s draws the round Flag', (file, uses) => {
    const source = read(file);
    expect(source).toMatch(uses);
    expect(source).not.toMatch(/shape=["{']+rect/);
    expect(source).not.toMatch(/<Shirt\b/);
  });

  it('FootballerFlag is Flag in its default round shape', () => {
    const source = read('components/games/footballer-flag.tsx');
    expect(source).toMatch(/<Flag code=\{code\} size=\{size\}/);
    expect(source).not.toMatch(/shape=/);
  });
});
