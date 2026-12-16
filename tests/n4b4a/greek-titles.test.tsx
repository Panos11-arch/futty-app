// N4b-4a: the words the remaining screens of this step own themselves, on a
// Greek phone: Book a pitch's title, its View map / View list button and the
// location banners; Find a match's title; Find opponent's title and its
// "Stop looking?" question; Save a search's title. Their views are stand-ins
// here: tests/n4b4a/greek-screens.test.tsx renders them in Greek. English is
// pinned by tests/booking, tests/squads and tests/opponent.
import { act, render, screen } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import BookScreen from '@/app/book';
import FindOpponentScreen from '@/app/find-opponent';
import SaveSearchScreen from '@/app/saved-search';
import FindMatchScreen from '@/app/squads';
import type { BookSearchViewProps } from '@/components/booking/book-search-view';
import { i18n } from '@/lib/i18n';
import { englishLeft } from '@/tests/n4b2/english-left';

const mockTitles: string[] = [];
const mockHeader: { right?: () => React.ReactElement } = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    Stack: {
      Screen: ({ options }: { options: { title?: string; headerRight?: () => React.ReactElement } }) => {
        if (options.title) mockTitles.push(options.title);
        if (options.headerRight) mockHeader.right = options.headerRight;
        return null;
      },
    },
    useLocalSearchParams: () => ({}),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
let mockView: BookSearchViewProps | null = null;
jest.mock('@/components/booking/book-search-view', () => ({
  BookSearchView: (p: BookSearchViewProps) => {
    mockView = p;
    return null;
  },
}));
jest.mock('@/components/booking/find-match/find-match-view', () => ({ FindMatchView: () => null }));
let mockStop: (() => void) | null = null;
jest.mock('@/components/match/opponent/find-opponent-view', () => ({
  FindOpponentView: (p: { onStop: () => void }) => {
    mockStop = p.onStop;
    return null;
  },
}));
jest.mock('@/components/booking/saved-search-form', () => ({ SavedSearchForm: () => null }));
jest.mock('@/components/community/new-team-sheet', () => ({ NewTeamSheet: () => null }));
jest.mock('@/components/futty-ai/ask-ai-button', () => ({ AskAiButton: () => null }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string) =>
      Promise.resolve(
        name === 'booking_search_options'
          ? { data: { today: '2026-12-09', window_days: 7, is_premium: false, six_on_five_available: false, game_lengths: [60], default_game_length: 60 }, error: null }
          : { data: [], error: null },
      ),
    from: () => ({ insert: () => Promise.resolve({ error: null }) }),
    storage: { from: () => ({ createSignedUrls: () => Promise.resolve({ data: [] }) }) },
  },
}));
jest.mock('@/lib/use-owed', () => ({ useDebtBlock: () => ({ message: null }) }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/use-venues', () => ({
  useVenues: () => ({ status: 'ready', venues: [{ id: 'v1', name: 'Arena', city: 'Limassol' }], cities: [] }),
  fetchBookVenues: () => Promise.resolve([{ id: 'v1', name: 'Arena', city: 'Limassol' }]),
  fetchComingSoonVenues: () => Promise.resolve([]),
}));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/saved-searches', () => ({
  ...jest.requireActual('@/lib/saved-searches'),
  fetchSearchPlaces: () => Promise.resolve([{ city: 'Limassol', areas: [] }]),
}));
jest.mock('@/lib/match/opponent', () => ({
  ...jest.requireActual('@/lib/match/opponent'),
  fetchEligibleOpponentBookings: () => Promise.resolve([]),
  fetchOpponentRequestStatus: () => Promise.resolve(null),
}));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

beforeEach(async () => {
  mockTitles.length = 0;
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe('the screens’ own words in Greek', () => {
  it('Book a pitch: the title, View map and View list, and the location banners', async () => {
    await render(<BookScreen />);
    expect(mockTitles).toContain('Αναζήτηση');
    await render(mockHeader.right!());
    expect(screen.getByText('Δες χάρτη')).toBeTruthy();
    expect(screen.getByLabelText('Δες χάρτη')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await render(<BookScreen />);
    await act(async () => mockView!.onViewChange?.('map'));
    await render(mockHeader.right!());
    expect(screen.getByText('Δες λίστα')).toBeTruthy();
  });

  it('Find a match, Find opponent and Save a search: their titles', async () => {
    await render(<FindMatchScreen />);
    expect(mockTitles).toContain('Αγώνες');
    await render(<FindOpponentScreen />);
    expect(mockTitles).toContain('Βρες αντίπαλο');
    await render(<SaveSearchScreen />);
    expect(mockTitles).toContain('Αποθήκευσε την αναζήτηση');
  });

  it('Find opponent: Stop looking?, with Cancel and Stop', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(<FindOpponentScreen />);
    await act(async () => mockStop?.());
    const [title, , buttons] = alert.mock.calls[0] as [string, string | undefined, AlertButton[]];
    expect(title).toBe('Σταματάς την αναζήτηση;');
    expect(buttons.map((b) => b.text)).toEqual(['Άκυρο', 'Σταμάτα']);
    alert.mockRestore();
  });
});
