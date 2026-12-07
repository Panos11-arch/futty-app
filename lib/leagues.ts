import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { AppRules } from '@/lib/rules';
import { supabase } from '@/lib/supabase';

/**
 * Whether a team can register for a league of this format. 9-a-side and
 * 11-a-side are "coming soon" until a founder opens them in app_rules (Panos,
 * 7 December); the server refuses a closed format too (league_format_closed).
 * Before the rules have loaded they read as closed, never as open.
 */
export function leagueFormatOpen(format: string, rules: AppRules | null): boolean {
  if (format === '9-a-side') return rules?.league_9aside_open === true;
  if (format === '11-a-side') return rules?.league_11aside_open === true;
  return true;
}

/** A player a captain must see before entering: no Premium. */
export type NotPremiumPlayer = { profileId: string; name: string };

/**
 * The team's members without Premium (or, with a tournament, its squad
 * there): competition_squad_not_premium, the captain's read. Leagues and
 * tournaments need every player on Premium (EFEK excepted); the server
 * refuses a squad with anyone else (squad_not_premium) whatever this says.
 */
export async function squadNotPremium(
  teamId: string,
  tournamentId?: string
): Promise<{ players: NotPremiumPlayer[] } | { error: string }> {
  try {
    const { data, error } = await supabase.rpc('competition_squad_not_premium', {
      p_team_id: teamId,
      ...(tournamentId ? { p_tournament_id: tournamentId } : {}),
    });
    if (error) return { error: error.message };
    const rows = (data ?? []) as { profile_id: string; display_name: string | null }[];
    return { players: rows.map((row) => ({ profileId: row.profile_id, name: row.display_name ?? '' })) };
  } catch {
    return { error: 'network' };
  }
}

/**
 * squadNotPremium for a registration in view: checked when it opens (active
 * and a team), again when the app comes back to the foreground, and on
 * recheck() (pull to refresh), so a teammate who has just bought Premium
 * unlocks Register without closing it (Anghelo's call, 7 December). null
 * while loading or when the read failed: the server still refuses.
 */
export function useSquadNotPremium(teamId: string | null, active: boolean) {
  const [players, setPlayers] = useState<NotPremiumPlayer[] | null>(null);
  const [round, setRound] = useState(0);
  const recheck = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    if (!active || !teamId) {
      setPlayers(null);
      return;
    }
    let live = true;
    void squadNotPremium(teamId).then((result) => {
      if (live) setPlayers('players' in result ? result.players : null);
    });
    return () => {
      live = false;
    };
  }, [teamId, active, round]);

  useEffect(() => {
    if (!active) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') recheck();
    });
    return () => subscription.remove();
  }, [active, recheck]);

  return { players, recheck };
}

export type League = {
  id: string;
  name: string;
  format: string;
  scope: string;
  stage: 'signup' | 'season' | 'divisions' | string;
  start_date: string | null;
  season_weeks: number | null;
  /** 0 means uncapped (a standard league) — leagues.capacity is NOT NULL. */
  capacity: number;
  parent_league_id: string | null;
};

export async function registerTeamForLeague(leagueId: string, teamId: string) {
  return supabase.rpc('register_team_for_league', { p_league_id: leagueId, p_team_id: teamId });
}

export async function endSeasonToDivisions(leagueId: string) {
  return supabase.rpc('end_season_to_divisions', { p_league_id: leagueId });
}

export async function formNewDivision(hubLeagueId: string) {
  return supabase.rpc('form_new_division', { p_hub_league_id: hubLeagueId });
}

export async function applyPromotionRelegation(hubLeagueId: string) {
  return supabase.rpc('apply_promotion_relegation', { p_hub_league_id: hubLeagueId });
}
