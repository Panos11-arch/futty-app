import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { WherePicker } from '@/components/booking/book-search/where-picker';
import { DISABLED_OPACITY } from '@/components/ui/foundation';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
}));
// The icon as a Text carrying its colour, so a test can read which token it uses (9D).
jest.mock('@/components/ui/icon-symbol', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color?: string }) => <Text testID={`icon-${name}`} style={{ color }} />,
  };
});

const venues = [
  { id: 'v1', name: 'Kamares Sports Centre', city: 'Limassol (Kamares)' },
  { id: 'v2', name: 'Nuevo Campo', city: 'Limassol' },
];

async function renderPicker(overrides: Partial<React.ComponentProps<typeof WherePicker>> = {}) {
  const props = {
    visible: true,
    onClose: jest.fn(),
    towns: ['Limassol', 'Nicosia'],
    venues,
    recents: [{ kind: 'town' as const, town: 'Nicosia' }],
    onPick: jest.fn(),
    onMissingVenue: jest.fn(),
    ...overrides,
  };
  await render(<WherePicker {...props} />);
  return props;
}

describe('WherePicker', () => {
  it('asks where, with Browse all venues and Recent', async () => {
    await renderPicker();
    expect(screen.getByRole('header', { name: 'Where do you want to play?' })).toBeTruthy();
    expect(screen.getByTestId('book-where-all')).toBeTruthy();
    expect(screen.getByText('Recent')).toBeTruthy();
    expect(screen.getByTestId('book-where-recent-0')).toBeTruthy();
  });

  it('hides Recent when there is none', async () => {
    await renderPicker({ recents: [] });
    expect(screen.queryByText('Recent')).toBeNull();
  });

  it('picks all venues, a recent place, a town or a venue', async () => {
    const props = await renderPicker();
    await fireEvent.press(screen.getByTestId('book-where-all'));
    expect(props.onPick).toHaveBeenLastCalledWith({ kind: 'all' });
    await fireEvent.press(screen.getByTestId('book-where-recent-0'));
    expect(props.onPick).toHaveBeenLastCalledWith({ kind: 'town', town: 'Nicosia' });

    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'lim');
    expect(screen.queryByTestId('book-where-all')).toBeNull();
    await fireEvent.press(screen.getByTestId('book-where-town-Limassol'));
    expect(props.onPick).toHaveBeenLastCalledWith({ kind: 'town', town: 'Limassol' });

    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'campo');
    await fireEvent.press(screen.getByTestId('book-where-venue-v2'));
    expect(props.onPick).toHaveBeenLastCalledWith({ kind: 'venue', venueId: 'v2', name: 'Nuevo Campo' });
  });

  it('offers Missing a venue? when nothing matches', async () => {
    const props = await renderPicker();
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'zzz');
    expect(screen.getByText('No venues found')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('book-where-missing-venue'));
    expect(props.onMissingVenue).toHaveBeenCalled();
  });

  it('closes', async () => {
    const props = await renderPicker();
    await fireEvent.press(screen.getByTestId('book-where-close'));
    expect(props.onClose).toHaveBeenCalled();
  });
});

describe('WherePicker: Around me (S17, Playtomic 05)', () => {
  it('Book offers Around me first; a tap hands it on (location is asked for only then)', async () => {
    const onAroundMe = jest.fn();
    const props = await renderPicker({ onAroundMe });
    expect(screen.getByText('Around me')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('book-where-around-me'));
    expect(onAroundMe).toHaveBeenCalledTimes(1);
    expect(props.onPick).not.toHaveBeenCalled();
  });

  it('without it (Find a match), no Around me', async () => {
    await renderPicker();
    expect(screen.queryByTestId('book-where-around-me')).toBeNull();
  });

  it('while typing, the matches replace it', async () => {
    await renderPicker({ onAroundMe: jest.fn() });
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'Nuevo');
    expect(screen.queryByTestId('book-where-around-me')).toBeNull();
  });
});

// Venues that aren't live yet (decided by Panos, 1 December): listed greyed
// after the live ones, and can't be chosen.
describe('WherePicker: coming soon', () => {
  const comingSoon = [
    { id: 's1', name: 'Alpha Park', city: 'Limassol' },
    { id: 's2', name: 'Campo Nuevo Two', city: 'Nicosia' },
  ];

  it('lists matching coming-soon venues after the live ones, greyed', async () => {
    await renderPicker({ comingSoon });
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'campo');
    const rowIds = within(screen.getByTestId('book-where-results'))
      .getAllByTestId(/^book-where-(venue|soon)-/)
      .map((n) => String(n.props.testID));
    // Live first, then coming soon.
    expect([...new Set(rowIds)]).toEqual(['book-where-venue-v2', 'book-where-soon-s2']);
    const soon = screen.getByTestId('book-where-soon-s2');
    expect(StyleSheet.flatten(soon.props.style).opacity).toBe(DISABLED_OPACITY);
    expect(within(soon).getByText('Coming soon')).toBeTruthy();
    expect(screen.queryByTestId('book-where-soon-s1')).toBeNull();
  });

  it('a coming-soon venue says so to VoiceOver, is disabled and cannot be chosen', async () => {
    const props = await renderPicker({ comingSoon });
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'alpha');
    const soon = screen.getByTestId('book-where-soon-s1');
    expect(soon.props.accessibilityLabel).toBe('Alpha Park, coming soon');
    expect(soon.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(soon);
    await fireEvent.press(within(soon).getByText('Alpha Park'));
    expect(props.onPick).not.toHaveBeenCalled();
  });

  it('only coming-soon venues match: they show, with no "No venues found"', async () => {
    await renderPicker({ comingSoon });
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'alpha');
    expect(screen.getByTestId('book-where-soon-s1')).toBeTruthy();
    expect(screen.queryByText('No venues found')).toBeNull();
  });

  it('none coming soon: as before', async () => {
    await renderPicker();
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'alpha');
    expect(screen.getByText('No venues found')).toBeTruthy();
  });
});

// 9D, Futty Night (spec 15 section 0.2.1): a venue's small pitch icon wears
// featurePitches. Towns stay neutral; a coming-soon venue stays muted, as it
// can't be chosen (my call).
describe('WherePicker: Futty Night feature colours (9D)', () => {
  const { withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { lightPalette, darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
  const iconColour = (row: string, icon: string) =>
    StyleSheet.flatten(within(within(screen.getByTestId(row)).getByTestId('list-row-leading-icon')).getByTestId(icon).props.style).color;

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: venue rows have a featurePitches icon; towns and coming-soon venues do not', async (appearance, palette) => {
    const picker = (
      <WherePicker
        visible
        onClose={jest.fn()}
        towns={['Limassol', 'Nicosia']}
        venues={venues}
        recents={[]}
        onPick={jest.fn()}
        onMissingVenue={jest.fn()}
        comingSoon={[{ id: 's2', name: 'Campo Nuevo Two', city: 'Nicosia' }]}
      />
    );
    await render(withTheme(picker, { appearance }));
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'campo');
    expect(iconColour('book-where-venue-v2', 'icon-sportscourt.fill')).toBe(palette.featurePitches);
    expect(iconColour('book-where-soon-s2', 'icon-sportscourt.fill')).toBe(palette.inkMuted);

    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'lim');
    expect(iconColour('book-where-town-Limassol', 'icon-mappin.and.ellipse')).toBe(palette.inkMuted);
  });
});
