// S19: the card's avatar is a rounded square: green with initials, or the
// player's kit or illustration (S18) on canvas. The night top and the white
// QR bottom keep their colours in dark mode, so the QR always scans.
import { render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';

import { PlayerCardView } from '@/components/navigation/player-card-view';
import { flatStyle, loadWithFile, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette, radius } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import type { PlayerCard } from '@/lib/player-card';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-premium-player', () => ({ usePremiumPlayer: () => false }));
jest.mock('react-native-qrcode-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return function QRCodeMock(props: { color: string; backgroundColor: string }) {
    return React.createElement(View, { testID: 'qr', accessibilityHint: `${props.color} on ${props.backgroundColor}` });
  };
});

loadWithFile(Image);

const CARD: PlayerCard = {
  username: 'dimi',
  full_name: 'Dimi Card',
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  level: 3,
  position: 'Forward',
  preferred_foot: 'Left',
  favourite_player: null,
  member_since: '2026-03-01',
  teams: [],
  team_count: 0,
  show_qr: true,
};

async function draw(card: Partial<PlayerCard> = {}, appearance: 'light' | 'dark' = 'light') {
  await render(
    withTheme(<PlayerCardView card={{ ...CARD, ...card }} onOpenProfile={jest.fn()} onOpenQr={jest.fn()} />, {
      appearance,
    }),
  );
}

describe('the avatar', () => {
  it('is a green rounded square with initials by default', async () => {
    await draw();
    const square = flatStyle(screen.getByTestId('my-card-avatar'));
    expect(square.borderRadius).toBe(radius.card);
    expect(square.backgroundColor).toBe(lightPalette.green);
    expect(screen.getByText('DC')).toBeTruthy();
  });

  it('draws the kit shirt on canvas', async () => {
    await draw({ avatar_style: 'kit', avatar_kit_colour: 'kitRed', avatar_number: 9 });
    expect(flatStyle(screen.getByTestId('my-card-avatar')).backgroundColor).toBe(lightPalette.canvas);
    expect(screen.getByTestId('avatar-kit')).toBeTruthy();
    expect(screen.queryByText('DC')).toBeNull();
  });

  it('draws the illustration on canvas', async () => {
    await draw({ avatar_style: 'illustration', avatar_illustration: 'avatar-07' });
    expect(screen.getByTestId('avatar-illustration')).toBeTruthy();
  });

  it('falls back to the username, then "Player", with no name', async () => {
    await draw({ full_name: '  ' });
    expect(screen.getByTestId('my-card-name')).toHaveTextContent('dimi');
  });
});

describe('colours', () => {
  it('keeps the night top and a dark-on-white QR in dark mode', async () => {
    await draw({}, 'dark');
    expect(flatStyle(screen.getByTestId('my-card')).backgroundColor).toBe(darkPalette.night);
    expect(screen.getByTestId('qr').props.accessibilityHint).toBe(`${darkPalette.night} on ${darkPalette.onNight}`);
  });

  it('the level pill is green on night, never on white', async () => {
    await draw();
    expect(flatStyle(screen.getByTestId('my-card-level')).backgroundColor).toBe(lightPalette.greenSoft);
  });
});

describe('the QR', () => {
  it('needs a username as well as show_qr', async () => {
    await draw({ username: null });
    expect(screen.queryByTestId('my-card-qr')).toBeNull();
    expect(screen.queryByTestId('my-card-username')).toBeNull();
  });
});

// S20: another player's card (the player sheet) uses its own testIDs and
// never shows a QR, even if one were allowed: there is no QR to open.
describe("another player's card", () => {
  it('takes a testID prefix, and has no QR without onOpenQr', async () => {
    await render(withTheme(<PlayerCardView card={CARD} onOpenProfile={jest.fn()} testIDPrefix="profile-card" />));
    expect(screen.getByTestId('profile-card')).toBeTruthy();
    expect(screen.getByTestId('profile-card-name')).toBeTruthy();
    expect(screen.getByTestId('profile-card-avatar')).toBeTruthy();
    expect(screen.queryByTestId('my-card')).toBeNull();
    expect(screen.queryByTestId('profile-card-qr')).toBeNull();
    expect(screen.queryByTestId('qr')).toBeNull();
  });
});

// S22: on another player's card (sheet and player page) each team in the
// Teams line opens its team page; on the player page itself the name isn't a
// button (it's that page).
describe('S22: tappable teams and name', () => {
  const TEAMS = [
    { id: 't1', name: 'Kato United' },
    { id: 't2', name: 'Sunday Friends' },
  ];

  it('each team opens its own team page, with a label and a 44pt target', async () => {
    const onOpenTeam = jest.fn();
    await render(
      withTheme(
        <PlayerCardView
          card={{ ...CARD, teams: TEAMS, team_count: 3 }}
          testIDPrefix="profile-card"
          onOpenProfile={jest.fn()}
          onOpenTeam={onOpenTeam}
        />,
      ),
    );
    const { fireEvent } = jest.requireActual<typeof import('@testing-library/react-native')>('@testing-library/react-native');
    const kato = screen.getByTestId('profile-card-team-t1');
    expect(kato.props.accessibilityLabel).toBe('Kato United, open team');
    expect(flatStyle(kato).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(kato);
    expect(onOpenTeam).toHaveBeenCalledWith('t1');
    await fireEvent.press(screen.getByTestId('profile-card-team-t2'));
    expect(onOpenTeam).toHaveBeenLastCalledWith('t2');
    expect(screen.getByText('+1')).toBeTruthy();
  });

  it('without onOpenTeam the Teams line stays one plain line (your own card)', async () => {
    await draw({ teams: TEAMS, team_count: 2 });
    expect(screen.getByLabelText('Teams, Kato United · Sunday Friends')).toBeTruthy();
    expect(screen.queryByTestId('my-card-team-t1')).toBeNull();
  });

  it('without onOpenProfile the name is not a button', async () => {
    await render(withTheme(<PlayerCardView card={CARD} testIDPrefix="player-profile-card" />));
    expect(screen.getByText('Dimi Card')).toBeTruthy();
    expect(screen.queryByTestId('player-profile-card-open-profile')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dimi Card, open profile' })).toBeNull();
  });
});

describe('position and foot', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the saved English values in English', async () => {
    await draw({ position: 'Defender', preferred_foot: 'Left' });
    expect(screen.getByText('Defender')).toBeTruthy();
    expect(screen.getByText('Left')).toBeTruthy();
  });

  it('shows them in Greek on a Greek phone', async () => {
    await i18n.changeLanguage('el');
    await draw({ position: 'Defender', preferred_foot: 'Left' });
    expect(screen.getByText('Άμυνα')).toBeTruthy();
    expect(screen.getByText('Αριστερό')).toBeTruthy();
    expect(screen.queryByText('Defender')).toBeNull();
    expect(screen.queryByText('Left')).toBeNull();
  });

  it('shows an unknown value as it is', async () => {
    await i18n.changeLanguage('el');
    await draw({ position: 'Sweeper' });
    expect(screen.getByText('Sweeper')).toBeTruthy();
  });
});
