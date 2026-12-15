import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { Button, type ButtonVariant } from '@/components/ui/button';
import { flatStyle, touchHeight, withTheme } from '@/components/ui/test-utils';
import { controlSize, darkPalette, lightPalette, radius, type Palette } from '@/constants/futty-theme';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
}));

const mockSettings = { haptics: true };
jest.mock('@/lib/theme/settings', () => ({
  ...jest.requireActual('@/lib/theme/settings'),
  getDisplaySettings: () => mockSettings,
}));

/** Text colour and fill for each variant, from a palette. */
const looks: [ButtonVariant, (p: Palette) => string, (p: Palette) => string | undefined][] = [
  ['primary', (p) => p.greenInk, (p) => p.green],
  ['dark', (p) => p.onNight, (p) => p.night],
  ['secondary', (p) => p.ink, (p) => p.surface],
  ['destructive', (p) => p.danger, (p) => p.surface],
  ['plain', (p) => p.positive, () => 'transparent'],
];

describe.each([
  ['light', lightPalette],
  ['dark', darkPalette],
] as const)('Button in %s mode', (appearance, palette) => {
  it.each(looks)('renders the %s variant in its tokens', async (variant, text, fill) => {
    await render(withTheme(<Button label="Pay €6.80" variant={variant} onPress={() => {}} />, { appearance }));
    expect(flatStyle(screen.getByText('Pay €6.80')).color).toBe(text(palette));
    expect(flatStyle(screen.getByRole('button', { name: 'Pay €6.80' })).backgroundColor).toBe(fill(palette));
  });
});

// Bug hunt 15 December (venue 10): in dark mode a disabled «Αποθήκευση» was
// dark green text on a dimmed green pill, almost unreadable. A disabled
// button is the theme's fill with muted text, readable in light and dark;
// it still says it's disabled.
describe.each([
  ['light', lightPalette],
  ['dark', darkPalette],
] as const)('a disabled Button in %s mode', (appearance, palette) => {
  it.each(looks.map(([variant]) => variant))('%s: the fill colour with muted text, never dimmed', async (variant) => {
    await render(
      withTheme(<Button label="Save" icon="checkmark" variant={variant} disabled onPress={() => {}} />, { appearance }),
    );
    const button = screen.getByRole('button', { name: 'Save' });
    const style = flatStyle(button);
    expect(style.opacity).toBeUndefined();
    expect(style.backgroundColor).toBe(variant === 'plain' ? 'transparent' : palette.fill);
    if (variant === 'secondary' || variant === 'destructive') expect(style.borderColor).toBe(palette.border);
    expect(flatStyle(screen.getByText('Save')).color).toBe(palette.inkMuted);
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('loading keeps its own look (it is busy, not disabled)', async () => {
    await render(withTheme(<Button label="Save" loading onPress={() => {}} />, { appearance }));
    expect(flatStyle(screen.getByRole('button')).backgroundColor).toBe(palette.green);
  });
});

describe('Button', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings.haptics = true;
  });

  it('primary is green with dark text: never green text on light', async () => {
    await render(<Button label="Book" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button')).backgroundColor).toBe(lightPalette.green);
    expect(flatStyle(screen.getByText('Book')).color).toBe(lightPalette.greenInk);
  });

  it('outlines secondary in the border colour and destructive in danger', async () => {
    await render(<Button label="Back" variant="secondary" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button'))).toMatchObject({ borderColor: lightPalette.border });
    await render(<Button label="Cancel my spot" variant="destructive" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button', { name: 'Cancel my spot' }))).toMatchObject({
      borderColor: lightPalette.danger,
    });
  });

  it('can be hit over at least 44 points, also when compact', async () => {
    await render(<Button label="Book" onPress={() => {}} />);
    expect(touchHeight(screen.getByRole('button'))).toBeGreaterThanOrEqual(44);
    await render(<Button label="Log" size="compact" onPress={() => {}} />);
    expect(touchHeight(screen.getByRole('button', { name: 'Log' }))).toBeGreaterThanOrEqual(44);
  });

  it('compact uses the smaller label', async () => {
    await render(<Button label="Play" size="compact" onPress={() => {}} />);
    expect(flatStyle(screen.getByText('Play')).fontSize).toBe(14);
  });

  it('calls onPress and gives a light haptic tap on primary', async () => {
    const onPress = jest.fn();
    await render(<Button label="Book" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
  });

  it('gives no haptic when the player switched haptics off, but still acts', async () => {
    mockSettings.haptics = false;
    const onPress = jest.fn();
    await render(<Button label="Book" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });

  it('gives no haptic on secondary actions', async () => {
    await render(<Button label="Not now" variant="secondary" onPress={() => {}} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });

  it('does not fire while loading, and keeps its label for screen readers', async () => {
    const onPress = jest.fn();
    await render(<Button label="Pay €6.80" loading onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Pay €6.80' });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(screen.getByTestId('button-spinner')).toBeTruthy();
  });

  it('does not fire while disabled', async () => {
    const onPress = jest.fn();
    await render(<Button label="Book" disabled onPress={onPress} />);
    const button = screen.getByRole('button');
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('stretches when fullWidth', async () => {
    await render(<Button label="Book" fullWidth onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button'))).toMatchObject({ alignSelf: 'stretch' });
  });

  it('follows the text size setting', async () => {
    await render(withTheme(<Button label="Book" onPress={() => {}} />, { textScale: 1.5 }));
    expect(flatStyle(screen.getByText('Book')).fontSize).toBe(17 * 1.5);
  });
});

// R0 (Futty Redesign 2): every button is a pill in three sizes, with an
// optional leading icon.
describe('Button pills', () => {
  const variants: ButtonVariant[] = ['primary', 'dark', 'secondary', 'destructive', 'plain'];

  it.each(variants)('%s is a pill', async (variant) => {
    await render(<Button label="Go" variant={variant} onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button')).borderRadius).toBe(radius.pill);
  });

  it.each([
    ['lg', controlSize.pill.lg],
    ['md', controlSize.pill.md],
    ['sm', controlSize.pill.sm],
    ['regular', controlSize.pill.md],
    ['compact', controlSize.pill.sm],
  ] as const)('size %s is %i tall and can be hit over 44', async (size, height) => {
    await render(<Button label="Go" size={size} onPress={() => {}} />);
    const button = screen.getByRole('button');
    expect(flatStyle(button).minHeight).toBe(height);
    expect(touchHeight(button)).toBeGreaterThanOrEqual(44);
  });

  it('defaults to md, so existing buttons keep their height', async () => {
    await render(<Button label="Go" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button')).minHeight).toBe(controlSize.pill.md);
  });

  it('lg and md use the headline label, sm the smaller one', async () => {
    await render(<Button label="Big" size="lg" onPress={() => {}} />);
    expect(flatStyle(screen.getByText('Big')).fontSize).toBe(17);
    await render(<Button label="Small" size="sm" onPress={() => {}} />);
    expect(flatStyle(screen.getByText('Small')).fontSize).toBe(14);
  });

  it('shows an optional leading icon before the label, in the label colour', async () => {
    await render(<Button label="Invite all friends" variant="dark" icon="person.crop.circle.badge.plus" onPress={() => {}} />);
    const icon = screen.getByTestId('icon-person.crop.circle.badge.plus');
    expect(icon).toBeTruthy();
    // The label stays the button's only accessible name.
    expect(screen.getByRole('button', { name: 'Invite all friends' })).toBeTruthy();
  });

  it('has no icon unless asked', async () => {
    await render(<Button label="Go" onPress={() => {}} />);
    expect(screen.queryByTestId(/^icon-/)).toBeNull();
  });

  it('can be read with fuller words than its label', async () => {
    await render(<Button label="Invite" accessibilityLabel="Invite Stavros" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Invite Stavros' })).toBeTruthy();
    expect(screen.getByText('Invite')).toBeTruthy();
  });

  it('fits its label unless fullWidth', async () => {
    await render(<Button label="Go" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button')).alignSelf).toBe('flex-start');
  });
});
