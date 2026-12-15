import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ProfileSeasonCard } from '@/components/match/profile-season-card';
import { colors } from '@/constants/futty-theme';
import type { ProfileSeason } from '@/lib/match/profile-summary-api';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The phone at 100% (React Native's own mock says 200%): two columns at large
// text are tested in tests/profile/profile-200.test.tsx (bug hunt 15 Dec, bug 21).
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../../tests/r4c/scale')>('../../tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const season: ProfileSeason = {
  formats: ['5-a-side', '7-a-side'],
  games: 24,
  wins: 14,
  goals: 19,
  assists: 11,
  motm: 4,
  avgRating: 7.3,
  totw: 3,
  showedUpPct: 92,
};

describe('ProfileSeasonCard', () => {
  it('shows the eight tiles in image 19 order, Showed up last', async () => {
    await render(
      <ProfileSeasonCard state={{ status: 'ready', season }} format={null} formats={season.formats} onFormat={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getByText('This season')).toBeTruthy();
    expect(screen.getByTestId('profile-season-tile-games')).toHaveTextContent('24Games');
    expect(screen.getByTestId('profile-season-tile-rating')).toHaveTextContent('7.3Avg rating');
    expect(screen.getByTestId('profile-season-tile-totw')).toHaveTextContent('3TOTW');
    expect(screen.getByTestId('profile-season-tile-showedUp')).toHaveTextContent('92%Showed up');
    const keys = screen.getAllByTestId(/^profile-season-tile-/).map((t) => t.props.testID.replace('profile-season-tile-', ''));
    expect(keys).toEqual(['games', 'goals', 'assists', 'rating', 'wins', 'motm', 'totw', 'showedUp']);
    expect(screen.getByTestId('profile-season-format')).toHaveTextContent('All formats');
  });

  it('every label is the same readable size: the first row (Games, Goals, Assists, Avg rating) as Wins, MOTM, TOTW', async () => {
    await render(
      <ProfileSeasonCard state={{ status: 'ready', season }} format={null} formats={season.formats} onFormat={jest.fn()} onRetry={jest.fn()} />,
    );
    const labels = ['Games', 'Goals', 'Assists', 'Avg rating', 'Wins', 'MOTM', 'TOTW', 'Showed up'].map((l) => screen.getByText(l));
    const wins = StyleSheet.flatten(screen.getByText('Wins').props.style);
    for (const label of labels) {
      // Nothing shrinks one label on its own: a long one wraps instead.
      expect(label.props.adjustsFontSizeToFit).toBeFalsy();
      expect(label.props.minimumFontScale).toBeUndefined();
      expect(label.props.numberOfLines).toBe(2);
      const style = StyleSheet.flatten(label.props.style);
      expect(style.fontSize).toBe(wins.fontSize);
      expect(style.lineHeight).toBe(wins.lineHeight);
      expect(style.textAlign).toBe('center');
    }
  });

  it('rings sit in four equal columns, whatever their labels', async () => {
    await render(
      <ProfileSeasonCard state={{ status: 'ready', season }} format={null} formats={season.formats} onFormat={jest.fn()} onRetry={jest.fn()} />,
    );
    const rings = screen.getAllByTestId('stat-ring-circle').map((r) => StyleSheet.flatten(r.props.style));
    expect(rings).toHaveLength(8);
    expect(rings.every((r) => r.width === 64 && r.height === 64)).toBe(true);
    const cells = screen.getAllByTestId('profile-season-cell').map((c) => StyleSheet.flatten(c.props.style).width);
    expect(cells).toEqual(Array(8).fill('25%'));
  });

  it('Showed up is "–" until 3 games count', async () => {
    await render(
      <ProfileSeasonCard state={{ status: 'ready', season: { ...season, showedUpPct: null } }} format={null} formats={season.formats} onFormat={jest.fn()} onRetry={jest.fn()} />,
    );
    const ring = screen.getByTestId('profile-season-tile-showedUp');
    expect(ring).toHaveTextContent('–Showed up');
    // No data yet: the neutral ring.
    const circles = screen.getAllByTestId('stat-ring-circle').map((r) => StyleSheet.flatten(r.props.style).borderColor);
    expect(circles[7]).toBe(colors.border);
    expect(circles.slice(4, 7)).toEqual([colors.green, colors.ratingTop, colors.info]);
  });

  it('picks a format from the sheet, and back to all', async () => {
    const onFormat = jest.fn();
    const { rerender } = await render(
      <ProfileSeasonCard state={{ status: 'ready', season }} format={null} formats={season.formats} onFormat={onFormat} onRetry={jest.fn()} />,
    );
    await fireEvent.press(screen.getByTestId('profile-season-format'));
    await fireEvent.press(screen.getByTestId('profile-season-format-7-a-side'));
    expect(onFormat).toHaveBeenCalledWith('7-a-side');

    await rerender(
      <ProfileSeasonCard state={{ status: 'ready', season }} format="7-a-side" formats={season.formats} onFormat={onFormat} onRetry={jest.fn()} />,
    );
    expect(screen.getByTestId('profile-season-format')).toHaveTextContent('7-a-side');
    await fireEvent.press(screen.getByTestId('profile-season-format'));
    await fireEvent.press(screen.getByTestId('profile-season-format-all'));
    expect(onFormat).toHaveBeenLastCalledWith(null);
  });

  it('no formats played: no picker, zero tiles and a dash for the rating', async () => {
    const empty = { ...season, formats: [], games: 0, wins: 0, goals: 0, assists: 0, motm: 0, avgRating: null, totw: 0 };
    await render(
      <ProfileSeasonCard state={{ status: 'ready', season: empty }} format={null} formats={[]} onFormat={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.queryByTestId('profile-season-format')).toBeNull();
    expect(screen.getByTestId('profile-season-tile-rating')).toHaveTextContent('–Avg rating');
  });

  it('loading shows skeletons; an error offers Try again', async () => {
    const onRetry = jest.fn();
    await render(<ProfileSeasonCard state={{ status: 'loading' }} format={null} formats={[]} onFormat={jest.fn()} onRetry={onRetry} />);
    expect(screen.getByTestId('profile-season-skeleton')).toBeTruthy();
    await render(
      <ProfileSeasonCard state={{ status: 'error', message: 'x' }} format={null} formats={[]} onFormat={jest.fn()} onRetry={onRetry} />,
    );
    expect(screen.getByText('This season couldn’t load.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });
});
