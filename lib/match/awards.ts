// Tournament awards (Panos, 11 December; match-record.md 1n item 5 and 1o
// item 10): the Golden Boot and the Star of the tournament go to Premium
// members only. These helpers only read what get_competition_awards sends:
// who won, who was skipped for Premium, and whether the signed-in player is
// one of the skipped. No number is worked out here.
import type { CompetitionAwards, GoldenBoot } from '@/lib/match/competition-api';

/** An award the signed-in player would have won with Premium, with their number. */
export type WouldHaveWon = { award: 'goldenBoot'; goals: number } | { award: 'player'; rating: number };

/** The awards `me` lost only for Premium: the Golden Boot first, then the Star. */
export function myWouldHaveWon(awards: CompetitionAwards | null, me: string | null): WouldHaveWon[] {
  if (!awards || !me || !awards.finished) return [];
  const out: WouldHaveWon[] = [];
  const boot = awards.goldenBoot ?? null;
  if (boot?.wouldHaveWon.includes(me)) {
    const row = boot.list.find((r) => r.profileId === me);
    if (row) out.push({ award: 'goldenBoot', goals: row.goals });
  }
  if (awards.playerWouldHaveWon?.includes(me)) {
    const row = awards.playerList?.find((r) => r.profileId === me);
    if (row) out.push({ award: 'player', rating: row.rating });
  }
  return out;
}

/** The top scorers skipped for Premium, for the note under the scorers list. */
export function skippedTopScorers(boot: GoldenBoot | null | undefined): GoldenBoot['list'] {
  if (!boot) return [];
  return boot.list.filter((r) => boot.wouldHaveWon.includes(r.profileId));
}

/** Whether a scorers row is one of the Golden Boot's winners (a shared Boot has several). */
export function isBootWinner(boot: GoldenBoot, profileId: string): boolean {
  return boot.winners.some((w) => w.profileId === profileId);
}
