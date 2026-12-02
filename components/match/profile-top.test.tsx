import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { ProfileTop, type ProfileTopProps } from '@/components/match/profile-top';
import { flatStyle } from '@/components/ui/test-utils';
import { colors } from '@/constants/futty-theme';
import type { PlayerLevel } from '@/lib/match/levels';
import type { Profile } from '@/lib/use-profile';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const profile = (over: Partial<Profile> = {}) =>
  ({
    id: 'me',
    full_name: 'Panos Alepis',
    username: 'panos',
    city: 'Limassol',
    position: 'Midfielder',
    preferred_foot: 'Right',
    ...over,
  }) as Profile;

const level = (over: Partial<PlayerLevel> = {}): PlayerLevel => ({
  level: 6.4,
  provisional: false,
  reliabilityPct: 60,
  competitiveMatches: 12,
  source: 'questionnaire',
  ...over,
});

function props(over: Partial<ProfileTopProps> = {}): ProfileTopProps {
  return {
    profile: profile(),
    summary: {
      status: 'ready',
      summary: { followers: 128, following: 96, level: 6.4, provisional: false, levelChangeMonth: 0.2 },
    },
    level: { status: 'ready', level: level() },
    canShare: true,
    onShare: jest.fn(),
    onMyCard: jest.fn(),
    ...over,
  };
}

beforeEach(() => (router.push as jest.Mock).mockReset());

describe('ProfileTop', () => {
  it('is a night panel with the hero radius and the same padding all round (no second top inset)', async () => {
    await render(<ProfileTop {...props()} />);
    const style = flatStyle(screen.getByTestId('profile-top'));
    expect(style).toMatchObject({ backgroundColor: colors.night, borderRadius: 28, padding: 24 });
    expect(style.paddingTop).toBeUndefined();
    expect(style.marginTop).toBeUndefined();
  });

  it('shows the name, subtitle, follow line and level with this month’s change', async () => {
    await render(<ProfileTop {...props()} />);
    expect(screen.getByTestId('profile-name')).toHaveTextContent('Panos Alepis');
    for (const fact of ['@panos', 'Limassol', 'Midfielder', 'Right foot', '128 followers', '96 following']) {
      expect(screen.getByText(fact)).toBeTruthy();
    }
    expect(screen.getByTestId('player-level-value')).toHaveTextContent('Level 6.4');
    expect(screen.getByTestId('player-level-change')).toHaveTextContent('of 10.0 · ▲0.2 this month');
    expect(screen.queryByTestId('profile-add-area')).toBeNull();
    expect(screen.queryByTestId('set-starting-level')).toBeNull();
  });

  it('asks for an area when there is none', async () => {
    await render(<ProfileTop {...props({ profile: profile({ city: null }) })} />);
    expect(screen.queryByText('Limassol')).toBeNull();
    await fireEvent.press(screen.getByTestId('profile-add-area'));
    expect(router.push).toHaveBeenCalledWith('/edit-profile');
  });

  it('every button goes to the right place', async () => {
    const p = props();
    await render(<ProfileTop {...p} />);
    await fireEvent.press(screen.getByTestId('profile-edit-avatar'));
    expect(router.push).toHaveBeenLastCalledWith('/edit-avatar');
    await fireEvent.press(screen.getByTestId('profile-edit'));
    expect(router.push).toHaveBeenLastCalledWith('/edit-profile');
    // The header's menu opens Account (Panos, 2 December): no Settings link here.
    expect(screen.queryByTestId('profile-settings')).toBeNull();
    expect(screen.queryByText('Settings')).toBeNull();
    await fireEvent.press(screen.getByTestId('profile-my-card'));
    expect(p.onMyCard).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('profile-share'));
    expect(p.onShare).toHaveBeenCalled();
  });

  it('hides Share when the card has no QR (a minor, or no username)', async () => {
    await render(<ProfileTop {...props({ canShare: false })} />);
    expect(screen.queryByTestId('profile-share')).toBeNull();
    expect(screen.queryByTestId('profile-settings')).toBeNull();
  });

  it('a provisional level is tagged, and no change shows only the scale', async () => {
    await render(
      <ProfileTop
        {...props({
          level: { status: 'ready', level: level({ provisional: true }) },
          summary: {
            status: 'ready',
            summary: { followers: 1, following: 0, level: 6.4, provisional: true, levelChangeMonth: null },
          },
        })}
      />,
    );
    expect(screen.getByTestId('player-level-provisional')).toBeTruthy();
    expect(screen.getByTestId('player-level-change')).toHaveTextContent(/^of 10\.0$/);
    expect(screen.getByText('1 follower')).toBeTruthy();
    expect(screen.getByText('0 following')).toBeTruthy();
  });

  it('no level yet offers the starting questions', async () => {
    await render(<ProfileTop {...props({ level: { status: 'ready', level: null } })} />);
    expect(screen.getByText('No level yet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('set-starting-level'));
    expect(router.push).toHaveBeenCalledWith('/starting-level');
  });

  it('shows skeletons while loading and leaves out what failed', async () => {
    await render(<ProfileTop {...props({ level: { status: 'loading' }, summary: { status: 'loading' } })} />);
    expect(screen.getByTestId('player-level-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('profile-follow-line')).toBeNull();
    await render(
      <ProfileTop {...props({ level: { status: 'error', message: 'x' }, summary: { status: 'error', message: 'x' } })} />,
    );
    expect(screen.queryByTestId('player-level')).toBeNull();
    expect(screen.queryByTestId('profile-follow-line')).toBeNull();
    expect(screen.getByTestId('profile-my-card')).toBeTruthy();
  });
});
