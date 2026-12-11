// 9A Futty Night (spec 15 section 0.2.1) on Events: a La Rouleta card's icon
// is in the events colour, a tournament's icon and its "Tournament" label in
// the leagues colour, each on its Soft. The other facts stay grey and the
// cards stay neutral. Light and dark.
import { render, screen, within } from '@testing-library/react-native';

import EventsScreen from '@/app/events';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The icon as a plain view that keeps its name and colour.
jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color: string }) => <View testID={`icon-${name}`} {...({ color } as object)} />,
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('@/lib/match/tournament-api', () => ({
  ...jest.requireActual('@/lib/match/tournament-api'),
  listTournaments: () =>
    Promise.resolve({
      tournaments: [
        {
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
        },
      ],
      error: null,
    }),
}));
jest.mock('@/lib/events', () => ({
  ...jest.requireActual('@/lib/events'),
  listOpenLaRouletas: () =>
    Promise.resolve({
      rows: [
        {
          booking_id: 'r1',
          venue_id: 'v9',
          venue_name: 'Olympia Pitches',
          day: '2026-12-19',
          start_time: '18:00:00',
          format: '5-a-side',
          team_cents: 6000,
          teams: 2,
          signups_close_at: '2026-12-18T16:00:00Z',
        },
      ],
      error: null,
    }),
}));

describe.each([
  ['light', lightPalette],
  ['dark', darkPalette],
] as const)('%s', (appearance, palette) => {
  it('a tournament is leagues: its trophy and its "Tournament" label', async () => {
    await render(withTheme(<EventsScreen />, { appearance }));
    const card = await screen.findByTestId('events-card-t1');
    const trophy = within(card).getByTestId('icon-trophy.fill', { includeHiddenElements: true });
    expect(trophy.props.color).toBe(palette.featureLeagues);
    expect(flatStyle(trophy.parent!).backgroundColor).toBe(palette.featureLeaguesSoft);
    const pills = screen.getAllByTestId('events-fact-t1');
    const type = pills.find((p) => p.props.accessibilityLabel === 'Tournament')!;
    expect(flatStyle(type).backgroundColor).toBe(palette.featureLeaguesSoft);
    expect(flatStyle(within(type).getByText('Tournament')).color).toBe(palette.featureLeagues);
    // Every other fact stays a grey pill.
    for (const pill of pills.filter((p) => p !== type)) expect(flatStyle(pill).backgroundColor).toBe(palette.fill);
    // The card itself stays neutral.
    expect(flatStyle(card).backgroundColor).not.toBe(palette.featureLeaguesSoft);
  });

  it('a La Rouleta is events: its icon', async () => {
    await render(withTheme(<EventsScreen />, { appearance }));
    const card = await screen.findByTestId('events-card-r1');
    const ball = within(card).getByTestId('icon-soccerball', { includeHiddenElements: true });
    expect(ball.props.color).toBe(palette.featureEvents);
    expect(flatStyle(ball.parent!).backgroundColor).toBe(palette.featureEventsSoft);
    for (const pill of screen.getAllByTestId('events-fact-r1')) expect(flatStyle(pill).backgroundColor).toBe(palette.fill);
  });

  it('no green on a card: that is for the main action', async () => {
    await render(withTheme(<EventsScreen />, { appearance }));
    for (const id of ['events-card-t1', 'events-card-r1']) {
      const card = await screen.findByTestId(id);
      for (const name of ['icon-trophy.fill', 'icon-soccerball']) {
        for (const icon of within(card).queryAllByTestId(name, { includeHiddenElements: true })) {
          expect(icon.props.color).not.toBe(palette.green);
        }
      }
    }
  });
});
