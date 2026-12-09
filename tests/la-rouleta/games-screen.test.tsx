// P4b: the La Rouleta page (app/la-rouleta-games.tsx): loading, error, no
// games, cancelled; the rounds with the live one, the finals ("Waiting for
// scores" until filled, then the teams and the shootout), the table with the
// viewer's team filled and announced; taps; Greek; 100% and 200%, light and
// dark, with no name, time or score cut.
import { fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import LaRouletaGamesScreen from '@/app/la-rouleta-games';
import { i18n } from '@/lib/i18n';
import type { LaRouletaGames } from '@/lib/match/la-rouleta-games';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { filled, KICKOFF, waiting } from './fixtures';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    Stack: { Screen: () => null },
    useLocalSearchParams: () => (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams ?? {},
    useFocusEffect: (effect: () => void) => {
      mockFocus = effect;
      useEffect(effect, [effect]);
    },
  };
});

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; rouleta: LaRouletaGames | null };
let mockState: State = { status: 'loading' };
const mockReload = jest.fn();
jest.mock('@/lib/match/use-la-rouleta-games', () => ({
  useLaRouletaGames: (id: string | undefined) => (id ? { ...mockState, reload: mockReload } : { status: 'loading', reload: mockReload }),
}));

const ready = (rouleta: LaRouletaGames | null): State => ({ status: 'ready', rouleta });
const minutes = (m: number) => KICKOFF + m * 60000;

let nowSpy: jest.SpyInstance;
beforeEach(() => {
  (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { bookingId: 'b-rl' };
  mockState = { status: 'loading' };
  mockReload.mockReset();
  (router.push as jest.Mock).mockReset();
  nowSpy = jest.spyOn(Date, 'now').mockReturnValue(minutes(43));
});
afterEach(() => nowSpy.mockRestore());

const render = () => show(<LaRouletaGamesScreen />, 'light', 1, 1);

describe('La Rouleta page: states', () => {
  it('loading', async () => {
    await render();
    expect(screen.getByTestId('la-rouleta-skeleton')).toBeTruthy();
  });

  it('an error, with Try again', async () => {
    mockState = { status: 'error', message: 'not_found' };
    await render();
    expect(screen.getByText('Couldn’t load the games.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('no booking id: the error, nothing to retry', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = {};
    await render();
    expect(screen.getByText('Couldn’t load the games.')).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
  });

  it('not confirmed yet: no games', async () => {
    mockState = ready({ ...waiting(), status: 'open', games: [], table: [] });
    await render();
    expect(screen.getByTestId('la-rouleta-no-games')).toHaveTextContent('No games yet');
  });

  it('cancelled', async () => {
    mockState = ready({ ...waiting(), status: 'cancelled' });
    await render();
    expect(screen.getByTestId('la-rouleta-cancelled')).toHaveTextContent('La Rouleta cancelled');
  });

  it('coming back reloads it', async () => {
    mockState = ready(waiting());
    await render();
    expect(mockReload).not.toHaveBeenCalled();
    mockFocus?.();
    expect(mockReload).toHaveBeenCalledTimes(1);
  });
});

describe('La Rouleta page: the games', () => {
  it('the hero: venue, one fact per pill, and the live round', async () => {
    mockState = ready(waiting());
    await render();
    expect(screen.getByTestId('la-rouleta-venue')).toHaveTextContent('Test Park');
    expect([0, 1, 2, 3].map((i) => screen.getByTestId(`la-rouleta-facts-${i}`).props.accessibilityLabel)).toEqual([
      'Sat 12 Dec',
      '18:00',
      'North',
      'South',
    ]);
    expect(screen.getByTestId('la-rouleta-live-pill')).toHaveTextContent('Live');
    expect(screen.getByTestId('la-rouleta-live-round')).toHaveTextContent('Round 2');
  });

  it('each round: time, where it is now, two games by pitch', async () => {
    mockState = ready(waiting());
    await render();
    expect(screen.getByTestId('la-rouleta-round-1-time')).toHaveTextContent('18:00');
    expect(screen.getByTestId('la-rouleta-round-1-done')).toHaveTextContent('FT');
    expect(screen.getByTestId('la-rouleta-round-2-live')).toHaveTextContent('14’');
    expect(screen.getByTestId('la-rouleta-round-3-next')).toHaveTextContent('Next');
    // Round 1: 2:1 confirmed; 0:0 entered by one captain, not confirmed yet.
    expect(screen.getByTestId('la-rouleta-game-1-score')).toHaveTextContent('2 : 1');
    expect(screen.getByTestId('la-rouleta-game-2-score')).toHaveTextContent('0 : 0');
    expect(within(screen.getByTestId('la-rouleta-game-2-card')).getByText('Not confirmed yet')).toBeTruthy();
    expect(within(screen.getByTestId('la-rouleta-game-1-card')).queryByText('Not confirmed yet')).toBeNull();
    // No score yet: the kick-off time.
    expect(screen.getByTestId('la-rouleta-game-5-score')).toHaveTextContent('19:00');
    expect(within(screen.getByTestId('la-rouleta-game-3-card')).getByText('North')).toBeTruthy();
    expect(within(screen.getByTestId('la-rouleta-game-4-card')).getByText('South')).toBeTruthy();
    expect(screen.getByLabelText('North, Lions 2, Sharks 1. Open the match')).toBeTruthy();
  });

  it('a game opens its match', async () => {
    mockState = ready(waiting());
    await render();
    await fireEvent.press(screen.getByTestId('la-rouleta-game-3'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/match/[id]', params: { id: 'match-3' } });
  });

  it('the finals wait for scores, with the places', async () => {
    mockState = ready(waiting());
    await render();
    expect(screen.getByTestId('la-rouleta-waiting')).toHaveTextContent('Waiting for scores');
    expect(screen.getByTestId('la-rouleta-game-7-home')).toHaveTextContent('1st');
    expect(screen.getByTestId('la-rouleta-game-7-away')).toHaveTextContent('2nd');
    expect(screen.getByTestId('la-rouleta-game-8-home')).toHaveTextContent('3rd');
    expect(screen.getByTestId('la-rouleta-game-8-away')).toHaveTextContent('4th');
    expect(within(screen.getByTestId('la-rouleta-game-7-card')).getByText('Final')).toBeTruthy();
    expect(within(screen.getByTestId('la-rouleta-game-8-card')).getByText('Third place')).toBeTruthy();
    expect(within(screen.getByTestId('la-rouleta-game-7-card')).getAllByText('19:30')).toHaveLength(2);
    // Nothing to open yet.
    expect(screen.getByTestId('la-rouleta-game-7').props.accessibilityRole).toBeUndefined();
  });

  it('the finals filled: the teams, and the shootout', async () => {
    mockState = ready(filled());
    nowSpy.mockReturnValue(minutes(121));
    await render();
    expect(screen.queryByTestId('la-rouleta-waiting')).toBeNull();
    expect(screen.getByTestId('la-rouleta-game-7-home')).toHaveTextContent('Lions');
    expect(screen.getByTestId('la-rouleta-game-7-away')).toHaveTextContent('Comets');
    expect(screen.getByTestId('la-rouleta-game-7-score')).toHaveTextContent('1 : 1');
    expect(screen.getByTestId('la-rouleta-game-7-pens')).toHaveTextContent('AP 3 : 2');
    expect(screen.queryByTestId('la-rouleta-live')).toBeNull();
    expect(screen.getByTestId('la-rouleta-finals-done')).toHaveTextContent('FT');
  });

  it('the table: P, W, D, GD, Pts; the viewer\'s team filled and announced', async () => {
    mockState = ready(waiting());
    await render();
    const table = screen.getByTestId('la-rouleta-table');
    expect(within(table).getByText('Table')).toBeTruthy();
    // The heading row is hidden from VoiceOver: each row reads its own cells.
    for (const head of ['P', 'W', 'D', 'GD', 'Pts']) expect(within(table).getByText(head, { includeHiddenElements: true })).toBeTruthy();
    const mine = screen.getByTestId('la-rouleta-table-row-mine');
    expect(mine.props.accessibilityState).toEqual({ selected: true });
    expect(mine.props.accessibilityLabel).toBe('1, Lions, played 1, won 1, drawn 0, goal difference +1, points 3');
    expect(screen.getAllByTestId('la-rouleta-table-row')).toHaveLength(3);
    expect(screen.getAllByTestId('la-rouleta-table-row')[0].props.accessibilityState).toEqual({ selected: false });
  });

  it('the finals live: the hero says Final', async () => {
    mockState = ready(filled());
    nowSpy.mockReturnValue(minutes(95));
    await render();
    expect(screen.getByTestId('la-rouleta-live-round')).toHaveTextContent('Final');
    expect(screen.getByTestId('la-rouleta-finals-live')).toHaveTextContent('6’');
  });
});

describe('La Rouleta page: Greek', () => {
  afterEach(() => i18n.changeLanguage('en'));

  it('every new word in Greek', async () => {
    await i18n.changeLanguage('el');
    mockState = ready(waiting());
    await render();
    expect(screen.getByTestId('la-rouleta-live-pill')).toHaveTextContent('Ζωντανά');
    expect(screen.getByTestId('la-rouleta-live-round')).toHaveTextContent('Γύρος 2');
    expect(screen.getByTestId('la-rouleta-round-3-next')).toHaveTextContent('Επόμενος');
    expect(screen.getByTestId('la-rouleta-waiting')).toHaveTextContent('Αναμονή για τα σκορ');
    expect(screen.getByTestId('la-rouleta-game-7-home')).toHaveTextContent('1η');
    expect(within(screen.getByTestId('la-rouleta-game-8-card')).getByText('Μικρός τελικός')).toBeTruthy();
    expect(within(screen.getByTestId('la-rouleta-game-2-card')).getByText('Δεν έχει επιβεβαιωθεί ακόμα')).toBeTruthy();
    expect(within(screen.getByTestId('la-rouleta-table')).getByText('Βαθμολογία')).toBeTruthy();
    expect(within(screen.getByTestId('la-rouleta-table')).getByText('ΔΤ', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('La Rouleta page: text size and colours', () => {
  it.each(CASES)('%s, %s: names, times and scores are never cut', async (scheme, _label, slider, phone) => {
    mockState = ready(filled());
    await show(<LaRouletaGamesScreen />, scheme, slider, phone);
    for (const text of ['Lions', 'Comets', 'Falcons', 'Sharks', 'Test Park', '2 : 1', '1 : 1', 'AP 3 : 2', '19:00']) {
      expectNotCut(text);
    }
    const large = slider * phone > 1.2;
    // From 120% the table scrolls sideways instead of cutting names.
    expect(screen.queryByTestId('la-rouleta-table-scroll') !== null).toBe(large);
  });
});
