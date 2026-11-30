import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { materialIconFor } from '@/components/ui/icon-mapping';
import { LINE_ICONS, LineIconButton, type LineIconName } from '@/components/ui/line-icon-button';
import glyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialIcons.json';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const names = Object.keys(LINE_ICONS) as LineIconName[];

describe('LineIconButton', () => {
  it.each([
    ['filter', 'Filter', 'line.3.horizontal.decrease'],
    ['bell', 'Notifications', 'bell'],
    ['star', 'Favourite', 'star'],
    ['search', 'Search', 'magnifyingglass'],
    ['chevronLeft', 'Back', 'chevron.left'],
    ['chevronRight', 'Next', 'chevron.right'],
    ['chevronUp', 'Show less', 'chevron.up'],
    ['chevronDown', 'Show more', 'chevron.down'],
    ['play', 'Play', 'play'],
    ['trophy', 'Trophies', 'trophy'],
    ['share', 'Share', 'square.and.arrow.up'],
    ['settings', 'Settings', 'gearshape'],
  ] as const)('%s: a round outlined button labelled "%s" with the %s line icon', async (icon, label, symbol) => {
    const onPress = jest.fn();
    await render(<LineIconButton icon={icon} onPress={onPress} />);
    const button = screen.getByRole('button', { name: label });
    expect(screen.getByTestId(`icon-${symbol}`)).toBeTruthy();
    const style = StyleSheet.flatten(button.props.style);
    expect(style).toMatchObject({ width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: 999 });
    expect(style.borderWidth).toBeGreaterThan(0);
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalled();
  });

  it('every icon has words and a Material icon on Android', () => {
    expect(names).toHaveLength(12);
    for (const name of names) {
      const spec = LINE_ICONS[name] as { symbol: string; active?: string; label: string };
      expect(spec.label.trim()).not.toBe('');
      expect(materialIconFor(spec.symbol as never) in glyphMap).toBe(true);
      if (spec.active) expect(materialIconFor(spec.active as never) in glyphMap).toBe(true);
    }
  });

  it('the star and the bell fill in when active, and say they are selected', async () => {
    const view = await render(<LineIconButton icon="star" onPress={jest.fn()} active />);
    expect(screen.getByTestId('icon-star.fill')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Favourite' }).props.accessibilityState).toMatchObject({ selected: true });
    await view.rerender(<LineIconButton icon="bell" onPress={jest.fn()} />);
    expect(screen.getByTestId('icon-bell')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notifications' }).props.accessibilityState).toMatchObject({ selected: false });
  });

  it('words of its own, and disabled', async () => {
    const onPress = jest.fn();
    await render(<LineIconButton icon="star" onPress={onPress} accessibilityLabel="Follow Omonia" disabled />);
    await fireEvent.press(screen.getByRole('button', { name: 'Follow Omonia' }));
    expect(onPress).not.toHaveBeenCalled();
  });
});
