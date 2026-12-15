// S9: the Leagues screen's LEAGUES tab (docs/specs/15-design.md, image 12).
// A competition is a (scope, format) pair: the Cyprus Open League
// ('Island-wide') or a city, in one of five formats. Its league row is the
// top-level one (parent_league_id null); divisions sit under it and seasons
// replace it, so pins and keys never name a row id.
import type { League } from '@/lib/leagues';
import { tournamentStatusLabel, type TournamentHeader } from '@/lib/match/tournament-api';
import { leagueFormatOpen } from '@/lib/leagues';
import { cityLabel, hasPlaceName } from '@/lib/city-label';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { getCachedRules, type AppRules } from '@/lib/rules';

/** Every format a league is listed in (decided 22 November). */
export const LEAGUE_FORMATS = ['5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side'] as const;
export type LeagueFormat = (typeof LEAGUE_FORMATS)[number];

/** The Cyprus Open League's scope, normalised. */
export const ISLAND_WIDE = 'island-wide';

/** Cities listed first, in this order; any other city follows, A to Z. */
const CITY_ORDER = ['nicosia', 'limassol', 'larnaca', 'paphos'];

export type CompetitionState = 'coming_soon' | 'signup' | 'running';

/** A league pin (competition_pins), by scope and format. */
export type LeaguePin = { target_type: 'league'; scope: string; format: string };
/** A tournament pin (tournament_pins, S10A). */
export type TournamentPin = { target_type: 'tournament'; tournament_id: string };
/** One server pin, of either kind. */
export type CompetitionPin = LeaguePin | TournamentPin;

export type CompetitionEntry = {
  /** Stable across seasons: league:<scope>:<format>. */
  key: string;
  /** Normalised. */
  scope: string;
  /** "Island-wide" or the city, for display. */
  area: string;
  format: LeagueFormat;
  /** The top-level league row, if there is one. */
  league: League | null;
  state: CompetitionState;
  /** "Limassol 5s": the league's name, or one made from the city and format. */
  name: string;
  stageLabel: string;
  pinned: boolean;
};

export type CompetitionGroup = {
  scope: string;
  label: string;
  subtitle: string;
  entries: CompetitionEntry[];
};

/** S10A: one tournament on the Leagues screen. */
export type TournamentEntry = {
  /** tournament:<id> */
  key: string;
  tournament: TournamentHeader;
  name: string;
  /** "Tournament · Coming soon" */
  subtitle: string;
  pinned: boolean;
};

export type TournamentGroup = { label: string; subtitle: string; entries: TournamentEntry[] };

export type LeagueDirectory = {
  pinned: CompetitionEntry[];
  /** S10A: pinned tournaments, after the pinned leagues. */
  pinnedTournaments: TournamentEntry[];
  open: CompetitionGroup;
  cities: CompetitionGroup[];
  /** S10A: the Tournaments group, last; null with none. */
  tournaments: TournamentGroup | null;
  /** The EFEK tournament's header (its own card), or null. */
  efek: TournamentHeader | null;
};

export function normaliseScope(scope: string): string {
  return scope.trim().toLowerCase();
}

export function competitionKey(scope: string, format: string): string {
  return `league:${normaliseScope(scope)}:${format}`;
}

/** "limassol" → "Limassol", "island-wide" → "Island-wide": the scope in Latin
 *  letters, for badges and for a city Futty has no words for. Screens show
 *  areaLabel (N4b-5b). */
export function scopeLabel(scope: string): string {
  return normaliseScope(scope)
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** N4b-5b: "Island-wide" or the city, in the app's language ("Λεμεσός"); a
 *  city Futty has no words for keeps its Latin letters (scopeLabel). */
export function areaLabel(scope: string): string {
  const key = normaliseScope(scope);
  if (key === ISLAND_WIDE) return t('leagues.area.islandWide');
  if (CITY_ORDER.includes(key)) return t(`leagues.cities.${key}`);
  // Another town with words (city names in Greek, 14 December); otherwise its Latin letters.
  return hasPlaceName(key) ? cityLabel(key) : scopeLabel(key);
}

/** N4b-5b: "5-a-side" in English, "5x5" in Greek (glossary); any other
 *  format as the server wrote it. */
export function formatLabel(format: string): string {
  return isLeagueFormat(format) ? t(`leagues.formats.${format}`) : format;
}

/** A competition's name when it has no league row (Panos, 26 November):
 *  "Nicosia 5-a-side League", "Cyprus Open 5-a-side League"; in Greek
 *  «Πρωτάθλημα 5x5 Λευκωσίας», the city in the genitive (Anghelo, 9
 *  December). A league row's own name (leagues.name) is shown as stored. */
export function competitionName(scope: string, format: string): string {
  const key = normaliseScope(scope);
  const f = formatLabel(format);
  if (key === ISLAND_WIDE) return t('leagues.name.open', { format: f });
  if (CITY_ORDER.includes(key)) return t('leagues.name.city', { city: t(`leagues.citiesOf.${key}`), format: f });
  // Another town: by its words when it has them (city names in Greek, 14 December).
  return t('leagues.name.otherCity', { city: hasPlaceName(key) ? cityLabel(key) : scopeLabel(key), format: f });
}

/** A Leagues tab group's badge, in Latin letters in every language: "CY"
 *  for the Cyprus Open League, "LI" for Limassol. */
export function groupBadgeOf(scope: string): string {
  return normaliseScope(scope) === ISLAND_WIDE ? 'CY' : groupBadge(scopeLabel(scope));
}

/** The Tournaments group's badge. */
export const TOURNAMENTS_BADGE = 'TO';

/** A group's badge: "LI" for Limassol, "CY" for the Cyprus Open League. */
export function groupBadge(label: string): string {
  return label.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase();
}

/** A competition's badge: "L5" for Limassol 5-a-side, "C11" island-wide. */
export function competitionBadge(scope: string, format: string): string {
  const first = (normaliseScope(scope) === ISLAND_WIDE ? 'C' : scopeLabel(scope)).charAt(0).toUpperCase();
  const players = Number.parseInt(format, 10);
  return Number.isNaN(players) ? first : `${first}${players}`;
}

/** Coming soon: no top-level league row, a stage that isn't sign-up,
 *  season or divisions (an explicit 'coming_soon' included), or a format the
 *  rules keep closed (9-a-side and 11-a-side until a founder opens them in
 *  app_rules; Panos, 7 December). */
function stateOf(league: League | null, format: string, rules: AppRules | null): CompetitionState {
  if (!league || !leagueFormatOpen(format, rules)) return 'coming_soon';
  if (league.stage === 'signup') return 'signup';
  if (league.stage === 'season' || league.stage === 'divisions') return 'running';
  return 'coming_soon';
}

const STAGE_KEY: Record<CompetitionState, string> = {
  coming_soon: 'comingSoon',
  signup: 'signUpOpen',
  running: 'inSeason',
};

function isLeagueFormat(format: string): format is LeagueFormat {
  return (LEAGUE_FORMATS as readonly string[]).includes(format);
}

function entryFor(
  scope: string,
  format: LeagueFormat,
  league: League | null,
  pinnedKeys: Set<string>,
  rules: AppRules | null,
): CompetitionEntry {
  const key = competitionKey(scope, format);
  const state = stateOf(league, format, rules);
  const area = areaLabel(scope);
  return {
    key,
    scope,
    area,
    format,
    league,
    state,
    name: league?.name?.trim() || competitionName(scope, format),
    stageLabel: t(`leagues.stage.${STAGE_KEY[state]}`),
    pinned: pinnedKeys.has(key),
  };
}

function cityRank(scope: string) {
  const i = CITY_ORDER.indexOf(scope);
  return i === -1 ? CITY_ORDER.length : i;
}

/** The LEAGUES tab: Pinned, the Cyprus Open League, then every city that has
 *  a league on the server, each with all five formats. */
export function buildLeagueDirectory(
  leagues: League[],
  pins: CompetitionPin[],
  /** The rules (which league formats are open); the loaded copy when left
   *  out. S10A: the tournaments (list_tournaments). */
  { rules = getCachedRules(), tournaments = [] }: { rules?: AppRules | null; tournaments?: TournamentHeader[] } = {},
): LeagueDirectory {
  const pinnedKeys = new Set(
    pins.flatMap((p) => (p.target_type === 'league' && isLeagueFormat(p.format) ? [competitionKey(p.scope, p.format)] : [])),
  );

  const topLevel = new Map<string, League>();
  const cityScopes = new Set<string>();
  for (const league of leagues) {
    if (league.parent_league_id) continue;
    const scope = normaliseScope(league.scope);
    if (!scope) continue;
    if (scope !== ISLAND_WIDE) cityScopes.add(scope);
    if (isLeagueFormat(league.format)) topLevel.set(competitionKey(scope, league.format), league);
  }

  const entriesFor = (scope: string) =>
    LEAGUE_FORMATS.map((format) =>
      entryFor(scope, format, topLevel.get(competitionKey(scope, format)) ?? null, pinnedKeys, rules),
    );

  const openEntries = entriesFor(ISLAND_WIDE);
  const open: CompetitionGroup = {
    scope: ISLAND_WIDE,
    label: t('leagues.directory.openLeague'),
    subtitle: openEntries.every((e) => e.state === 'coming_soon')
      ? t('leagues.directory.openSoon')
      : tCount('leagues.directory.openCount', openEntries.length),
    entries: openEntries,
  };

  const cities = [...cityScopes]
    .sort((a, b) => cityRank(a) - cityRank(b) || a.localeCompare(b))
    .map((scope) => {
      const entries = entriesFor(scope);
      return { scope, label: areaLabel(scope), subtitle: tCount('leagues.directory.cityCount', entries.length), entries };
    });

  const all = new Map([...openEntries, ...cities.flatMap((c) => c.entries)].map((e) => [e.key, e]));
  const pinned: CompetitionEntry[] = [];
  for (const pin of pins) {
    if (pin.target_type !== 'league' || !isLeagueFormat(pin.format)) continue;
    const key = competitionKey(pin.scope, pin.format);
    if (pinned.some((e) => e.key === key)) continue;
    // Between seasons a pinned competition may have no row: still shown.
    pinned.push(all.get(key) ?? entryFor(normaliseScope(pin.scope), pin.format, null, pinnedKeys, rules));
  }

  const pinnedIds = pins.flatMap((p) => (p.target_type === 'tournament' ? [p.tournament_id] : []));
  // Bug hunt 12 Dec (bug 16): the EFEK tournament has its own card above the
  // list (EfekCard), so the group neither lists nor counts it.
  const tournamentEntries = tournaments.filter((t) => !t.efek).map((t) => tournamentEntry(t, pinnedIds.includes(t.id)));
  const byId = new Map(tournamentEntries.map((e) => [e.tournament.id, e]));
  const pinnedTournaments = [...new Set(pinnedIds)].flatMap((id) => {
    const entry = byId.get(id);
    return entry ? [entry] : [];
  });
  const soon = tournamentEntries.filter((e) => e.tournament.comingSoon).length;
  const tournamentGroup: TournamentGroup | null =
    tournamentEntries.length === 0
      ? null
      : {
          label: t('leagues.directory.tournaments'),
          subtitle:
            soon === tournamentEntries.length
              ? tCount('leagues.directory.tournamentsSoon', soon)
              : tCount('leagues.directory.tournamentsCount', tournamentEntries.length),
          entries: tournamentEntries,
        };

  // Bug hunt 12 Dec (bug 10): the EFEK tournament's header, for its card's
  // sign-up status (the same server field Home shows).
  const efek = tournaments.find((t) => t.efek) ?? null;
  return { pinned, pinnedTournaments, open, cities, tournaments: tournamentGroup, efek };
}

function tournamentEntry(tour: TournamentHeader, pinned: boolean): TournamentEntry {
  return {
    key: `tournament:${tour.id}`,
    tournament: tour,
    name: tour.name,
    subtitle: t('leagues.directory.tournamentSubtitle', { status: tournamentStatusLabel(tour) }),
    pinned,
  };
}
