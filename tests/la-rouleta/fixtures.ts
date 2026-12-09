// P4b: a La Rouleta's games as the app holds them (lib/match/la-rouleta-games),
// for the page's tests. Kickoff Saturday 12 December 18:00 Cyprus time.
import type { LaRouletaGames, RouletaGame, RouletaRow, RouletaSide } from '@/lib/match/la-rouleta-games';

export const KICKOFF = Date.parse('2026-12-12T16:00:00Z');
export const at = (mins: number) => new Date(KICKOFF + mins * 60000).toISOString();

export const NAMES = ['Lions', 'Comets', 'Falcons', 'Sharks'] as const;
export const side = (slot: number): RouletaSide => ({ slot, teamId: `team-${slot}`, name: NAMES[slot - 1] });

export function game(gameNo: number, round: number, pitch: number, home: number | null, away: number | null, extra: Partial<RouletaGame> = {}): RouletaGame {
  return {
    gameNo,
    round,
    stage: round < 4 ? 'group' : gameNo === 7 ? 'final' : 'third',
    pitch,
    kickoffAt: at(30 * (round - 1)),
    endsAt: at(30 * round),
    matchId: home ? `match-${gameNo}` : null,
    matchStatus: home ? 'scheduled' : null,
    home: home ? side(home) : null,
    away: away ? side(away) : null,
    score: null,
    ...extra,
  };
}

export const row = (position: number, slot: number, points: number, gd: number): RouletaRow => ({
  position,
  slot,
  teamId: `team-${slot}`,
  name: NAMES[slot - 1],
  played: 1,
  won: points === 3 ? 1 : 0,
  drawn: points === 1 ? 1 : 0,
  lost: points === 0 ? 1 : 0,
  goalsFor: 2,
  goalsAgainst: 2 - gd,
  goalDifference: gd,
  points,
});

/** Round 1 played (2:1 confirmed, 0:0 entered by one captain), the rest to come. */
export function waiting(): LaRouletaGames {
  return {
    bookingId: 'b-rl',
    status: 'confirmed',
    kickoffAt: at(0),
    venueName: 'Test Park',
    pitches: [
      { number: 1, name: 'North' },
      { number: 2, name: 'South' },
    ],
    finalsFilled: false,
    waitingForScores: true,
    myTeamIds: ['team-1'],
    games: [
      game(1, 1, 1, 1, 4, { score: { a: 2, b: 1, pensA: null, pensB: null, confirmed: true }, matchStatus: 'confirmed' }),
      game(2, 1, 2, 2, 3, { score: { a: 0, b: 0, pensA: null, pensB: null, confirmed: false } }),
      game(3, 2, 1, 1, 2),
      game(4, 2, 2, 4, 3),
      game(5, 3, 1, 1, 3),
      game(6, 3, 2, 4, 2),
      game(7, 4, 1, null, null),
      game(8, 4, 2, null, null),
    ],
    table: [row(1, 1, 3, 1), row(2, 2, 1, 0), row(3, 3, 1, 0), row(4, 4, 0, -1)],
  };
}

/** Every group game in, the finals filled and played: the final went to penalties. */
export function filled(): LaRouletaGames {
  const w = waiting();
  return {
    ...w,
    finalsFilled: true,
    waitingForScores: false,
    games: [
      ...w.games.slice(0, 6),
      game(7, 4, 1, 1, 2, { score: { a: 1, b: 1, pensA: 3, pensB: 2, confirmed: true }, matchStatus: 'confirmed' }),
      game(8, 4, 2, 3, 4),
    ],
  };
}
