// Guess the player's clue 4, "Flag colours", in words (phone test, 11
// December; the list decided by Anghelo the same day). The server keeps the
// flag's colours as #RRGGBB (Wikidata P465, up to three, in Wikidata's
// order). Each one is named from a fixed list: the hexes the import gives
// today by name, any other by the nearest reference colour. Never the
// country: the clue must not give away clue 5 (Nationality).
import { t } from '@/lib/i18n';

export type ColourName = 'white' | 'black' | 'darkBlue' | 'red' | 'maroon' | 'orange' | 'yellow' | 'green' | 'lightBlue' | 'blue';

/** The hexes the import gives today (every one in the e2e seed). */
const EXACT: Record<string, ColourName> = {
  '#FFFFFF': 'white',
  '#000000': 'black',
  '#FF0000': 'red',
  '#E34234': 'red',
  '#DC143C': 'red',
  '#0000FF': 'blue',
  '#0047AB': 'blue',
  '#77B5FE': 'lightBlue',
  '#00FF00': 'green',
  '#FFFF00': 'yellow',
  // Gold reads as yellow, so a player never sees two names for one colour.
  '#FFD700': 'yellow',
};

/** Any other hex takes the nearest of these; a tie goes to the earlier one. */
const REFERENCE: readonly (readonly [string, ColourName])[] = [
  ['#FFFFFF', 'white'],
  ['#000000', 'black'],
  ['#002366', 'darkBlue'],
  ['#FF0000', 'red'],
  ['#800020', 'maroon'],
  ['#FF8000', 'orange'],
  ['#FFFF00', 'yellow'],
  ['#00A000', 'green'],
  ['#77B5FE', 'lightBlue'],
  ['#0000FF', 'blue'],
];

const HEX = /^#[0-9A-F]{6}$/;

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** A flag colour's name key, or null for something that isn't #RRGGBB. */
export function colourName(hex: string): ColourName | null {
  const upper = hex.trim().toUpperCase();
  if (!HEX.test(upper)) return null;
  const exact = EXACT[upper];
  if (exact) return exact;
  const [r, g, b] = rgb(upper);
  let best: { name: ColourName; d: number } | null = null;
  for (const [ref, name] of REFERENCE) {
    const [rr, rg, rb] = rgb(ref);
    const d = (r - rr) ** 2 + (g - rg) ** 2 + (b - rb) ** 2;
    if (!best || d < best.d) best = { name, d };
  }
  return best!.name;
}

/** The names in stored order, each once ("light blue, white and yellow"). */
export function colourNamesText(hexes: readonly string[]): string {
  const names = [...new Set(hexes.map(colourName).filter((n): n is ColourName => n !== null))]
    .slice(0, 3)
    .map((n) => t(`games.clues.colours.${n}`));
  if (names.length === 0) return '';
  if (names.length === 1) return t('games.clues.colourList.one', { a: names[0] });
  if (names.length === 2) return t('games.clues.colourList.two', { a: names[0], b: names[1] });
  return t('games.clues.colourList.three', { a: names[0], b: names[1], c: names[2] });
}
