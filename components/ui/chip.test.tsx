import { fireEvent, render, screen } from '@testing-library/react-native';

import { Chip } from '@/components/ui/chip';
import { flatStyle, touchHeight, withTheme } from '@/components/ui/test-utils';
import { controlSize, darkPalette, lightPalette, radius } from '@/constants/futty-theme';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

describe('Chip', () => {
  it('renders unselected as a surface pill with a thin border', async () => {
    const onPress = jest.fn();
    await render(<Chip label="18:00" onPress={onPress} />);
    const chip = screen.getByRole('button', { name: '18:00' });
    expect(chip.props.accessibilityState).toMatchObject({ selected: false });
    expect(flatStyle(chip)).toMatchObject({
      backgroundColor: lightPalette.surface,
      borderColor: lightPalette.border,
      borderRadius: radius.pill,
    });
    expect(screen.queryByTestId('chip-check')).toBeNull();
    await fireEvent.press(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is 38 tall (34 when small) and can be hit over 44', async () => {
    await render(<Chip label="Nicosia" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button')).minHeight).toBe(controlSize.chip);
    expect(touchHeight(screen.getByRole('button'))).toBeGreaterThanOrEqual(44);
    await render(<Chip label="Paphos" size="sm" onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button', { name: 'Paphos' })).minHeight).toBe(controlSize.pill.sm);
    expect(touchHeight(screen.getByRole('button', { name: 'Paphos' }))).toBeGreaterThanOrEqual(44);
  });

  // R0 (Futty Redesign 2, 11 Edit profile): selected is filled, with a
  // small green check circle.
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('renders selected filled, with the selected text and a green check circle (%s)', async (appearance, palette) => {
    await render(withTheme(<Chip label="5 v 5" selected onPress={() => {}} />, { appearance }));
    expect(screen.getByRole('button').props.accessibilityState).toMatchObject({ selected: true });
    expect(flatStyle(screen.getByRole('button'))).toMatchObject({
      backgroundColor: palette.selectedFill,
      borderColor: palette.selectedFill,
    });
    expect(flatStyle(screen.getByText('5 v 5')).color).toBe(palette.onSelected);
    expect(flatStyle(screen.getByTestId('chip-check')).backgroundColor).toBe(palette.green);
    expect(screen.getByTestId('icon-checkmark')).toBeTruthy();
  });

  it('light mode: the selected chip is night with white text', () => {
    expect(lightPalette.selectedFill).toBe(lightPalette.night);
    expect(lightPalette.onSelected).toBe(lightPalette.onNight);
  });

  it('names the check after its testID', async () => {
    await render(<Chip label="Right" selected testID="edit-foot-right" onPress={() => {}} />);
    expect(screen.getByTestId('edit-foot-right-check')).toBeTruthy();
  });

  it('on the night hero panel: a translucent pill, solid with a check when selected', async () => {
    await render(<Chip label="6" onDark onPress={() => {}} />);
    expect(flatStyle(screen.getByText('6')).color).toBe(lightPalette.onNight);
    expect(flatStyle(screen.getByRole('button', { name: '6' })).backgroundColor).toBe(lightPalette.onNightPill);
    await render(<Chip label="7" onDark selected onPress={() => {}} />);
    expect(flatStyle(screen.getByRole('button', { name: '7' })).backgroundColor).toBe(lightPalette.onNight);
    expect(flatStyle(screen.getByText('7')).color).toBe(lightPalette.greenInk);
    expect(screen.getByTestId('chip-check')).toBeTruthy();
  });

  it('shows an optional leading icon', async () => {
    await render(<Chip label="Nearby" icon="mappin.and.ellipse" onPress={() => {}} />);
    expect(screen.getByTestId('icon-mappin.and.ellipse')).toBeTruthy();
  });

  it('does not fire while disabled, and says so', async () => {
    const onPress = jest.fn();
    await render(<Chip label="20:00" disabled onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByRole('button').props.accessibilityState).toMatchObject({ disabled: true });
  });
});
