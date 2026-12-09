// S10A: whether a match is a tournament knockout game, so Log the score asks
// for the penalty shootout when its score is level. Read with the caller's
// own access: a player in the match reads it (matches RLS can_view_match),
// and signed-in players read tournament fixtures. The server decides again
// on every log (shootout_required, shootout_not_allowed).
//
// P4b: a La Rouleta's final and third-place game are knockouts too (a drawn
// one goes to penalties, Panos 8 December). A player in the game reads its
// la_rouleta_games row (RLS: can_view_match), which also gives the match page
// its way to the La Rouleta page.
import { supabase } from '@/lib/supabase';

export type MatchLaRouleta = { bookingId: string; stage: 'group' | 'final' | 'third' };

/** The La Rouleta a match is a game of, or null. */
export async function getMatchLaRouleta(matchId: string): Promise<{ rouleta: MatchLaRouleta | null; error: string | null }> {
  const { data, error } = await supabase
    .from('la_rouleta_games')
    .select('booking_id, stage')
    .eq('match_id', matchId)
    .maybeSingle();
  if (error) return { rouleta: null, error: error.message };
  const row = data as { booking_id: string; stage: MatchLaRouleta['stage'] } | null;
  return { rouleta: row ? { bookingId: row.booking_id, stage: row.stage } : null, error: null };
}

export async function getMatchKnockout(matchId: string): Promise<{ knockout: boolean; error: string | null }> {
  const { data: match, error } = await supabase
    .from('matches')
    .select('tournament_fixture_id')
    .eq('id', matchId)
    .maybeSingle();
  if (error) return { knockout: false, error: error.message };
  const fixtureId = (match as { tournament_fixture_id: string | null } | null)?.tournament_fixture_id ?? null;
  if (!fixtureId) {
    const { rouleta, error: rouletaError } = await getMatchLaRouleta(matchId);
    if (rouletaError) return { knockout: false, error: rouletaError };
    return { knockout: rouleta !== null && rouleta.stage !== 'group', error: null };
  }
  const { data: fixture, error: fixtureError } = await supabase
    .from('tournament_fixtures')
    .select('stage')
    .eq('id', fixtureId)
    .maybeSingle();
  if (fixtureError) return { knockout: false, error: fixtureError.message };
  const stage = (fixture as { stage: string } | null)?.stage ?? null;
  return { knockout: stage !== null && stage !== 'group', error: null };
}
