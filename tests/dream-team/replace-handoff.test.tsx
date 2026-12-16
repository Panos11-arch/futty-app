// iOS can't present a sheet while another sheet's Modal is still up, so
// Replace in a footballer's sheet opens the search only once that sheet has
// gone (onDismissed). Same launch blocker as Tina's photo button (1.0.0 (14)).
import { fireEvent, render, screen } from '@testing-library/react-native';

import DreamTeamEditScreen from '@/app/dream-team/edit/[format]';
import type { DreamTeam, Footballer } from '@/lib/dream-teams';

jest.mock('@/components/ui/sheet', () => jest.requireActual('../sheet-stub').sheetStub());
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ format: '5' }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), tap: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
const valdes: Footballer = {
  id: 'Q9001',
  name: 'Víctor Valdés',
  nationality: 'Spain',
  position: 'GK',
  birthYear: 1980,
  activeFrom: 2000,
  activeTo: 2015,
  shirtColours: [],
};
const mockTeam: DreamTeam = {
  ownerId: 'me',
  ownerName: 'Ann Lee',
  ownerUsername: 'ann',
  mine: true,
  canShareLink: true,
  format: 5,
  formation: '1-2-1',
  updatedAt: null,
  players: [{ ...valdes, slot: 'S1' }],
};
jest.mock('@/lib/use-dream-team', () => ({ useDreamTeam: () => ({ status: 'ready', team: mockTeam, reload: jest.fn() }) }));
jest.mock('@/lib/dream-teams', () => ({
  ...jest.requireActual('@/lib/dream-teams'),
  saveDreamTeam: jest.fn(),
  fetchAutofill: jest.fn(),
  searchFootballers: jest.fn(async () => ({ data: [], error: null })),
}));

async function openValdes() {
  await render(<DreamTeamEditScreen />);
  await fireEvent(screen.getByTestId('dream-team-board'), 'layout', { nativeEvent: { layout: { width: 320, height: 0 } } });
  await fireEvent.press(screen.getByTestId('dream-team-slot-S1'));
}

it('Replace: the search opens only once the footballer sheet has gone', async () => {
  await openValdes();
  await fireEvent.press(screen.getByTestId('dream-team-replace'));
  expect(screen.queryByTestId('sheet-open:Víctor Valdés')).toBeNull();
  expect(screen.queryByTestId('sheet-open:Pick a Goalkeeper')).toBeNull();
  await fireEvent.press(screen.getByTestId('sheet-dismissed:Víctor Valdés'));
  expect(screen.getByTestId('sheet-open:Pick a Goalkeeper')).toBeTruthy();
});

it('closing the footballer sheet opens nothing', async () => {
  await openValdes();
  await fireEvent.press(screen.getByTestId('sheet-close:Víctor Valdés'));
  await fireEvent.press(screen.getByTestId('sheet-dismissed:Víctor Valdés'));
  expect(screen.queryByText('Pick a Goalkeeper')).toBeNull();
});
