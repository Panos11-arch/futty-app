// The source of Home's Featured event (S3, S10B): the tournaments
// (list_tournaments, S10A, with each one's sign-up status from the server)
// and the leagues table. lib/featured-event.ts picks one. A failing tournament
// read never breaks Home: a failed list falls back to the leagues as if there
// were no tournaments.
import { cyprusDateKey } from '@/lib/days';
import { type FeaturedEvent, getFeaturedEvent } from '@/lib/featured-event';
import type { TournamentHeader } from '@/lib/match/tournament-api';
import { useTournaments } from '@/lib/match/use-tournament';
import { useLeagues } from '@/lib/use-leagues';
import { useRules } from '@/lib/use-rules';

export type FeaturedEventState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; event: FeaturedEvent | null };

export function useFeaturedEvent(now: () => Date = () => new Date()): FeaturedEventState & { reload: () => void } {
  const leagues = useLeagues();
  const tournaments = useTournaments();
  // Which league formats are open is a rule (app_rules; Panos, 7 December).
  const rulesState = useRules().state;

  const reload = () => {
    void leagues.reload();
    tournaments.reload();
  };

  if (leagues.status === 'loading' || tournaments.status === 'loading') return { status: 'loading', reload };

  const list: TournamentHeader[] = tournaments.status === 'ready' ? tournaments.tournaments : [];
  const event = getFeaturedEvent(leagues.status === 'ready' ? leagues.leagues : [], cyprusDateKey(now()), {
    tournaments: list,
    rules: rulesState.status === 'ready' ? rulesState.rules : null,
  });
  // The league list failed and there's no tournament to show instead.
  if (leagues.status === 'error' && !event) return { status: 'error', message: leagues.message, reload };
  return { status: 'ready', event, reload };
}
