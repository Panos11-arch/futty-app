// The pitch line-ups (Team of the Week, Team of the season, dream teams),
// laid out as SofaScore does: the short name under each disc ("P. Alepis"),
// the disc size by players per side, and rows spaced for the format.
import { pitchDisc, space, type PitchPlayers } from '@/constants/futty-theme';
import { surname } from '@/lib/dream-teams';

/** "Panos Alepis" → "P. Alepis"; "Virgil van Dijk" → "V. van Dijk". One name
 *  stays as it is (a footballer known by one name, or a minor's first name). */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0];
  const initial = Array.from(words[0])[0];
  return `${initial}. ${surname(words.join(' '))}`;
}

const SMALLEST = 5 as const;
const LARGEST = 11 as const;

/** Players per side from a format ("7-a-side", or 7). Outside 5 to 11 it
 *  clamps; an unreadable format draws for 11, the smallest discs, so it fits. */
export function pitchPlayers(format: string | number | null | undefined): PitchPlayers {
  const n = typeof format === 'number' ? format : parseInt(String(format ?? ''), 10);
  if (!Number.isFinite(n)) return LARGEST;
  const clamped = Math.min(LARGEST, Math.max(SMALLEST, Math.round(n)));
  return (clamped in pitchDisc.size ? clamped : LARGEST) as PitchPlayers;
}

const ROW_GAP: Record<PitchPlayers, number> = {
  5: space.xxl,
  6: space.xl,
  7: space.xl,
  8: space.lg,
  9: space.lg,
  10: space.md,
  11: space.md,
};

/** The room between rows: more for fewer players, so every format fills the pitch. */
export function pitchRowGap(players: PitchPlayers): number {
  return ROW_GAP[players];
}
