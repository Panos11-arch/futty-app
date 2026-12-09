// Reads and writes for the match page (docs/specs/match-record.md section
// 5.3). Everything shown comes from get_match_page; the squad and check-ins
// are read only for the editors and voters, who are always match members
// (RLS can_view_match). Every write goes through A4a's functions with ids
// only: the server decides who may write, which side and whether it's open.
import type { MatchPage, RosterPlayer } from '@/lib/match/page';
import { publicNamesFrom, type PublicProfileRow } from '@/lib/match/profile-api';
import type { Side } from '@/lib/match/types';
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

type ApiError = { message: string };

/** The page, or null for match_not_found (a stranger before confirmation, or no such match). */
export async function getMatchPage(matchId: string): Promise<{ page: MatchPage | null; error: ApiError | null }> {
  const { data, error } = await supabase.rpc('get_match_page', { p_match_id: matchId });
  if (error) {
    if (error.message === 'match_not_found') return { page: null, error: null };
    return { page: null, error };
  }
  return { page: (data as MatchPage | null) ?? null, error: null };
}

type PlayerRow = { id: string; side: Side | null; profile_id: string | null; guest_name: string | null; left_at: string | null };

type RosterAnswer = { players: PlayerRow[]; checkedIn: string[]; profiles: PublicProfileRow[] };

/** The squad with names and who checked in: one get_match_roster call (step A),
 *  which returns what match_players, match_attendance and get_public_profiles
 *  returned when read one after another. */
export async function getMatchRoster(matchId: string): Promise<{ roster: RosterPlayer[]; error: ApiError | null }> {
  const { data, error } = await supabase.rpc('get_match_roster', { p_match_id: matchId });
  if (error) return { roster: [], error };

  const answer = (data as RosterAnswer | null) ?? { players: [], checkedIn: [], profiles: [] };
  const rows = answer.players;
  const checkedIn = new Set(answer.checkedIn);
  const { names, kits } = publicNamesFrom(answer.profiles);

  return {
    roster: rows.map((r) => ({
      id: r.id,
      side: r.side,
      profileId: r.profile_id,
      guestName: r.guest_name,
      name: (r.profile_id ? names[r.profile_id] : r.guest_name) ?? t('match.player'),
      leftAt: r.left_at,
      checkedIn: r.profile_id !== null && checkedIn.has(r.profile_id),
      kit: r.profile_id ? (kits[r.profile_id] ?? null) : null,
    })),
    error: null,
  };
}

/** The formations for this many players a side, in the presets' order. */
export async function getFormationPresets(playersPerSide: number): Promise<{ formations: string[]; error: ApiError | null }> {
  const { data, error } = await supabase
    .from('match_formation_presets')
    .select('formation')
    .eq('players_per_side', playersPerSide)
    .order('sort');
  if (error) return { formations: [], error };
  return { formations: ((data ?? []) as { formation: string }[]).map((f) => f.formation), error: null };
}

/** A game on Home's "Vote for man of the match" (get_my_motm_votes): the
 *  vote is open, the viewer played and hasn't voted, and someone else played. */
export type MotmVoteToCast = {
  matchId: string;
  kickoffAt: string;
  labelA: string;
  labelB: string;
  closesAt: string;
};

export async function getMyMotmVotes(): Promise<{ votes: MotmVoteToCast[]; error: ApiError | null }> {
  const { data, error } = await supabase.rpc('get_my_motm_votes');
  if (error) return { votes: [], error };
  return { votes: (data as MotmVoteToCast[] | null) ?? [], error: null };
}

export function castMotmVote(matchId: string, nomineePlayerId: string) {
  return supabase.rpc('cast_motm_vote', { p_match_id: matchId, p_nominee_player_id: nomineePlayerId });
}

/** positions: every key of the formation, null for an empty one. */
export function setMatchLineup(matchId: string, side: Side, formation: string, positions: Record<string, string | null>) {
  return supabase.rpc('set_match_lineup', {
    p_match_id: matchId,
    p_side: side,
    p_formation: formation,
    p_positions: positions,
  });
}
