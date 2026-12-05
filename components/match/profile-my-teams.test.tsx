import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { ProfileMyTeams } from '@/components/match/profile-my-teams';
import { flatStyle } from '@/components/ui/test-utils';
import { colors } from '@/constants/futty-theme';
import type { MyTeam } from '@/lib/use-my-teams';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

// R4e: New team opens Community's New team sheet. A stand-in shows whether it
// is open and hands back a created team.
jest.mock('@/components/community/new-team-sheet', () => {
  const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    NewTeamSheet: ({ visible, onCreated, onClose }: { visible: boolean; onCreated?: (id: string) => void; onClose: () => void }) =>
      visible ? (
        <Pressable
          testID="new-team-sheet"
          onPress={() => {
            onClose();
            onCreated?.('tm-new');
          }}>
          <Text>New team sheet</Text>
        </Pressable>
      ) : null,
  };
});

const team = (id: string, name: string, role: string, city: string | null): MyTeam =>
  ({ team: { id, name, city }, role }) as MyTeam;

beforeEach(() => (router.push as jest.Mock).mockReset());

describe('ProfileMyTeams', () => {
  it('lists each team with the role and area, and opens the team page', async () => {
    await render(
      <ProfileMyTeams
        state={{ status: 'ready', teams: [team('t1', 'Kato United', 'captain', 'Limassol'), team('t2', 'Sunday Friends', 'player', null)] }}
        onRetry={jest.fn()}
      />,
    );
    expect(screen.getByText('My teams')).toBeTruthy();
    expect(screen.getByText('Captain')).toBeTruthy();
    expect(screen.getByText('Limassol')).toBeTruthy();
    expect(screen.getByText('Player')).toBeTruthy();
    expect(screen.getByLabelText('Kato United, Captain · Limassol')).toBeTruthy();
    expect(flatStyle(screen.getByText('Captain')).color).toBe(colors.green);
    await fireEvent.press(screen.getAllByTestId('profile-team-row')[1]);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't2' } });
  });

  it('New team opens the New team sheet, not the Leagues page; a new team reloads My teams', async () => {
    const onRetry = jest.fn();
    await render(<ProfileMyTeams state={{ status: 'ready', teams: [team('t1', 'Kato', 'captain', null)] }} onRetry={onRetry} />);
    expect(screen.queryByTestId('new-team-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('profile-new-team'));
    expect(screen.getByTestId('new-team-sheet')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('new-team-sheet'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('new-team-sheet')).toBeNull();
    // Profile stays where it is: the team shows in the reloaded list.
    expect(router.push).not.toHaveBeenCalled();
  });

  it('no team: one line and one button, which opens the New team sheet', async () => {
    const onRetry = jest.fn();
    await render(<ProfileMyTeams state={{ status: 'ready', teams: [] }} onRetry={onRetry} />);
    expect(screen.getByText('No team yet')).toBeTruthy();
    expect(screen.getAllByTestId('profile-new-team')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('profile-new-team'));
    expect(screen.getByTestId('new-team-sheet')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalledWith('/leagues');
    await fireEvent.press(screen.getByTestId('new-team-sheet'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('loading shows a skeleton; an error offers Try again', async () => {
    const onRetry = jest.fn();
    await render(<ProfileMyTeams state={{ status: 'loading' }} onRetry={onRetry} />);
    expect(screen.getByTestId('profile-teams-skeleton')).toBeTruthy();
    await render(<ProfileMyTeams state={{ status: 'error', message: 'x' }} onRetry={onRetry} />);
    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });
});
