// G1: Home's Futty Games section.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { colors, darkPalette, lightPalette } from '@/constants/futty-theme';
import { DuoCard } from '@/components/games/duo-card';

import { FuttyGamesSection } from './futty-games-section';

let mockState: Record<string, unknown>;
const mockReload = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-games', () => ({ useGamesHub: () => ({ ...mockState, reload: mockReload }) }));

const game = {
  id: 'guess_player',
  title: 'Guess the player',
  subtitle: 'Five clues, one footballer',
  available: true,
  status: 'play',
  livesLeft: 3,
};
const ready = (over: Record<string, unknown> = {}, games: unknown[] = [game]) => ({
  status: 'ready',
  today: { streak: 0, livesPerDay: 3, games, ...over },
  yesterday: [],
});

beforeEach(() => {
  jest.clearAllMocks();
  mockState = ready();
});

it('shows a skeleton while loading', async () => {
  mockState = { status: 'loading' };
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.getByTestId('home-futty-games-skeleton')).toBeTruthy();
});

it('an error: one line and Try again', async () => {
  mockState = { status: 'error', message: 'x' };
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.getByText('Could not load Futty Games.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Try again'));
  expect(mockReload).toHaveBeenCalled();
});

it('hidden with no game today', async () => {
  mockState = ready({}, [{ ...game, available: false }]);
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.queryByTestId('home-futty-games')).toBeNull();
});

it('today’s games; Play opens the game, See all the hub', async () => {
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.getByText('Futty Games')).toBeTruthy();
  expect(screen.getByText('Guess the player')).toBeTruthy();
  expect(screen.queryByTestId('home-futty-games-streak')).toBeNull();
  await fireEvent.press(screen.getByTestId('games-play-guess_player'));
  expect(router.push).toHaveBeenLastCalledWith('/games/guess-the-player');
  await fireEvent.press(screen.getByText('See all'));
  expect(router.push).toHaveBeenLastCalledWith('/games');
});

it('Play is a green circle (image 04)', async () => {
  await render(<FuttyGamesSection refreshSignal={0} />);
  const play = screen.getByTestId('games-play-guess_player');
  expect(flatStyle(play)).toMatchObject({ width: 44, height: 44, backgroundColor: colors.green });
  expect(play.props.accessibilityLabel).toBe('Play Guess the player');
});

it('shows the streak once there is one', async () => {
  mockState = ready({ streak: 4 });
  await render(<FuttyGamesSection refreshSignal={0} />);
  expect(screen.getByText('Streak 4 days')).toBeTruthy();
});

it('reloads on pull to refresh', async () => {
  const { rerender } = await render(<FuttyGamesSection refreshSignal={0} />);
  await rerender(<FuttyGamesSection refreshSignal={1} />);
  expect(mockReload).toHaveBeenCalled();
});

// Games and Rankings fixes (Panos, 1 December): the hub's Grid for two card, on Home too.
describe('Grid for two', () => {
  it('the same card as the hub, with its own testIDs, after the games', async () => {
    await render(<FuttyGamesSection refreshSignal={0} />);
    expect(screen.getByTestId('home-futty-games-duo-card')).toBeTruthy();
    expect(screen.getByText('Grid for two')).toBeTruthy();
    expect(screen.queryByTestId('games-duo-card')).toBeNull();
    expect(screen.queryByTestId('games-duo-friend')).toBeNull();
    expect(screen.queryByTestId('games-duo-bot')).toBeNull();
  });

  it.each([
    ['friend', 'Play a friend'],
    ['bot', 'Play the bot'],
  ])('%s: "%s" opens the Grid for two in that mode', async (mode, label) => {
    await render(<FuttyGamesSection refreshSignal={0} />);
    expect(screen.getByText(label)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`home-futty-games-duo-${mode}`));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/games/grid-duo', params: { mode } });
  });

  it.each([
    ['loading', { status: 'loading' }],
    ['an error', { status: 'error', message: 'x' }],
    ['no game today', ready({}, [{ ...game, available: false }])],
  ])('not shown with %s', async (_name, state) => {
    mockState = state;
    await render(<FuttyGamesSection refreshSignal={0} />);
    expect(screen.queryByTestId('home-futty-games-duo-card')).toBeNull();
  });

  it('the hub keeps its testIDs', async () => {
    await render(<DuoCard testID="games-duo" />);
    expect(screen.getByTestId('games-duo-card')).toBeTruthy();
    expect(screen.getByTestId('games-duo-friend')).toBeTruthy();
    expect(screen.getByTestId('games-duo-bot')).toBeTruthy();
  });
});

// Home polish (Panos, 11 December; spec 15 section 0.2.1): the section in
// teamOfWeek: a circle on the header and a teamOfWeek hairline on each card.
// The hub keeps its plain cards.
describe('Home Futty Games: teamOfWeek colour (Home polish, 11 December)', () => {
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a teamOfWeek circle on the header and teamOfWeek hairlines', async (appearance, palette) => {
    await render(withTheme(<FuttyGamesSection refreshSignal={0} />, { appearance }));
    const hidden = { includeHiddenElements: true };
    expect(flatStyle(screen.getByTestId('section-header-icon', hidden)).backgroundColor).toBe(palette.featureTeamOfWeekSoft);
    expect(screen.getByTestId('icon-lightbulb.fill', hidden)).toBeTruthy();
    for (const id of ['games-card-guess_player', 'home-futty-games-duo-card']) {
      expect(flatStyle(screen.getByTestId(id))).toMatchObject({
        backgroundColor: palette.surface,
        borderColor: palette.featureTeamOfWeekLine,
      });
    }
  });

  it('the hub’s Grid for two keeps the plain border', async () => {
    await render(withTheme(<DuoCard testID="games-duo" />));
    expect(flatStyle(screen.getByTestId('games-duo-card')).borderColor).toBe(lightPalette.border);
  });
});
