import { featuredEventRoute, getFeaturedEvent, type FeaturedTournament } from '@/lib/featured-event';
import type { League } from '@/lib/leagues';
import type { TournamentHeader } from '@/lib/match/tournament-api';
import { SPEC_RULES } from '@/lib/rules.fixtures';

// lib/premium (Team Premium's flag) loads the Supabase client.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const league = (over: Partial<League> = {}): League => ({
  id: 'l1',
  name: 'Limassol 5-a-side League',
  format: '5-a-side',
  scope: 'Limassol',
  stage: 'signup',
  start_date: '2026-12-05',
  season_weeks: 10,
  capacity: 16,
  parent_league_id: null,
  ...over,
});

describe('getFeaturedEvent: leagues (S3; when no tournament is featured)', () => {
  const today = '2026-11-26';

  // 9 and 11-a-side show Coming soon until app_rules opens them (Panos,
  // 7 December), so Home never features them as "Sign-up open".
  it('never features a 9 or 11-a-side league while the rules keep it closed; the next open one instead', () => {
    const nine = league({ id: 'l9', format: '9-a-side', start_date: '2026-11-28' });
    const eleven = league({ id: 'l11', format: '11-a-side', start_date: '2026-11-29' });
    expect(getFeaturedEvent([nine, eleven, league()], today)?.id).toBe('l1');
    expect(getFeaturedEvent([nine, eleven], today)).toBeNull();
    expect(getFeaturedEvent([nine, eleven], today, { rules: SPEC_RULES })).toBeNull();
  });

  it('features them once the rules open them, not by a constant in the app', () => {
    const nine = league({ id: 'l9', format: '9-a-side', start_date: '2026-11-28' });
    const eleven = league({ id: 'l11', format: '11-a-side', start_date: '2026-11-27' });
    const nineOpen = { ...SPEC_RULES, league_9aside_open: true };
    expect(getFeaturedEvent([nine, eleven, league()], today, { rules: nineOpen })?.id).toBe('l9');
    expect(getFeaturedEvent([eleven], today, { rules: { ...nineOpen, league_11aside_open: true } })?.id).toBe('l11');
  });

  it('nothing in sign-up: no event, so Home hides the section', () => {
    expect(getFeaturedEvent([], today)).toBeNull();
    expect(getFeaturedEvent([league({ stage: 'season' }), league({ id: 'l2', stage: 'divisions' })], today)).toBeNull();
  });

  it('a league in sign-up that starts later is featured, with its facts', () => {
    expect(getFeaturedEvent([league()], today)).toEqual({
      id: 'l1',
      kind: 'league',
      name: 'Limassol 5-a-side League',
      format: '5-a-side',
      startDate: '2026-12-05',
    });
  });

  it('picks the soonest start', () => {
    const later = league({ id: 'later', start_date: '2027-01-10' });
    const sooner = league({ id: 'sooner', start_date: '2026-12-01' });
    expect(getFeaturedEvent([later, sooner], today)?.id).toBe('sooner');
  });

  it('a start date already gone (in Cyprus) is not featured; today still is', () => {
    expect(getFeaturedEvent([league({ start_date: '2026-11-25' })], today)).toBeNull();
    expect(getFeaturedEvent([league({ start_date: '2026-11-26' })], today)?.id).toBe('l1');
  });

  it('a league with no start date yet is not featured (no date to show)', () => {
    expect(getFeaturedEvent([league({ start_date: null })], today)).toBeNull();
  });

  it('a division under a hub is never featured, only the top league', () => {
    expect(getFeaturedEvent([league({ parent_league_id: 'hub' })], today)).toBeNull();
  });

  it('a league without a name gets its format and area', () => {
    expect(getFeaturedEvent([league({ name: '' })], today)?.name).toBe('5-a-side Limassol');
    expect(getFeaturedEvent([league({ name: null as unknown as string })], today)?.name).toBe('5-a-side Limassol');
  });
});

describe('featuredEventRoute (S10)', () => {
  it('opens the league’s competition page', () => {
    expect(featuredEventRoute({ id: 'l1', kind: 'league', name: 'x', format: '5-a-side', startDate: '2026-12-05' })).toEqual({
      pathname: '/leagues/[id]',
      params: { id: 'l1' },
    });
  });
});

// S10B (decided 27 November): a tournament comes before a league; sign-up
// open first, then Coming soon; ties by start date, then name. Finished
// tournaments, and ones whose sign-up has closed, are never featured. One
// sign-up status (Panos, 1 December): the server's signUp field decides, the
// same field the tournament page shows.
const cup = (over: Partial<TournamentHeader> = {}): TournamentHeader => ({
  id: 't1',
  name: 'Nuevo Campo Cup',
  area: 'Limassol',
  country: 'Cyprus',
  format: '5-a-side',
  status: 'coming_soon',
  comingSoon: true,
  signUp: 'not_open',
  startDate: '2026-12-12',
  endDate: '2026-12-13',
  venueId: null,
  venueName: null,
  maxTeams: 16,
  teamsCount: 0,
  entryFeeCents: 1200,
  championTeamId: null,
  ...over,
});
const open = (over: Partial<TournamentHeader> = {}) => cup({ status: 'registration', comingSoon: false, signUp: 'open', ...over });

describe('getFeaturedEvent: tournaments (S10B)', () => {
  const today = '2026-11-27';
  const pick = (tournaments: TournamentHeader[], leagues: League[] = []) => getFeaturedEvent(leagues, today, { tournaments });

  it('a tournament comes before a league, with its facts', () => {
    const event = pick([cup()], [league({ start_date: '2026-11-28' })]);
    expect(event).toEqual<FeaturedTournament>({
      id: 't1',
      kind: 'tournament',
      name: 'Nuevo Campo Cup',
      area: 'Limassol',
      format: '5-a-side',
      maxTeams: 16,
      entryFeeCents: 1200,
      comingSoon: true,
      signUp: 'not_open',
      startDate: '2026-12-12',
    });
  });

  it('sign-up open comes before Coming soon, even when Coming soon starts sooner', () => {
    const soon = cup({ id: 'soon', startDate: '2026-12-01' });
    const signup = open({ id: 'signup', startDate: '2027-02-01' });
    expect(pick([soon, signup])?.id).toBe('signup');
  });

  it('ties: the earliest start date, then the name; no date comes last', () => {
    const later = cup({ id: 'later', name: 'A Cup', startDate: '2027-01-10' });
    const sooner = cup({ id: 'sooner', name: 'Z Cup', startDate: '2026-12-05' });
    const undated = cup({ id: 'undated', name: 'A Cup', startDate: null });
    expect(pick([undated, later, sooner])?.id).toBe('sooner');
    expect(pick([undated, later])?.id).toBe('later');
    const b = cup({ id: 'b', name: 'B Cup' });
    const a = cup({ id: 'a', name: 'A Cup' });
    expect(pick([b, a])?.id).toBe('a');
  });

  it('finished, group-stage and knockout tournaments are never featured', () => {
    const played = (['groups', 'knockout', 'finished'] as const).map((status, i) =>
      cup({ id: `p${i}`, status, comingSoon: false, signUp: null }),
    );
    expect(pick(played)).toBeNull();
    expect(pick(played, [league()])?.kind).toBe('league');
  });

  it('sign-up open is featured; sign-up closed (its deadline passed) never is', () => {
    expect(pick([open()])?.id).toBe('t1');
    expect(pick([open({ signUp: 'closed' })])).toBeNull();
    expect(pick([open({ signUp: 'closed' }), cup({ id: 'soon' })])?.id).toBe('soon');
    expect(pick([open({ signUp: 'closed' })], [league()])?.kind).toBe('league');
  });

  it('the card carries the same sign-up status as the page', () => {
    expect((pick([cup()]) as FeaturedTournament).signUp).toBe('not_open');
    expect((pick([open()]) as FeaturedTournament).signUp).toBe('open');
  });

  it('no tournaments: the league rule as before (Team Premium formats still never featured)', () => {
    const nine = league({ id: 'l9', format: '9-a-side', start_date: '2026-11-28' });
    expect(pick([], [nine, league()])?.id).toBe('l1');
    expect(pick([], [nine])).toBeNull();
    expect(getFeaturedEvent([league()], today)?.kind).toBe('league');
  });
});

describe('featuredEventRoute: tournaments (S10B, through tournamentHref)', () => {
  const event: FeaturedTournament = {
    id: 't1',
    kind: 'tournament',
    name: 'Nuevo Campo Cup',
    area: 'Limassol',
    format: '5-a-side',
    maxTeams: 16,
    entryFeeCents: 1200,
    comingSoon: true,
    signUp: 'not_open',
    startDate: null,
  };

  it('Coming soon opens the Coming soon screen', () => {
    expect(featuredEventRoute(event)).toEqual({
      pathname: '/leagues/coming-soon',
      params: { kind: 'tournament', name: 'Nuevo Campo Cup', scope: 'limassol', format: '5-a-side', teams: '16' },
    });
  });

  it('sign-up open opens the tournament page', () => {
    expect(featuredEventRoute({ ...event, comingSoon: false })).toEqual({
      pathname: '/leagues/tournament/[id]',
      params: { id: 't1' },
    });
  });
});

// Panos, 11 December: an EFEK tournament whose sign-up is open or Coming soon
// is always the featured event, before any other tournament or league. Among
// several EFEK tournaments the order above decides.
describe('getFeaturedEvent: EFEK first (Panos, 11 December)', () => {
  const today = '2026-12-11';
  const pick = (tournaments: TournamentHeader[], leagues: League[] = []) => getFeaturedEvent(leagues, today, { tournaments });
  const efekUk = cup({ id: 'efek-uk', name: 'EFEK UK', efek: true, maxTeams: null, startDate: null, endDate: null });
  const e2eCup = open({ id: 'e2e', name: 'E2E Cup', startDate: '2026-12-20' });

  it('EFEK UK with no start date beats E2E Cup with sign-up open', () => {
    expect(pick([e2eCup, efekUk])?.id).toBe('efek-uk');
    expect(pick([efekUk, e2eCup], [league({ start_date: '2026-12-12' })])?.id).toBe('efek-uk');
  });

  it('an EFEK tournament with sign-up open is featured too', () => {
    expect(pick([e2eCup, open({ id: 'efek-open', name: 'EFEK Open', efek: true, startDate: '2027-03-01' })])?.id).toBe('efek-open');
  });

  it('an EFEK tournament whose sign-up closed or that is under way is not featured', () => {
    expect(pick([e2eCup, open({ id: 'efek-closed', efek: true, signUp: 'closed' })])?.id).toBe('e2e');
    expect(pick([e2eCup, cup({ id: 'efek-groups', efek: true, status: 'groups', comingSoon: false, signUp: null })])?.id).toBe('e2e');
  });

  it('among several EFEK tournaments the existing order decides', () => {
    const efekSoon = cup({ id: 'efek-soon', name: 'EFEK A', efek: true, startDate: '2026-12-15' });
    const efekOpen = open({ id: 'efek-open', name: 'EFEK B', efek: true, startDate: '2027-02-01' });
    expect(pick([e2eCup, efekSoon, efekOpen, efekUk])?.id).toBe('efek-open');
    expect(pick([e2eCup, efekUk, efekSoon])?.id).toBe('efek-soon');
  });

  it('with no EFEK tournament the old order stays', () => {
    const soon = cup({ id: 'soon', startDate: '2026-12-13', efek: false });
    expect(pick([soon, e2eCup])?.id).toBe('e2e');
    expect(pick([soon], [league({ start_date: '2026-12-12' })])?.id).toBe('soon');
  });
});
