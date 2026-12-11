// S10B: Events ("Join an event" on Home; Playtomic 06). Search, then the chips
// Format, Day and Type; cards with date | time, name, Tournament, format,
// teams "9/16", venue and "€12 per player", all from the server. A card opens
// the tournament page. Loading, empty, error and pull to refresh.
// La Rouleta (10 December): the public La Rouletas from la_rouleta_open_list
// are mixed in by date, found by the Type filter, and open the join page.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { router } from 'expo-router';

import EventsScreen from '@/app/events';
import { flatStyle } from '@/components/ui/test-utils';
import { lightPalette } from '@/constants/futty-theme';
import type { TournamentHeader } from '@/lib/match/tournament-api';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
const mockList = jest.fn();
jest.mock('@/lib/match/tournament-api', () => ({
  ...jest.requireActual('@/lib/match/tournament-api'),
  listTournaments: () => mockList(),
}));
const mockRouletas = jest.fn();
jest.mock('@/lib/events', () => ({
  ...jest.requireActual('@/lib/events'),
  listOpenLaRouletas: () => mockRouletas(),
}));

const rouleta = (over: Record<string, unknown> = {}) => ({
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

const header = (over: Partial<TournamentHeader & { firstKickoffAt: string | null }> = {}) => ({
  id: 't1',
  name: 'Nuevo Campo Cup',
  area: 'Limassol',
  country: 'CY',
  format: '5-a-side',
  status: 'registration',
  comingSoon: false,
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
const paphos = header({ id: 't2', name: 'Paphos Sevens', format: '7-a-side', venueName: 'Paphos Arena', area: 'Paphos',
  startDate: '2026-12-20', endDate: '2026-12-20', firstKickoffAt: null, teamsCount: 4 });

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  mockList.mockReset();
  mockList.mockResolvedValue({ tournaments: [header(), paphos], error: null });
  mockRouletas.mockReset();
  mockRouletas.mockResolvedValue({ rows: [], error: null });
});

async function openScreen() {
  await render(<EventsScreen />);
}

describe('Events', () => {
  it('skeletons while loading', async () => {
    mockList.mockReturnValue(new Promise(() => undefined));
    await openScreen();
    expect(screen.getByTestId('events-loading')).toBeTruthy();
  });

  it('each card: date, time, name, Tournament, format, teams, venue and price, one fact per pill', async () => {
    await openScreen();
    const card = await screen.findByTestId('events-card-t1');
    expect(screen.getAllByTestId('events-fact-t1').map((p) => p.props.accessibilityLabel)).toEqual([
      'Sun 6 Dec',
      '10:00',
      'Tournament',
      '5-a-side',
      '9/16',
      'Nuevo Campo',
      '€12 per player',
    ]);
    expect(within(card).getByText('Nuevo Campo Cup')).toBeTruthy();
    expect(within(card).getByText('Tournament')).toBeTruthy();
    expect(within(card).getByText('5-a-side')).toBeTruthy();
    expect(within(card).getByText('9/16')).toBeTruthy();
    expect(within(card).getByText('Nuevo Campo')).toBeTruthy();
    expect(within(card).getByText('€12 per player')).toBeTruthy();
  });

  it('no pill joins two facts', async () => {
    await openScreen();
    await screen.findByTestId('events-card-t1');
    for (const pill of [...screen.getAllByTestId('events-fact-t1'), ...screen.getAllByTestId('events-fact-t2')]) {
      expect(pill.props.accessibilityLabel).not.toMatch(/·|\|/);
    }
  });

  it('Join shows while sign-up is open, says which event, and opens the same page as the card', async () => {
    mockList.mockResolvedValue({
      tournaments: [header({ signUp: 'open' }), header({ id: 't3', name: 'Closed Cup', signUp: 'closed' }), paphos],
      error: null,
    });
    await openScreen();
    const join = await screen.findByTestId('events-join-t1');
    expect(join.props.accessibilityLabel).toBe('Join Nuevo Campo Cup');
    expect(within(join).getByText('Join')).toBeTruthy();
    await fireEvent.press(join);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/tournament/[id]', params: { id: 't1' } });
    jest.mocked(router.push).mockClear();
    await fireEvent.press(screen.getByTestId('events-card-t1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/tournament/[id]', params: { id: 't1' } });
    // Sign-up closed: no Join.
    expect(screen.queryByTestId('events-join-t3')).toBeNull();
  });

  it('at 200% text Join moves under the facts and the name is never cut', async () => {
    mockList.mockResolvedValue({ tournaments: [header({ signUp: 'open', name: 'The Very Long Nuevo Campo Winter Cup' })], error: null });
    const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
    await render(
      <TestThemeProvider settings={{ textScale: 2 }}>
        <EventsScreen />
      </TestThemeProvider>,
    );
    const below = await screen.findByTestId('events-below-t1');
    expect(within(below).getByTestId('events-join-t1')).toBeTruthy();
    const name = screen.getByText('The Very Long Nuevo Campo Winter Cup');
    expect(name.props.numberOfLines).toBeUndefined();
  });

  it('no Join before sign-up opens or once the groups start', async () => {
    mockList.mockResolvedValue({
      tournaments: [
        header({ status: 'coming_soon', comingSoon: true, signUp: 'not_open' }),
        header({ id: 't4', name: 'Running Cup', status: 'groups' }),
      ],
      error: null,
    });
    await openScreen();
    await screen.findByTestId('events-card-t1');
    expect(screen.queryByTestId('events-join-t1')).toBeNull();
    expect(screen.queryByTestId('events-join-t4')).toBeNull();
  });

  it('a card opens the tournament page', async () => {
    await openScreen();
    await fireEvent.press(await screen.findByTestId('events-card-t2'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/tournament/[id]', params: { id: 't2' } });
  });

  it('keyboard: Search closes it; dragging the list closes it; a card tapped with it up opens at once', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    await openScreen();
    await screen.findByTestId('events-card-t1');
    const search = screen.getByTestId('events-search');
    expect(search.props.returnKeyType).toBe('search');
    expect(search.props.submitBehavior).toBe('blurAndSubmit');
    await fireEvent(search, 'submitEditing');
    expect(dismiss).toHaveBeenCalled();
    const list = screen.getByTestId('events-list');
    expect(list.props.keyboardDismissMode).toBe('on-drag');
    expect(list.props.keyboardShouldPersistTaps).toBe('handled');
    expect(list.props.automaticallyAdjustKeyboardInsets).toBe(true);
    await fireEvent.changeText(search, 'paphos');
    await fireEvent.press(screen.getByTestId('events-card-t2'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/tournament/[id]', params: { id: 't2' } });
    dismiss.mockRestore();
  });

  it('search narrows the list', async () => {
    await openScreen();
    await screen.findByTestId('events-card-t1');
    await fireEvent.changeText(screen.getByTestId('events-search'), 'paphos');
    expect(screen.queryByTestId('events-card-t1')).toBeNull();
    expect(screen.getByTestId('events-card-t2')).toBeTruthy();
  });

  it('the Format chip narrows it too, and clears', async () => {
    await openScreen();
    await screen.findByTestId('events-card-t1');
    await fireEvent.press(screen.getByTestId('events-chip-format'));
    await fireEvent.press(screen.getByTestId('events-format-7-a-side'));
    expect(screen.queryByTestId('events-card-t1')).toBeNull();
    expect(screen.getByTestId('events-chip-format')).toHaveTextContent('7-a-side');
    await fireEvent.press(screen.getByTestId('events-chip-format'));
    await fireEvent.press(screen.getByTestId('events-format-any'));
    expect(screen.getByTestId('events-card-t1')).toBeTruthy();
  });

  it('the Day and Type chips are there', async () => {
    await openScreen();
    await screen.findByTestId('events-card-t1');
    expect(screen.getByTestId('events-chip-day')).toBeTruthy();
    expect(screen.getByTestId('events-chip-type')).toBeTruthy();
  });

  it('nothing matches: one line and one button that clears the filters', async () => {
    await openScreen();
    await screen.findByTestId('events-card-t1');
    await fireEvent.changeText(screen.getByTestId('events-search'), 'zzz');
    expect(screen.getByText('No events found')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('events-clear'));
    expect(screen.getByTestId('events-card-t1')).toBeTruthy();
  });

  it('no events at all: one line', async () => {
    mockList.mockResolvedValue({ tournaments: [], error: null });
    await openScreen();
    expect(await screen.findByText('No events yet')).toBeTruthy();
    // The events colour: the icon on its Soft circle.
    expect(flatStyle(screen.getByTestId('empty-state-icon')).backgroundColor).toBe(lightPalette.featureEventsSoft);
  });

  it('an error: one line and Try again', async () => {
    mockList.mockResolvedValueOnce({ tournaments: [], error: { message: 'offline' } });
    await openScreen();
    expect(await screen.findByText('Couldn’t load events.')).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(await screen.findByTestId('events-card-t1')).toBeTruthy();
  });

  it('pull to refresh loads it again', async () => {
    await openScreen();
    await screen.findByTestId('events-card-t1');
    const list = screen.getByTestId('events-list');
    await act(async () => {
      await list.props.onRefresh();
    });
    expect(mockList).toHaveBeenCalledTimes(2);
  });
  describe('La Rouleta', () => {
    beforeEach(() => {
      jest.useFakeTimers({ now: new Date('2026-12-10T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
      mockRouletas.mockResolvedValue({ rows: [rouleta()], error: null });
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('a public La Rouleta: its facts, one per pill, mixed in by date', async () => {
      await openScreen();
      const card = await screen.findByTestId('events-card-r1');
      expect(within(card).getByText('La Rouleta')).toBeTruthy();
      expect(screen.getAllByTestId('events-fact-r1').map((p) => p.props.accessibilityLabel)).toEqual([
        'Sat 19 Dec',
        '18:00',
        '5-a-side',
        '2/4 teams',
        'Olympia Pitches',
        '€60.00 per team',
        'Sign-ups close Fri 18 Dec, 18:00',
      ]);
      // 6 Dec (t1), 19 Dec (the La Rouleta), 20 Dec (t2).
      const list = screen.getByTestId('events-list');
      expect(list.props.data.map((e: { id: string }) => e.id)).toEqual(['t1', 'r1', 't2']);
    });

    it('Type: La Rouleta finds it and hides the tournaments; Tournament hides it', async () => {
      await openScreen();
      await screen.findByTestId('events-card-r1');
      await fireEvent.press(screen.getByTestId('events-chip-type'));
      await fireEvent.press(screen.getByTestId('events-type-la-rouleta'));
      expect(screen.getByTestId('events-card-r1')).toBeTruthy();
      expect(screen.queryByTestId('events-card-t1')).toBeNull();
      const chip = screen.getByTestId('events-chip-type');
      expect(chip).toHaveTextContent('La Rouleta');
      expect(chip.props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
      await fireEvent.press(chip);
      await fireEvent.press(screen.getByTestId('events-type-tournament'));
      expect(screen.queryByTestId('events-card-r1')).toBeNull();
      expect(screen.getByTestId('events-card-t1')).toBeTruthy();
    });

    it('the card and Join open the La Rouleta join page', async () => {
      await openScreen();
      await fireEvent.press(await screen.findByTestId('events-card-r1'));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/la-rouleta-join', params: { bookingId: 'r1' } });
      jest.mocked(router.push).mockClear();
      await fireEvent.press(screen.getByTestId('events-join-r1'));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/la-rouleta-join', params: { bookingId: 'r1' } });
    });

    it('a full one, or one whose sign-ups have closed, is not listed', async () => {
      mockRouletas.mockResolvedValue({
        rows: [rouleta({ booking_id: 'full', teams: 4 }), rouleta({ booking_id: 'closed', signups_close_at: '2026-12-10T09:00:00Z' })],
        error: null,
      });
      await openScreen();
      await screen.findByTestId('events-card-t1');
      expect(screen.queryByTestId('events-card-full')).toBeNull();
      expect(screen.queryByTestId('events-card-closed')).toBeNull();
    });

    it('search finds it by venue; the Day chip by its day', async () => {
      await openScreen();
      await screen.findByTestId('events-card-r1');
      await fireEvent.changeText(screen.getByTestId('events-search'), 'olympia');
      expect(screen.getByTestId('events-card-r1')).toBeTruthy();
      expect(screen.queryByTestId('events-card-t1')).toBeNull();
      await fireEvent.changeText(screen.getByTestId('events-search'), '');
      await fireEvent.press(screen.getByTestId('events-chip-day'));
      await fireEvent.press(screen.getByTestId('events-day-2026-12-19'));
      expect(screen.getByTestId('events-card-r1')).toBeTruthy();
      expect(screen.queryByTestId('events-card-t1')).toBeNull();
    });

    it('the La Rouleta list failing: the error line, and Try again loads both', async () => {
      mockRouletas.mockResolvedValueOnce({ rows: [], error: 'offline' });
      await openScreen();
      expect(await screen.findByText('Couldn’t load events.')).toBeTruthy();
      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      });
      expect(await screen.findByTestId('events-card-r1')).toBeTruthy();
    });

    it('at 200% text: Join under the facts; no fact cut', async () => {
      const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
      await render(
        <TestThemeProvider settings={{ textScale: 2 }}>
          <EventsScreen />
        </TestThemeProvider>,
      );
      const below = await screen.findByTestId('events-below-r1');
      expect(within(below).getByTestId('events-join-r1')).toBeTruthy();
      for (const pill of screen.getAllByTestId('events-fact-r1')) expect(pill.props.accessibilityLabel).not.toMatch(/…/);
    });
  });
});
