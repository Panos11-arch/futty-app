/**
 * Greek in Inter (decision D, Panos, 7 December). Cairo and Lexend have no
 * Greek letters, so on their own Greek text falls back to the phone's font.
 * Text containing Greek letters uses Inter at the same weight instead; text
 * without them (English, numbers, prices, scores) keeps its font.
 */
import { fontFamilies, type Weight } from '@/constants/futty-theme';

/** Greek and Greek Extended (accented and polytonic letters). */
const GREEK = /[Ͱ-Ͽἀ-῿]/;

export function hasGreek(text: string): boolean {
  return GREEK.test(text);
}

const toInter = new Map<string, string>(
  [fontFamilies.cairo, fontFamilies.lexend].flatMap((set) =>
    (Object.keys(set) as Weight[]).map((w) => [set[w], fontFamilies.inter[w]] as const),
  ),
);

/** The family to draw Greek text in: Inter at the same weight for Cairo and Lexend, otherwise unchanged. */
export function greekFamily(family: string): string {
  return toInter.get(family) ?? family;
}
