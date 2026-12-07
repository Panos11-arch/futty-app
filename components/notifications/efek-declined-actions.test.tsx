// E1 decision 9: on a declined EFEK team invite, Resend (a new invite to the
// same player; the server decides if he still can be) and Invite someone else.
// A normal team's decline keeps no buttons, as today.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { EfekDeclinedActions, efekDeclineOf } from '@/components/notifications/efek-declined-actions';
import { hasInviteActions } from '@/components/notifications/invite-actions';
import { withTheme } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import type { AppNotification } from '@/lib/notifications';

const mockInvite = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/match/efek-api', () => ({
  ...jest.requireActual('@/lib/match/efek-api'),
  inviteToEfekTeam: (...a: unknown[]) => mockInvite(...a),
}));

const declined = (data: Record<string, unknown>): AppNotification => ({
  id: 'n1',
  type: 'team_invite_declined',
  title: 'Invite declined',
  body: 'Andreas declined your invite to Soton FC.',
  data,
  read_at: null,
  created_at: '2026-12-06T18:00:00Z',
});
const efek = declined({ teamId: 'team-1', profileId: 'p1', tournamentId: 't1' });

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
});

it('only an EFEK team’s decline has the buttons', () => {
  expect(efekDeclineOf(efek)).toEqual({ teamId: 'team-1', profileId: 'p1' });
  expect(efekDeclineOf(declined({ teamId: 'team-1', profileId: 'p1' }))).toBeNull();
  expect(efekDeclineOf({ ...efek, type: 'team_invite' })).toBeNull();
  expect(hasInviteActions(efek)).toBe(true);
  expect(hasInviteActions(declined({ teamId: 'team-1', profileId: 'p1' }))).toBe(false);
});

it('Resend invites the same player again, once', async () => {
  mockInvite.mockResolvedValue({ ok: true });
  await render(withTheme(<EfekDeclinedActions notification={efek} />));
  await act(async () => await fireEvent.press(screen.getByTestId('notifications-efek-resend-n1')));
  expect(mockInvite).toHaveBeenCalledWith('team-1', 'p1');
  expect(screen.getByText('Invite sent.')).toBeTruthy();
  expect(screen.getByTestId('notifications-efek-resend-n1').props.accessibilityState).toMatchObject({ disabled: true });
});

it('a refused Resend says why in one line', async () => {
  mockInvite.mockResolvedValue({ error: 'already_in_efek_team' });
  await render(withTheme(<EfekDeclinedActions notification={efek} />));
  await act(async () => await fireEvent.press(screen.getByTestId('notifications-efek-resend-n1')));
  expect(screen.getByText('You’re already in an EFEK team.')).toBeTruthy();
});

it('Invite someone else opens Invite players for the team', async () => {
  await render(withTheme(<EfekDeclinedActions notification={efek} />));
  await fireEvent.press(screen.getByTestId('notifications-efek-invite-n1'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/efek/invite', params: { teamId: 'team-1' } });
});

it('in Greek', async () => {
  await i18n.changeLanguage('el');
  await render(withTheme(<EfekDeclinedActions notification={efek} />));
  expect(screen.getByText('Ξανά αποστολή')).toBeTruthy();
});
