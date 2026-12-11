import { fireEvent, render, screen } from '@testing-library/react-native';

import { SectionHeader } from '@/components/ui/section-header';
import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { flatStyle, touchHeight, withTheme } from '@/components/ui/test-utils';
import { colors, darkPalette, lightPalette, radius } from '@/constants/futty-theme';

jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color: string }) => <View testID={`icon-${name}`} {...({ color } as object)} />,
  };
});

const hidden = { includeHiddenElements: true };

describe('SectionHeader', () => {
  it('renders a header', async () => {
    await render(<SectionHeader title="Venues nearby" />);
    expect(screen.getByRole('header', { name: 'Venues nearby' })).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('status-pill')).toBeNull();
  });

  it('renders an optional action', async () => {
    const onPress = jest.fn();
    await render(<SectionHeader title="Venues nearby" action={{ label: 'See all', onPress }} />);
    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // R0 (Futty Redesign 2, 04 and 06): "See all" is a small surface pill.
  it('draws the action as a small surface pill with a border, hit over 44', async () => {
    await render(<SectionHeader title="Open games" action={{ label: 'See all', onPress: () => {}, testID: 'home-open-see-all' }} />);
    const pill = screen.getByTestId('home-open-see-all');
    expect(flatStyle(pill)).toMatchObject({
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderColor: colors.border,
    });
    expect(touchHeight(pill)).toBeGreaterThanOrEqual(44);
  });

  it('shows an optional count as a small pill, read with the heading', async () => {
    await render(<SectionHeader title="Needs you" count={2} countTone="warning" />);
    expect(screen.getByText('2')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('status-pill')).backgroundColor).toBe(colors.warningLight);
    expect(screen.getByLabelText('2')).toBeTruthy();
  });

  it('the count is neutral unless a tone is given', async () => {
    await render(<SectionHeader title="Friends" count="12" />);
    expect(flatStyle(screen.getByTestId('status-pill')).backgroundColor).toBe(colors.fill);
  });

  it('shows no count for zero or nothing', async () => {
    await render(<SectionHeader title="Needs you" count={0} />);
    expect(screen.queryByTestId('status-pill')).toBeNull();
  });

  // Home polish (Panos, 11 December; spec 15 section 0.2.1): a section in its
  // feature's colour shows a small Soft circle with the icon in the colour.
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a feature and icon draw a small circle before the title', async (appearance, palette) => {
    for (const [feature, look] of Object.entries(FEATURE_LOOK)) {
      const view = await render(
        withTheme(<SectionHeader title="Upcoming matches" feature={feature as Feature} icon="calendar" />, { appearance }),
      );
      expect(flatStyle(screen.getByTestId('section-header-icon', hidden))).toMatchObject({
        backgroundColor: palette[look.soft],
        borderRadius: radius.pill,
      });
      expect(screen.getByTestId('icon-calendar', hidden).props.color).toBe(palette[look.ink]);
      expect(screen.getByRole('header', { name: 'Upcoming matches' })).toBeTruthy();
      await view.unmount();
    }
  });

  it('draws no circle without a feature and icon', async () => {
    await render(withTheme(<SectionHeader title="Upcoming matches" />));
    expect(screen.queryByTestId('section-header-icon', hidden)).toBeNull();
  });

  it('draws no circle with only one of feature and icon', async () => {
    const view = await render(withTheme(<SectionHeader title="Upcoming matches" feature="pitches" />));
    expect(screen.queryByTestId('section-header-icon', hidden)).toBeNull();
    await view.unmount();
    await render(withTheme(<SectionHeader title="Upcoming matches" icon="calendar" />));
    expect(screen.queryByTestId('section-header-icon', hidden)).toBeNull();
  });
});
