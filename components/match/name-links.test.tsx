// S22 (tappable everywhere): a team name opens the team page; a player name
// opens the profile sheet (or the player page outside a sheet host). No id
// (a guest, a pickup side such as Bibs / Non-bibs, a former player) is plain
// text, never a button.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { PlayerNameLink, TeamNameLink } from '@/components/match/name-links';
import { flatStyle, withTheme } from '@/components/ui/test-utils';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

beforeEach(() => mockPush.mockReset());

describe('TeamNameLink', () => {
  it('opens the team page, with a label and a 44pt target', async () => {
    await render(withTheme(<TeamNameLink teamId="t1" name="Kato United" testID="x-team" />));
    const link = screen.getByRole('button', { name: 'Kato United, open team' });
    expect(link.props.testID).toBe('x-team');
    expect(flatStyle(link).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(link);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't1' } });
  });

  it.each(['Bibs', 'Non-bibs'])('%s (no team id) is plain text', async (name) => {
    await render(withTheme(<TeamNameLink teamId={null} name={name} testID="x-team" />));
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('x-team')).toBeNull();
  });
});

describe('PlayerNameLink', () => {
  it('opens the player (the page, with no sheet host here)', async () => {
    await render(withTheme(<PlayerNameLink profileId="p1" name="Panos" testID="x-player" />));
    const link = screen.getByRole('button', { name: 'Panos, open profile' });
    expect(flatStyle(link).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(link);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p1' } });
  });

  it.each([
    ['a guest', null, 'Guest Name'],
    ['a former player', 'p9', 'Former player'],
  ])('%s is plain text', async (_, id, name) => {
    await render(withTheme(<PlayerNameLink profileId={id} name={name} testID="x-player" />));
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
