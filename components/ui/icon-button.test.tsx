import { fireEvent, render, screen } from '@testing-library/react-native';

import { IconButton } from '@/components/ui/icon-button';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { controlSize, darkPalette, lightPalette } from '@/constants/futty-theme';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

describe('IconButton', () => {
  it('renders with its label and a 44 x 44 target', async () => {
    const onPress = jest.fn();
    await render(<IconButton icon="bell.fill" accessibilityLabel="Notifications" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Notifications' });
    expect(flatStyle(button)).toMatchObject({ minWidth: 44, minHeight: 44 });
    expect(screen.getByTestId('icon-bell.fill')).toBeTruthy();
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not fire while disabled', async () => {
    const onPress = jest.fn();
    await render(<IconButton icon="xmark" accessibilityLabel="Close" disabled onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('requires an accessibilityLabel', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      // @ts-expect-error accessibilityLabel is required by the type
      render(<IconButton icon="xmark" onPress={() => {}} />),
    ).rejects.toThrow('IconButton needs an accessibilityLabel');
    await expect(render(<IconButton icon="xmark" accessibilityLabel="  " onPress={() => {}} />)).rejects.toThrow(
      'IconButton needs an accessibilityLabel',
    );
    jest.restoreAllMocks();
  });
});

// R0 (Futty Redesign 2): icon-only actions are circles, 44, 62 (quick
// actions) or 56 (the floating +), in surface, night or green.
describe('IconButton circles', () => {
  it.each([
    ['md', controlSize.circle.md],
    ['quick', controlSize.circle.quick],
    ['fab', controlSize.circle.fab],
  ] as const)('%s is a %i circle', async (circle, size) => {
    await render(<IconButton icon="plus" accessibilityLabel="New post" circle={circle} variant="green" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button'))).toMatchObject({ width: size, height: size, borderRadius: size / 2 });
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: surface has a border, night and green are filled', async (appearance, p) => {
    await render(withTheme(<IconButton icon="xmark" accessibilityLabel="A" variant="surface" onPress={() => {}} />, { appearance }));
    expect(flatStyle(screen.getByRole('button', { name: 'A' }))).toMatchObject({ backgroundColor: p.surface, borderColor: p.border });
    await render(withTheme(<IconButton icon="xmark" accessibilityLabel="B" variant="night" onPress={() => {}} />, { appearance }));
    expect(flatStyle(screen.getByRole('button', { name: 'B' })).backgroundColor).toBe(p.night);
    await render(withTheme(<IconButton icon="xmark" accessibilityLabel="C" variant="green" onPress={() => {}} />, { appearance }));
    expect(flatStyle(screen.getByRole('button', { name: 'C' })).backgroundColor).toBe(p.green);
  });

  it('a variant without a size is a 44 circle', async () => {
    await render(<IconButton icon="xmark" accessibilityLabel="Close" variant="surface" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button'))).toMatchObject({ width: 44, height: 44 });
  });

  it('outlined (the old prop) is the surface circle', async () => {
    await render(<IconButton icon="xmark" accessibilityLabel="Close" outlined onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button'))).toMatchObject({
      width: 44,
      backgroundColor: lightPalette.surface,
      borderColor: lightPalette.border,
    });
  });

  it('shows a small positive dot only when badged', async () => {
    await render(<IconButton icon="bell" accessibilityLabel="Notifications, unread" badge testID="header-bell" onPress={() => {}} />);
    expect(flatStyle(screen.getByTestId('header-bell-badge')).backgroundColor).toBe(lightPalette.positive);
    await render(<IconButton icon="bell" accessibilityLabel="Notifications" testID="header-bell" onPress={() => {}} />);
    expect(screen.queryByTestId('header-bell-badge')).toBeNull();
  });

  it('reads an on/off button as selected', async () => {
    await render(<IconButton icon="star" accessibilityLabel="Follow" selected onPress={() => {}} />);
    expect(screen.getByRole('button').props.accessibilityState).toMatchObject({ selected: true });
  });
});
