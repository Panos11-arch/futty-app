import { fireEvent, render, screen } from '@testing-library/react-native';

import { EmptyState } from '@/components/ui/empty-state';
import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';

// The icon as a plain view that keeps its name and colour.
jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color: string }) => <View testID={`icon-${name}`} {...({ color } as object)} />,
  };
});

describe('EmptyState', () => {
  it('shows an icon, one line and one action', async () => {
    const onPress = jest.fn();
    await render(
      <EmptyState icon="calendar" message="No games booked yet" action={{ label: 'Book a pitch', onPress }} />,
    );
    expect(screen.getByTestId('empty-state-icon')).toBeTruthy();
    expect(screen.getByText('No games booked yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Book a pitch' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // Android bug hunt 22 (screenshots 26, 27): Button sits at the start of its
  // column (alignSelf 'flex-start'), so «Δοκίμασε ξανά» showed at the left
  // under a centred line. The action is centred.
  it('centres its action under the line', async () => {
    await render(withTheme(<EmptyState icon="calendar" message="No games booked yet" action={{ label: 'Book a pitch', onPress: jest.fn() }} />));
    const slot = flatStyle(screen.getByTestId('empty-state-action'));
    expect(slot.flexDirection).toBe('row');
    expect(slot.justifyContent).toBe('center');
    expect(slot.alignSelf).toBe('stretch');
    expect(screen.getByTestId('empty-state-action')).toContainElement(screen.getByRole('button', { name: 'Book a pitch' }));
  });

  it('can have no action', async () => {
    await render(<EmptyState icon="bell.fill" message="No notifications" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('without a feature: the icon grey, with no circle behind it', async () => {
    await render(withTheme(<EmptyState icon="bell.fill" message="No notifications" />));
    expect(screen.getByTestId('icon-bell.fill').props.color).toBe(lightPalette.inkMuted);
    expect(flatStyle(screen.getByTestId('empty-state-icon')).backgroundColor).toBeUndefined();
  });

  // 9A Futty Night (spec 15 section 0.2.1): a feature's empty state draws its
  // icon in the feature's colour on its Soft circle.
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a feature draws its icon in its colour on its Soft', async (appearance, palette) => {
    for (const [feature, look] of Object.entries(FEATURE_LOOK)) {
      const view = await render(withTheme(<EmptyState icon="trophy.fill" message="No team yet" feature={feature as Feature} />, { appearance }));
      expect(screen.getByTestId('icon-trophy.fill').props.color).toBe(palette[look.ink]);
      expect(flatStyle(screen.getByTestId('empty-state-icon')).backgroundColor).toBe(palette[look.soft]);
      await view.unmount();
    }
  });
});
