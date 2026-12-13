// S6 Find a match: the card, the filter sheet and the screen's states.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { FindMatchView, type FindMatchViewProps } from '@/components/booking/find-match/find-match-view';
import { MatchCard } from '@/components/booking/find-match/match-card';
import { MatchFilterSheet } from '@/components/booking/find-match/match-filter-sheet';
import { buildCards, capsTitle, emptyFilters, groupByDay, type MatchFilters, type MatchRow } from '@/lib/find-match';
import { i18n } from '@/lib/i18n';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const TODAY = '2026-11-24';

function row(over: Partial<MatchRow> = {}): MatchRow {
  return {
    post_id: 'p1',
    kind: 'players',
    scheduled_at: '2026-11-27T17:00:00Z',
    format: '7-a-side',
    venue_id: 'v1',
    venue_name: 'Nuevo Campo',
    venue_city: 'Limassol',
    organiser_id: 'u1',
    organiser_name: 'Andreas',
    team_id: null,
    team_name: null,
    players_in: 12,
    capacity: 14,
    level_min: '4.00',
    level_max: '6.00',
    people: [
      { id: 'u1', name: 'Andreas' },
      { id: null, name: 'Staff Sam' },
    ],
    booking_id: null,
    ...over,
  };
}

const prices = new Map([['p1', { share_cents: 680, fee_cents: null, pitch_cents: null }]]);
const playersCard = buildCards([row()], new Map(), prices)[0];
const oppositionCard = buildCards(
  [row({ post_id: 'p2', kind: 'opposition', team_id: 't1', team_name: 'Limassol Lions', level_min: '6.10', level_max: '6.10', players_in: null, capacity: null })],
  new Map(),
  null,
)[0];

describe('MatchCard', () => {
  async function renderCard(card = playersCard) {
    const p = { onOpen: jest.fn(), onOpenPlayer: jest.fn(), onOpenTeam: jest.fn() };
    await render(<MatchCard card={card} {...p} />);
    return p;
  }

  it('shows a players game as image 05: time · format, level, organiser, venue, spots, price', async () => {
    await renderCard();
    // R5a: the time, then one fact per grey pill.
    expect(screen.getByText('19:00')).toBeTruthy();
    expect(within(screen.getByTestId('find-match-facts-p1')).getByText('7-a-side')).toBeTruthy();
    expect(within(screen.getByTestId('find-match-facts-p1')).getByText('Nuevo Campo')).toBeTruthy();
    expect(screen.getByText('Level 4.0–6.0')).toBeTruthy();
    expect(screen.getByText('Organised by Andreas')).toBeTruthy();
    expect(screen.getByText('12/14')).toBeTruthy();
    expect(screen.getByText('€6.80 per player')).toBeTruthy();
    expect(screen.queryByText('Opposition wanted')).toBeNull();
  });

  it('shows an opposition post with the tag, the team and its level, no spots, no price', async () => {
    await renderCard(oppositionCard);
    expect(screen.getByTestId('find-match-opposition-p2')).toBeTruthy();
    expect(screen.getByText('Opposition wanted')).toBeTruthy();
    expect(screen.getByText('Limassol Lions')).toBeTruthy();
    const facts = within(screen.getByTestId('find-match-facts-p2'));
    for (const fact of ['Level 6.1', 'Nuevo Campo']) expect(facts.getByText(fact)).toBeTruthy();
    expect(screen.queryByText(/\/\d/)).toBeNull();
    expect(screen.queryByTestId('find-match-price-p2')).toBeNull();
  });

  it('opens the game, the organiser, each player and the team', async () => {
    const p = await renderCard();
    await fireEvent.press(screen.getByTestId('find-match-card-p1'));
    expect(p.onOpen).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('find-match-organiser-p1'));
    expect(p.onOpenPlayer).toHaveBeenCalledWith('u1');
    await fireEvent.press(screen.getByTestId('find-match-avatar-p1-0'));
    expect(p.onOpenPlayer).toHaveBeenCalledTimes(2);
    // A house player has no profile to open.
    expect(screen.queryByTestId('find-match-avatar-p1-1')).toBeNull();
  });

  it('opens the team on an older opposition post', async () => {
    const p = await renderCard(oppositionCard);
    await fireEvent.press(screen.getByTestId('find-match-organiser-p2'));
    expect(p.onOpenTeam).toHaveBeenCalledWith('t1');
  });

  it('says the whole card to a screen reader', async () => {
    await renderCard();
    expect(screen.getByLabelText('19:00, 7-a-side, Organised by Andreas, Level 4.0–6.0, Nuevo Campo, 12 of 14 players, €6.80 per player')).toBeTruthy();
  });
});

// WORDS-D (phone test, 11 December): the open game in Greek. The card
// already used these keys (#448); this keeps it that way.
describe('MatchCard in Greek', () => {
  beforeEach(() => i18n.changeLanguage('el'));
  afterEach(() => i18n.changeLanguage('en'));

  const oneLevel = () =>
    buildCards([row({ organiser_name: 'Panos', format: '5-a-side', level_min: '8.00', level_max: '8.00' })], new Map(), prices)[0];

  it('says the organiser, the level, the format and the price in Greek', async () => {
    await render(<MatchCard card={oneLevel()} onOpen={jest.fn()} onOpenPlayer={jest.fn()} onOpenTeam={jest.fn()} />);
    expect(screen.getByText('Διοργάνωση: Panos')).toBeTruthy();
    expect(screen.getByText('Επίπεδο 8,0')).toBeTruthy();
    expect(within(screen.getByTestId('find-match-facts-p1')).getByText('5x5')).toBeTruthy();
    expect(screen.getByText('6,80 € ανά άτομο')).toBeTruthy();
    expect(screen.getByTestId('find-match-card-p1').props.accessibilityLabel).toBe(
      '19:00, 5x5, Διοργάνωση: Panos, Επίπεδο 8,0, Nuevo Campo, 12 από 14 άτομα, 6,80 € ανά άτομο',
    );
    for (const english of [/Organised/, /Level/, /a-side/, /per player/]) expect(screen.queryByText(english)).toBeNull();
  });

  it('the day heading says «ΑΥΡΙΟ», without the accent', () => {
    const [section] = groupByDay([oneLevel()], '2026-11-26');
    expect(capsTitle(section.title)).toBe('ΑΥΡΙΟ');
  });
});

describe('MatchFilterSheet', () => {
  async function renderSheet(initial: MatchFilters | null = null) {
    const p = {
      visible: true,
      onClose: jest.fn(),
      initial,
      today: TODAY,
      windowDays: 7,
      towns: ['Limassol'],
      venues: [{ id: 'v1', name: 'Kamares', city: 'Larnaca' }],
      onApply: jest.fn(),
    };
    await render(<MatchFilterSheet {...p} />);
    return p;
  }

  it('steps through format, places, days and time, then applies', async () => {
    const p = await renderSheet();
    expect(screen.getByText('Which format?')).toBeTruthy();
    expect(screen.getByTestId('find-match-filter-next-format').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('find-match-format-5-a-side'));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-format'));

    expect(screen.getByText('Places')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('find-match-place-town:Limassol'));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-places'));

    expect(screen.getByText('Choose your days')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('find-match-day-2026-11-25'));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-days'));

    expect(screen.getByText('At what time?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('find-match-time-preset-evening'));
    await fireEvent.press(screen.getByTestId('find-match-filter-see-results'));
    expect(p.onApply).toHaveBeenCalledWith({
      format: '5-a-side',
      place: { kind: 'town', town: 'Limassol' },
      days: ['2026-11-25'],
      window: { preset: 'evening', from: '18:00', to: '24:00' },
    });
  });

  it('starts from the filters so far and can pick a venue', async () => {
    const p = await renderSheet({ ...emptyFilters(), format: '7-a-side' });
    await fireEvent.press(screen.getByTestId('find-match-filter-next-format'));
    await fireEvent.press(screen.getByTestId('find-match-place-venue:v1'));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-places'));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-days'));
    await fireEvent.press(screen.getByTestId('find-match-filter-see-results'));
    expect(p.onApply).toHaveBeenCalledWith(
      expect.objectContaining({ format: '7-a-side', place: { kind: 'venue', venueId: 'v1', name: 'Kamares' }, days: [] }),
    );
  });
});

// Re-check (12 December, w02): Dates and times showed «Mo, Tu…» and, in
// Greek, «Δε, Τρ…» without accents.
describe('MatchFilterSheet: the calendar header (re-check)', () => {
  const { neverCut, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  afterEach(() => i18n.changeLanguage('en'));

  async function toDays(appearance: 'light' | 'dark', textScale: number) {
    const p = {
      visible: true,
      onClose: jest.fn(),
      initial: { ...emptyFilters(), format: '5-a-side' },
      today: TODAY,
      windowDays: 7,
      towns: ['Limassol'],
      venues: [],
      onApply: jest.fn(),
    };
    await render(withTheme(<MatchFilterSheet {...p} />, { appearance, textScale }));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-format'));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-places'));
    return screen.getAllByTestId(/^find-match-weekday-/, { includeHiddenElements: true }).slice(0, 7);
  }

  it.each([
    ['light', 1],
    ['dark', 1],
    ['light', 2],
    ['dark', 2],
  ] as const)('%s, %sx text: Greek Δευ…Κυρ, English Mon…Sun, never cut', async (appearance, textScale) => {
    let heads = await toDays(appearance, textScale);
    expect(heads.map((h) => h.props.children)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(heads[0].props.testID).toBe('find-match-weekday-Mo');
    await i18n.changeLanguage('el');
    heads = await toDays(appearance, textScale);
    expect(heads.map((h) => h.props.children)).toEqual(['Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ', 'Κυρ']);
    expect(heads.every(neverCut)).toBe(true);
    expect(screen.queryByText(/…/, { includeHiddenElements: true })).toBeNull();
  });
});

describe('MatchFilterSheet places (bug hunt 22)', () => {
  async function toPlaces(towns: string[], venues: { id: string; name: string; city: string }[]) {
    const p = {
      visible: true,
      onClose: jest.fn(),
      initial: { ...emptyFilters(), format: '5-a-side' },
      today: TODAY,
      windowDays: 7,
      towns,
      venues,
      onApply: jest.fn(),
    };
    await render(<MatchFilterSheet {...p} />);
    await fireEvent.press(screen.getByTestId('find-match-filter-next-format'));
    return p;
  }

  it('lists cities under «Cities» and venues under «Venues», after «All places»', async () => {
    await toPlaces(['Nicosia', 'Paralimni'], [{ id: 'v1', name: 'Kamares', city: 'Larnaca' }]);
    expect(within(screen.getByTestId('find-match-places-cities')).getByText('Cities')).toBeTruthy();
    expect(within(screen.getByTestId('find-match-places-venues')).getByText('Venues')).toBeTruthy();
    const keys = (screen.getByTestId('find-match-places').props.data as { key: string }[]).map((r) => r.key);
    expect(keys).toEqual(['all', 'h:cities', 'town:Nicosia', 'town:Paralimni', 'h:venues', 'venue:v1']);
  });

  it('a heading is not a choice; the picked place is announced as selected under its heading', async () => {
    const p = await toPlaces(['Nicosia'], [{ id: 'v1', name: 'Kamares', city: 'Larnaca' }]);
    expect(screen.getByTestId('find-match-places-cities').props.accessibilityRole).toBe('header');
    expect(screen.getByTestId('find-match-places-cities').props.onPress).toBeUndefined();
    await fireEvent.press(screen.getByTestId('find-match-place-town:Nicosia'));
    expect(screen.getByTestId('find-match-place-town:Nicosia').props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));
    expect(screen.getByTestId('find-match-place-venue:v1').props.accessibilityState).toEqual(expect.objectContaining({ checked: false }));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-places'));
    await fireEvent.press(screen.getByTestId('find-match-filter-next-days'));
    await fireEvent.press(screen.getByTestId('find-match-filter-see-results'));
    // The server still gets its own city name.
    expect(p.onApply).toHaveBeenCalledWith(expect.objectContaining({ place: { kind: 'town', town: 'Nicosia' } }));
  });

  it('shows a heading only when its group has places', async () => {
    await toPlaces([], [{ id: 'v1', name: 'Kamares', city: 'Larnaca' }]);
    expect(screen.queryByTestId('find-match-places-cities')).toBeNull();
    expect(screen.getByTestId('find-match-places-venues')).toBeTruthy();
    await screen.unmount();
    await toPlaces(['Limassol'], []);
    expect(screen.getByTestId('find-match-places-cities')).toBeTruthy();
    expect(screen.queryByTestId('find-match-places-venues')).toBeNull();
  });
});

describe('FindMatchView', () => {
  const filters: MatchFilters = { ...emptyFilters(), format: '5-a-side', place: { kind: 'town', town: 'Limassol' } };

  function props(over: Partial<FindMatchViewProps> = {}): FindMatchViewProps {
    return {
      today: TODAY,
      windowDays: 7,
      towns: ['Limassol'],
      venues: [],
      recents: [],
      filters,
      results: { status: 'ready', data: groupByDay([playersCard, oppositionCard], TODAY) },
      refreshing: false,
      onRefresh: jest.fn(),
      onRetry: jest.fn(),
      onApplyFilters: jest.fn(),
      onPickPlace: jest.fn(),
      onRequestVenue: jest.fn(async () => {}),
      onOpenCard: jest.fn(),
      onOpenPlayer: jest.fn(),
      onOpenTeam: jest.fn(),
      onStartMatch: jest.fn(),
      onFindOpponent: jest.fn(),
      onBrowseTeams: jest.fn(),
      ...over,
    };
  }

  it('S20C: Find me an opponent and Browse teams sit under the filters (image 05), with or without filters', async () => {
    for (const over of [{}, { filters: null }]) {
      const p = props(over);
      await render(<FindMatchView {...p} />);
      await fireEvent.press(screen.getByTestId('find-match-find-opponent'));
      await fireEvent.press(screen.getByTestId('find-match-browse-teams'));
      expect(p.onFindOpponent).toHaveBeenCalledTimes(1);
      expect(p.onBrowseTeams).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Find me an opponent')).toBeTruthy();
      expect(screen.getByText('Browse teams')).toBeTruthy();
      await screen.unmount();
    }
  });

  // Bug hunt 22: green beside black read as a selected tab. They open other
  // screens, so they are two equal buttons, neither selected (my call).
  it('the two are equal buttons: same look, role button, neither selected', async () => {
    await render(<FindMatchView {...props()} />);
    const opponent = screen.getByTestId('find-match-find-opponent');
    const teams = screen.getByTestId('find-match-browse-teams');
    for (const b of [opponent, teams]) {
      expect(b.props.accessibilityRole).toBe('button');
      expect(b.props.accessibilityState?.selected).toBeUndefined();
    }
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    const look = (el: typeof opponent) => {
      const { backgroundColor, borderColor, borderWidth, minHeight } = StyleSheet.flatten(el.props.style) ?? {};
      return { backgroundColor, borderColor, borderWidth, minHeight };
    };
    expect(look(opponent)).toEqual(look(teams));
  });

  // Bug hunt 22: «No filters yet» read like an error although games were open.
  it('with no filters chosen: the open games show at once under the placeholder chip', async () => {
    await render(<FindMatchView {...props({ filters: null })} />);
    expect(screen.queryByText('No filters yet')).toBeNull();
    expect(screen.queryByTestId('find-match-no-filters')).toBeNull();
    expect(screen.queryByTestId('find-match-set-filters')).toBeNull();
    expect(screen.getByTestId('find-match-card-p1')).toBeTruthy();
    expect(screen.getByText('Format | Places | Dates and times')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('find-match-filters'));
    expect(screen.getByText('Which format?')).toBeTruthy();
  });

  it('with no filters chosen and nothing open: one line and "Change filters"', async () => {
    await render(<FindMatchView {...props({ filters: null, results: { status: 'ready', data: [] } })} />);
    expect(screen.getByText('No open games')).toBeTruthy();
    expect(screen.queryByText('No filters yet')).toBeNull();
  });

  it('shows skeletons while loading', async () => {
    await render(<FindMatchView {...props({ results: { status: 'loading' } })} />);
    expect(screen.getByTestId('find-match-skeleton')).toBeTruthy();
  });

  it('shows one line and "Try again" on an error', async () => {
    const p = props({ results: { status: 'error', message: 'Couldn’t load games. Try again.' } });
    await render(<FindMatchView {...p} />);
    expect(screen.getByText('Couldn’t load games. Try again.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(p.onRetry).toHaveBeenCalled();
  });

  it('shows one line and one button when nothing is open', async () => {
    await render(<FindMatchView {...props({ results: { status: 'ready', data: [] } })} />);
    expect(screen.getByText('No open games')).toBeTruthy();
    await fireEvent.press(screen.getByText('Change filters'));
    expect(screen.getByText('Which format?')).toBeTruthy();
  });

  it('groups the games by day under the filter chip; a card opens it', async () => {
    const p = props();
    await render(<FindMatchView {...p} />);
    expect(screen.getByText('5-a-side | Limassol | Dates and times')).toBeTruthy();
    expect(screen.getByText('FRIDAY 27 NOV')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('find-match-card-p2'));
    expect(p.onOpenCard).toHaveBeenCalledWith(oppositionCard);
  });

  it('"Start a match" and the search field', async () => {
    const p = props();
    await render(<FindMatchView {...p} />);
    await fireEvent.press(screen.getByTestId('find-match-start'));
    expect(p.onStartMatch).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('find-match-search'));
    expect(screen.getByText('Where do you want to play?')).toBeTruthy();
  });

  it('picking a place from the search sets it', async () => {
    const p = props();
    await render(<FindMatchView {...p} />);
    await fireEvent.press(screen.getByTestId('find-match-search'));
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'Lim');
    await fireEvent.press(screen.getByTestId('book-where-town-Limassol'));
    await waitFor(() => expect(p.onPickPlace).toHaveBeenCalledWith({ kind: 'town', town: 'Limassol' }));
  });
});
