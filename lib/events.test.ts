// S10B: the Events list ("Join an event" on Home; Playtomic 06). An event is a
// tournament for now: its card shows date | time, name, "Tournament", format,
// teams "9/16", venue and "€12 per player", all from the server's header.
// La Rouleta (10 December): public La Rouletas mixed in by date (lib/events).
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

import {
  eventCard,
  eventItemRoute,
  eventItems,
  eventRoute,
  filterEventItems,
  filterEvents,
  laRouletaCard,
  laRouletaOpen,
  listOpenLaRouletas,
  upcomingEvents,
  type EventFilters,
} from '@/lib/events';
import { i18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import type { TournamentHeader } from '@/lib/match/tournament-api';

const t = (over: Partial<TournamentHeader & { firstKickoffAt: string | null }> = {}) => ({
  id: 't1',
  name: 'Nuevo Campo Cup',
  area: 'Limassol',
  country: 'CY',
  format: '5-a-side',
  status: 'registration' as const,
  comingSoon: false,
  signUp: 'open' as const,
  startDate: '2026-12-06',
  endDate: '2026-12-14',
  venueId: 'v1',
  venueName: 'Nuevo Campo',
  maxTeams: 16,
  teamsCount: 9,
  entryFeeCents: 1200,
  championTeamId: null,
  firstKickoffAt: '2026-12-06T08:00:00Z',
  ...over,
});

describe('eventCard', () => {
  it('date | time, name, Tournament, format, teams, venue and price', () => {
    expect(eventCard(t())).toEqual({
      id: 't1',
      when: 'Sun 6 Dec | 10:00',
      name: 'Nuevo Campo Cup',
      type: 'Tournament',
      format: '5-a-side',
      teams: '9/16',
      place: 'Nuevo Campo',
      price: '€12 per player',
    });
  });

  // Android bug hunt 12 Dec (bug 11): an EFEK tournament's first kick-off in UK time, labelled.
  it('EFEK: the first kick-off in UK time, with "UK time"', () => {
    expect(eventCard(t({ efek: true })).when).toBe('Sun 6 Dec | 08:00 UK time');
    expect(eventCard(t({ efek: false })).when).toBe('Sun 6 Dec | 10:00');
  });

  it('no team limit (EFEK UK): only the teams signed up, never "1/null"; with a limit "1/8"', async () => {
    expect(eventCard(t({ maxTeams: null, teamsCount: 1 })).teams).toBe('1 team');
    expect(eventCard(t({ maxTeams: null, teamsCount: 3 })).teams).toBe('3 teams');
    expect(eventCard(t({ maxTeams: 8, teamsCount: 1 })).teams).toBe('1/8');
    await i18n.changeLanguage('el');
    try {
      expect(eventCard(t({ maxTeams: null, teamsCount: 1 })).teams).toBe('1 ομάδα');
      expect(eventCard(t({ maxTeams: null, teamsCount: 3 })).teams).toBe('3 ομάδες');
      expect(eventCard(t({ maxTeams: 8, teamsCount: 1 })).teams).toBe('1/8');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('no kick-off yet: the date only; no dates: Coming soon', () => {
    expect(eventCard(t({ firstKickoffAt: null })).when).toBe('Sun 6 Dec');
    expect(eventCard(t({ firstKickoffAt: null, startDate: null, endDate: null })).when).toBe('Coming soon');
  });

  it('no venue: the area; cents shown when not whole euros; free: no price', () => {
    expect(eventCard(t({ venueId: null, venueName: null })).place).toBe('Limassol');
    expect(eventCard(t({ entryFeeCents: 650 })).price).toBe('€6.50 per player');
    expect(eventCard(t({ entryFeeCents: 0 })).price).toBeNull();
  });
});

describe('upcomingEvents', () => {
  it('leaves out finished and cancelled ones; soonest first, Coming soon last', () => {
    const list = [
      t({ id: 'late', startDate: '2027-01-10', endDate: '2027-01-11' }),
      t({ id: 'soon', status: 'coming_soon', comingSoon: true, signUp: 'not_open', startDate: null, endDate: null }),
      t({ id: 'done', status: 'finished' }),
      t({ id: 'off', status: 'cancelled' as never }),
      t({ id: 'early', startDate: '2026-12-01', endDate: '2026-12-02' }),
    ];
    expect(upcomingEvents(list).map((e) => e.id)).toEqual(['early', 'late', 'soon']);
  });
});

describe('filterEvents: search, then the Format, Day and Type chips', () => {
  const list = [
    t({ id: 'a', name: 'Nuevo Campo Cup', format: '5-a-side', startDate: '2026-12-06', endDate: '2026-12-14' }),
    t({ id: 'b', name: 'Paphos Sevens', venueName: 'Paphos Arena', area: 'Paphos', format: '7-a-side', startDate: '2026-12-20', endDate: '2026-12-20' }),
  ];
  const none: EventFilters = { query: '', format: null, day: null, type: null };

  it('nothing chosen: all', () => {
    expect(filterEvents(list, none).map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('search: name, venue or area, any case', () => {
    expect(filterEvents(list, { ...none, query: 'paphos' }).map((e) => e.id)).toEqual(['b']);
    expect(filterEvents(list, { ...none, query: 'CUP' }).map((e) => e.id)).toEqual(['a']);
  });

  it('format, and a day inside the event\'s dates', () => {
    expect(filterEvents(list, { ...none, format: '7-a-side' }).map((e) => e.id)).toEqual(['b']);
    expect(filterEvents(list, { ...none, day: '2026-12-10' }).map((e) => e.id)).toEqual(['a']);
    expect(filterEvents(list, { ...none, day: '2026-12-25' })).toEqual([]);
  });

  it('type: tournaments', () => {
    expect(filterEvents(list, { ...none, type: 'tournament' }).map((e) => e.id)).toEqual(['a', 'b']);
  });
});

describe('eventRoute', () => {
  it('opens the tournament page', () => {
    expect(eventRoute('t1')).toEqual({ pathname: '/leagues/tournament/[id]', params: { id: 't1' } });
  });
});

// ---- La Rouleta (10 December) -------------------------------------------------

const r = (over: Record<string, unknown> = {}) => ({
  booking_id: 'r1',
  venue_id: 'v9',
  venue_name: 'Olympia Pitches',
  day: '2026-12-19',
  start_time: '18:00:00',
  format: '5-a-side',
  team_cents: 6000,
  teams: 2,
  signups_close_at: '2026-12-18T16:00:00Z',
  ...over,
});
const NOW = new Date('2026-12-10T10:00:00Z');

describe('laRouletaCard', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('day | time, La Rouleta, format, teams of 4, venue, the team price and when sign-ups close', () => {
    expect(laRouletaCard(r())).toEqual({
      id: 'r1',
      when: 'Sat 19 Dec | 18:00',
      name: 'La Rouleta',
      type: 'La Rouleta',
      format: '5-a-side',
      teams: '2/4 teams',
      place: 'Olympia Pitches',
      price: '€60.00 per team',
      // 16:00 UTC is 18:00 in Cyprus.
      deadline: 'Sign-ups close Fri 18 Dec, 18:00',
    });
  });

  it('in Greek: «5x5», «ομάδες», «ανά ομάδα»', async () => {
    await i18n.changeLanguage('el');
    const card = laRouletaCard(r());
    expect(card.format).toBe('5x5');
    expect(card.teams).toBe('2/4 ομάδες');
    expect(card.price).toBe(`60,00${String.fromCharCode(160)}€ ανά ομάδα`);
    expect(card.deadline).toMatch(/^Οι εγγραφές κλείνουν .*18:00$/);
  });
});

describe('eventItems: tournaments and La Rouletas by date', () => {
  it('mixes them by day, then time; undated tournaments last', () => {
    const items = eventItems(
      [t({ id: 'early', startDate: '2026-12-06' }), t({ id: 'none', startDate: null, endDate: null, firstKickoffAt: null }), t({ id: 'late', startDate: '2026-12-20', endDate: '2026-12-20' })],
      [r({ booking_id: 'rA', day: '2026-12-19', start_time: '20:00:00' }), r({ booking_id: 'rB', day: '2026-12-19', start_time: '18:00:00' })],
      NOW,
    );
    expect(items.map((e) => e.id)).toEqual(['early', 'rB', 'rA', 'late', 'none']);
  });

  it('leaves out a La Rouleta that is full or whose sign-ups have closed', () => {
    expect(laRouletaOpen(r(), NOW)).toBe(true);
    expect(laRouletaOpen(r({ teams: 4 }), NOW)).toBe(false);
    expect(laRouletaOpen(r({ signups_close_at: '2026-12-10T10:00:00Z' }), NOW)).toBe(false);
    expect(eventItems([], [r({ teams: 4 }), r({ booking_id: 'ok' })], NOW).map((e) => e.id)).toEqual(['ok']);
  });
});

describe('filterEventItems: the Type, Format and Day chips and search', () => {
  const items = eventItems([t({ id: 'a' })], [r()], NOW);
  const none: EventFilters = { query: '', format: null, day: null, type: null };
  const ids = (f: EventFilters) => filterEventItems(items, f).map((e) => e.id);

  it('Type', () => {
    expect(ids(none)).toEqual(['a', 'r1']);
    expect(ids({ ...none, type: 'la_rouleta' })).toEqual(['r1']);
    expect(ids({ ...none, type: 'tournament' })).toEqual(['a']);
  });

  it('search by venue or "La Rouleta"; format; day', () => {
    expect(ids({ ...none, query: 'olympia' })).toEqual(['r1']);
    expect(ids({ ...none, query: 'rouleta' })).toEqual(['r1']);
    expect(ids({ ...none, format: '7-a-side' })).toEqual([]);
    expect(ids({ ...none, format: '5-a-side' })).toEqual(['a', 'r1']);
    expect(ids({ ...none, day: '2026-12-19' })).toEqual(['r1']);
    expect(ids({ ...none, day: '2026-12-10' })).toEqual(['a']);
  });
});

describe('eventItemRoute', () => {
  it('a La Rouleta opens its join page; a tournament its page', () => {
    const [tour, rouleta] = eventItems([t()], [r()], NOW);
    expect(eventItemRoute(tour)).toEqual({ pathname: '/leagues/tournament/[id]', params: { id: 't1' } });
    expect(eventItemRoute(rouleta)).toEqual({ pathname: '/la-rouleta-join', params: { bookingId: 'r1' } });
  });
});

describe('listOpenLaRouletas', () => {
  it('reads la_rouleta_open_list; an error is passed on', async () => {
    const rpc = jest.fn().mockResolvedValueOnce({ data: [r()], error: null }).mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    (supabase as unknown as { rpc: typeof rpc }).rpc = rpc;
    expect(await listOpenLaRouletas()).toEqual({ rows: [r()], error: null });
    expect(rpc).toHaveBeenCalledWith('la_rouleta_open_list');
    expect(await listOpenLaRouletas()).toEqual({ rows: [], error: 'offline' });
  });
});
