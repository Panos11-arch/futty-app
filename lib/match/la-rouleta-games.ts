// P4b: a La Rouleta's games, table and finals (spec 13 "La Rouleta quick
// tournaments"). Everything comes from the server (la_rouleta_games_view):
// the 8 games with their teams, times, pitches and scores, the table (kept as
// it was when the finals were filled), whether the page waits for scores, and
// the viewer's team. This file only reshapes it and works out, from the
// server's own instants, which round is being played now.
import { supabase } from '@/lib/supabase';

export type RouletaStage = 'group' | 'final' | 'third';

export type RouletaSide = { slot: number; teamId: string; name: string };

/** The confirmed score, or the first one a captain entered (not confirmed yet). */
export type RouletaScore = { a: number; b: number; pensA: number | null; pensB: number | null; confirmed: boolean };

export type RouletaGame = {
  gameNo: number;
  /** 1 to 3: the group; 4: the final and the third-place game. */
  round: number;
  stage: RouletaStage;
  /** 1 or 2: the La Rouleta's first or second pitch. */
  pitch: number;
  kickoffAt: string;
  endsAt: string;
  matchId: string | null;
  matchStatus: string | null;
  /** Null for a final not filled yet. */
  home: RouletaSide | null;
  away: RouletaSide | null;
  score: RouletaScore | null;
};

export type RouletaRow = {
  position: number;
  slot: number;
  teamId: string;
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
};

export type RouletaPitch = { number: number; name: string };

export type LaRouletaGames = {
  bookingId: string;
  status: 'open' | 'confirmed' | 'cancelled';
  kickoffAt: string;
  venueName: string | null;
  pitches: RouletaPitch[];
  finalsFilled: boolean;
  /** Confirmed, and not every group game has a score yet. */
  waitingForScores: boolean;
  myTeamIds: string[];
  games: RouletaGame[];
  table: RouletaRow[];
};

type Raw = Record<string, unknown>;

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

function side(raw: unknown): RouletaSide | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Raw;
  return { slot: Number(r.slot), teamId: String(r.team_id), name: String(r.name ?? '') };
}

function score(raw: unknown): RouletaScore | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Raw;
  return { a: Number(r.a), b: Number(r.b), pensA: num(r.pens_a), pensB: num(r.pens_b), confirmed: r.confirmed === true };
}

/** la_rouleta_games_view's answer, in the app's shape. */
export function mapLaRouletaGames(raw: Raw): LaRouletaGames {
  const games = ((raw.games as Raw[] | null) ?? []).map((g) => ({
    gameNo: Number(g.game_no),
    round: Number(g.round),
    stage: g.stage as RouletaStage,
    pitch: Number(g.pitch),
    kickoffAt: String(g.kickoff_at),
    endsAt: String(g.ends_at),
    matchId: (g.match_id as string | null) ?? null,
    matchStatus: (g.match_status as string | null) ?? null,
    home: side(g.home),
    away: side(g.away),
    score: score(g.score),
  }));
  const table = ((raw.table as Raw[] | null) ?? []).map((r) => ({
    position: Number(r.position),
    slot: Number(r.slot),
    teamId: String(r.team_id),
    name: String(r.name ?? ''),
    played: Number(r.played),
    won: Number(r.won),
    drawn: Number(r.drawn),
    lost: Number(r.lost),
    goalsFor: Number(r.goals_for),
    goalsAgainst: Number(r.goals_against),
    goalDifference: Number(r.goal_difference),
    points: Number(r.points),
  }));
  return {
    bookingId: String(raw.booking_id),
    status: (raw.status as LaRouletaGames['status']) ?? 'open',
    kickoffAt: String(raw.kickoff_at),
    venueName: (raw.venue_name as string | null) ?? null,
    pitches: ((raw.pitches as Raw[] | null) ?? []).map((p) => ({ number: Number(p.number), name: String(p.name ?? '') })),
    finalsFilled: raw.finals_filled === true,
    waitingForScores: raw.waiting_for_scores === true,
    myTeamIds: ((raw.my_team_ids as string[] | null) ?? []).map(String),
    games,
    table,
  };
}

export async function fetchLaRouletaGames(
  bookingId: string,
): Promise<{ games: LaRouletaGames | null; error: string | null }> {
  const { data, error } = await supabase.rpc('la_rouleta_games_view', { p_booking_id: bookingId });
  if (error) return { games: null, error: error.message };
  return { games: data ? mapLaRouletaGames(data as Raw) : null, error: null };
}

/** Whether a booking is a confirmed La Rouleta (its games exist), read through
 *  RLS (whoever can see the booking). False for any other booking. */
export async function fetchBookingLaRouletaConfirmed(bookingId: string): Promise<{ confirmed: boolean; error: string | null }> {
  const { data, error } = await supabase
    .from('la_rouleta_bookings')
    .select('confirmed_at')
    .eq('booking_id', bookingId)
    .maybeSingle();
  if (error) return { confirmed: false, error: error.message };
  return { confirmed: Boolean((data as { confirmed_at: string | null } | null)?.confirmed_at), error: null };
}

export type RouletaRound = { round: number; kickoffAt: string; endsAt: string; games: RouletaGame[] };

/** The games by round (1 to 3, then 4: the finals), each round's games by pitch. */
export function roundsOf(games: RouletaGame[]): RouletaRound[] {
  const byRound = new Map<number, RouletaGame[]>();
  for (const g of games) byRound.set(g.round, [...(byRound.get(g.round) ?? []), g]);
  return [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, list]) => {
      const sorted = [...list].sort((x, y) => x.pitch - y.pitch);
      return { round, kickoffAt: sorted[0].kickoffAt, endsAt: sorted[0].endsAt, games: sorted };
    });
}

export type RoundTiming = 'done' | 'live' | 'next' | 'later';

/** Where a round is now: over, being played, the next one, or later. */
export function roundTiming(rounds: RouletaRound[], round: number, nowMs: number): RoundTiming {
  const r = rounds.find((x) => x.round === round);
  if (!r) return 'later';
  if (nowMs >= Date.parse(r.endsAt)) return 'done';
  if (nowMs >= Date.parse(r.kickoffAt)) return 'live';
  const next = rounds.find((x) => nowMs < Date.parse(x.kickoffAt));
  return next?.round === round ? 'next' : 'later';
}

/** The round being played now and its minute (1 to 30), or null. */
export function liveRound(rounds: RouletaRound[], nowMs: number): { round: number; minute: number } | null {
  const r = rounds.find((x) => nowMs >= Date.parse(x.kickoffAt) && nowMs < Date.parse(x.endsAt));
  if (!r) return null;
  return { round: r.round, minute: Math.floor((nowMs - Date.parse(r.kickoffAt)) / 60000) + 1 };
}

/** The La Rouleta's pitch 1 or 2, by the venue's name for it. */
export function pitchName(pitches: RouletaPitch[], number: number): string | null {
  return pitches.find((p) => p.number === number)?.name ?? null;
}
