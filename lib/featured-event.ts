// Home's "Featured event" (S3; spec 15 section 0.6, image 01). S10B
// (decided 27 November): a tournament comes before a league. Among
// tournaments, sign-up open first, then Coming soon; ties by the earliest
// start date, then the name. Finished tournaments, and ones whose sign-up
// has closed, are never featured. One sign-up status (Panos, 1 December):
// the server's signUp field decides, the same field the tournament page
// shows. With no tournament to show, the league rule from S3 stays: the
// soonest league in sign-up that starts today or later in Cyprus.
// EFEK first (Panos, 11 December): an EFEK tournament (efek: true) whose
// sign-up is open or Coming soon is always featured, before any other
// tournament or league; among several EFEK tournaments the order above
// decides.
// lib/use-featured-event.ts is the only source.
import { leagueFormatOpen, type League } from '@/lib/leagues';
import { tournamentHref } from '@/lib/match/league-routes';
import type { SignUpStatus, TournamentHeader } from '@/lib/match/tournament-api';
import { getCachedRules, type AppRules } from '@/lib/rules';

export type FeaturedLeague = {
  id: string;
  kind: 'league';
  name: string;
  format: string;
  /** Cyprus day the league starts (YYYY-MM-DD). */
  startDate: string;
};

/** Everything tournamentHref needs, plus the card's facts. The entry fee is
 *  the server's cents, shown only. */
export type FeaturedTournament = {
  id: string;
  kind: 'tournament';
  name: string;
  area: string;
  format: string;
  /** null: no team limit (the EFEK tournament, E1). */
  maxTeams: number | null;
  entryFeeCents: number;
  comingSoon: boolean;
  /** The server's sign-up status: not_open or open (closed is never featured). */
  signUp: SignUpStatus;
  startDate: string | null;
};

export type FeaturedEvent = FeaturedLeague | FeaturedTournament;

function pickTournament(tournaments: TournamentHeader[]) {
  const candidates = tournaments.filter((t) => t.signUp === 'open' || t.signUp === 'not_open');
  const efek = (t: TournamentHeader) => (t.efek ? 0 : 1);
  const rank = (t: TournamentHeader) => (t.signUp === 'open' ? 0 : 1);
  return candidates.sort(
    (a, b) =>
      efek(a) - efek(b) ||
      rank(a) - rank(b) ||
      (a.startDate ?? '￿').localeCompare(b.startDate ?? '￿') ||
      a.name.localeCompare(b.name),
  )[0];
}

/** The event to feature, or null (Home then hides the section). `today` is
 *  the Cyprus date (lib/days.ts cyprusDateKey). A league format the rules
 *  keep closed (9 and 11-a-side until a founder opens them) is never
 *  featured: S9's Leagues screen shows it as Coming soon. */
export function getFeaturedEvent(
  leagues: League[],
  today: string,
  { rules = getCachedRules(), tournaments = [] }: { rules?: AppRules | null; tournaments?: TournamentHeader[] } = {},
): FeaturedEvent | null {
  const tournament = pickTournament(tournaments);
  if (tournament) {
    return {
      id: tournament.id,
      kind: 'tournament',
      name: tournament.name,
      area: tournament.area,
      format: tournament.format,
      maxTeams: tournament.maxTeams,
      entryFeeCents: tournament.entryFeeCents,
      comingSoon: tournament.comingSoon,
      signUp: tournament.signUp as SignUpStatus,
      startDate: tournament.startDate,
    };
  }

  const formatOpen = (format: string) => leagueFormatOpen(format, rules);
  const open = leagues
    .filter((l) => l.stage === 'signup' && !l.parent_league_id && l.start_date !== null && l.start_date >= today)
    .filter((l) => formatOpen(l.format))
    .sort((a, b) => a.start_date!.localeCompare(b.start_date!));
  const league = open[0];
  if (!league) return null;
  return {
    id: league.id,
    kind: 'league',
    name: league.name || `${league.format} ${league.scope}`,
    format: league.format,
    startDate: league.start_date!,
  };
}

/** Where the card's button goes. A league: its competition page (S10), where
 *  the season card holds the join flow. A tournament: tournamentHref (S10A),
 *  the Coming soon screen until sign-up opens, then its page. */
export function featuredEventRoute(event: FeaturedEvent) {
  if (event.kind === 'tournament') return tournamentHref(event);
  return { pathname: '/leagues/[id]' as const, params: { id: event.id } };
}
