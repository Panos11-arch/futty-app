// Joining a public La Rouleta (moved from Dimitris to Anghelo, 10 December;
// spec 13 "La Rouleta quick tournaments"). The join page reads
// la_rouleta_detail (the facts and the teams already in) and, for the
// per-player amount, the existing la_rouleta_quote for the same venue, day,
// start and format, as P4a's screen does (Anghelo's decision: no migration).
// Which button shows comes from the caller's own teams (useMyTeams) and the
// team ids in the detail; that is display only: join_la_rouleta_team and
// join_la_rouleta_player check everything, and every refusal is shown with
// laRouletaErrorLine. This file never adds, divides or works out an amount.
import { fetchLaRouletaQuote, laRouletaErrorLine, PREMIUM_REQUIRED, type LaRouletaQuote, type LaRouletaTeam } from '@/lib/la-rouleta';
import { supabase } from '@/lib/supabase';
import type { MyTeam } from '@/lib/use-my-teams';

/** la_rouleta_detail, the keys the join page shows. */
export type JoinDetail = {
  booking_id: string;
  venue_id: string;
  venue_name: string;
  /** Cyprus day, YYYY-MM-DD. */
  day: string;
  start_time: string;
  end_time: string;
  format: string;
  signups_close_at: string;
  status: 'open' | 'confirmed' | 'cancelled';
  confirmed: boolean;
  is_public: boolean;
  /** What each team pays (stored when it was booked). */
  team_cents: number;
  format_players: number;
  teams: LaRouletaTeam[];
};

export type JoinPage = { detail: JoinDetail; quote: LaRouletaQuote | null };

/** The detail, then the quote for its slot. A quote that fails leaves the
 *  per-player line out; it never stops the page. */
export async function fetchJoinPage(bookingId: string): Promise<JoinPage> {
  const { data, error } = await supabase.rpc('la_rouleta_detail', { p_booking_id: bookingId });
  if (error) throw new Error(laRouletaErrorLine(error.message));
  const detail = data as JoinDetail;
  const quote = await fetchLaRouletaQuote(detail.venue_id, detail.day, detail.start_time, detail.format).catch(() => null);
  return { detail, quote };
}

/** The quote's amount for each player, or null when the quote gave none or
 *  its team amount isn't the one this La Rouleta was booked at (my call:
 *  never two amounts that disagree). */
export function perPlayerCents(page: JoinPage): number | null {
  const { quote, detail } = page;
  if (!quote || typeof quote.player_cents !== 'number' || quote.team_cents !== detail.team_cents) return null;
  return quote.player_cents;
}

/** The server said the caller needs Premium (the quote's own check). */
export function quoteNeedsPremium(page: JoinPage): boolean {
  return page.quote?.error === PREMIUM_REQUIRED;
}

/** Teams holding a place now. */
export function teamsIn(detail: JoinDetail): number {
  return detail.teams.length;
}

/** What the caller can do here, from his own teams (display only). */
export type JoinRole =
  | { kind: 'in' }
  | { kind: 'member'; teamId: string; teamName: string }
  | { kind: 'captain'; teams: { id: string; name: string }[] }
  | { kind: 'none' };

export function joinRole(detail: JoinDetail, userId: string | null, myTeams: MyTeam[]): JoinRole {
  if (userId && detail.teams.some((team) => team.captain_id === userId || team.players.some((p) => p.profile_id === userId))) {
    return { kind: 'in' };
  }
  const live = myTeams.filter((m) => !m.team.deleted_at);
  const inIds = new Set(detail.teams.map((team) => team.team_id));
  const member = live.find((m) => inIds.has(m.team.id));
  if (member) return { kind: 'member', teamId: member.team.id, teamName: member.team.name };
  const captained = live
    .filter((m) => m.role === 'captain' && !inIds.has(m.team.id))
    .map((m) => ({ id: m.team.id, name: m.team.name }));
  return captained.length > 0 ? { kind: 'captain', teams: captained } : { kind: 'none' };
}

/** What a join returns: the share whose card is then saved. */
export type Joined = { booking_id: string; share_id: string; slot: number };

export type JoinResult = { joined: Joined } | { error: string; code: string };

/** A captain joins with his team (a free slot of the 4). */
export async function joinLaRouletaTeam(bookingId: string, teamId: string): Promise<JoinResult> {
  const { data, error } = await supabase.rpc('join_la_rouleta_team', { p_booking_id: bookingId, p_team_id: teamId });
  if (error) return { error: laRouletaErrorLine(error.message), code: error.message };
  return { joined: data as Joined };
}

/** A member takes a spot in his team, which is already in. */
export async function joinLaRouletaPlayer(bookingId: string, teamId: string): Promise<JoinResult> {
  const { data, error } = await supabase.rpc('join_la_rouleta_player', { p_booking_id: bookingId, p_team_id: teamId });
  if (error) return { error: laRouletaErrorLine(error.message), code: error.message };
  return { joined: data as Joined };
}
