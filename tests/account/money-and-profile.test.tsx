// R6: All transactions became Payments (its redirect and list are tested in
// components/booking/booking-payments-view.test.tsx and payments-view.test.tsx).
import './mocks';

import { render, screen } from '@testing-library/react-native';

import { ProfileCard } from '@/app/(tabs)/profile';

let mockRpcResult: { data: unknown; error: { message: string } | null } | null;
const mockRpc = jest.fn();
const mockSignOut = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => {
      mockRpc(...args);
      return mockRpcResult ? Promise.resolve(mockRpcResult) : new Promise(() => {});
    },
  },
}));
jest.mock('@/lib/use-venues', () => ({
  useVenues: () => ({ status: 'ready', venues: [{ id: 'v1', name: 'Arena' }], cities: [], reload: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { email: 'ann@example.com' }, signOut: mockSignOut }) }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'loading', reload: jest.fn() }) }));
let mockLevel: Record<string, unknown> = { status: 'loading' };
jest.mock('@/lib/match/use-levels', () => ({
  STARTING_LEVEL_ROUTE: '/starting-level',
  usePlayerLevel: () => ({ ...mockLevel, reload: jest.fn() }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockRpcResult = null;
});

const profile = {
  id: 'me',
  full_name: 'Ann Lee',
  username: 'ann',
  position: 'Striker',
  xp: 120,
  played: 10,
  won: 4,
  goals: 7,
  is_premium: false,
  role: 'player',
};

describe('ProfileCard (player profiles)', () => {
  it("another player's card (player profiles): the level, no XP, no offer to set it", async () => {
    mockLevel = {
      status: 'ready',
      level: { level: 4.2, provisional: false, reliabilityPct: 40, competitiveMatches: 8, source: 'questionnaire' },
    };
    const view = await render(<ProfileCard profile={profile as never} editable={false} />);
    expect(screen.getByTestId('player-level-value')).toHaveTextContent('4.2');
    expect(screen.queryByText('Provisional')).toBeNull();
    expect(screen.getByText('Reliability 40%')).toBeTruthy();
    expect(screen.queryByText(/XP|tier/)).toBeNull();

    mockLevel = { status: 'ready', level: null };
    await view.rerender(<ProfileCard profile={profile as never} editable={false} />);
    expect(screen.getByText('No level yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set your starting level' })).toBeNull();
  });

  it("A12: another player's card shows their kit but can't be edited", async () => {
    mockLevel = { status: 'ready', level: null };
    const other = { ...profile, avatar_style: 'kit', avatar_kit_colour: 'kitBlack', avatar_number: 5 };
    await render(<ProfileCard profile={other as never} editable={false} />);
    expect(screen.getByLabelText('Ann Lee, shirt 5')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit avatar' })).toBeNull();
  });
});
