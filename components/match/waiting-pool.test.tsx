// S22: each team in a league's waiting pool opens its team page.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { WaitingPool } from '@/components/match/league-sections';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
let mockPool: Record<string, unknown> = { status: 'ready', rows: [] };
jest.mock('@/lib/use-league-teams', () => ({ useLeagueTeams: () => mockPool }));

it('each waiting team opens its team page', async () => {
  mockPool = {
    status: 'ready',
    rows: [
      { team_id: 't1', team_name: 'Kato United' },
      { team_id: 't2', team_name: 'Paphos 5' },
    ],
  };
  await render(<WaitingPool hubId="h1" />);
  expect(screen.getByText('Waiting pool')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('waiting-pool-team-t2'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't2' } });
  expect(screen.getByRole('button', { name: 'Kato United, open team' })).toBeTruthy();
});

it('no teams waiting: nothing', async () => {
  mockPool = { status: 'ready', rows: [] };
  const view = await render(<WaitingPool hubId="h1" />);
  expect(view.toJSON()).toBeNull();
});
