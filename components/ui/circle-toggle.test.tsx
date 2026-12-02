// R0 (Futty Redesign 2, 11 Edit profile): the day picker is 7 circles.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { CircleToggle } from '@/components/ui/circle-toggle';
import { flatStyle, touchHeight, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';

describe('CircleToggle', () => {
  it('shows its short label and reads the full one', async () => {
    await render(<CircleToggle label="Tu" accessibilityLabel="Tuesday" selected={false} onPress={() => {}} />);
    expect(screen.getByText('Tu')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Tuesday' })).toBeTruthy();
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: selected is a green circle with dark text; unselected is surface with a border', async (appearance, p) => {
    await render(withTheme(<CircleToggle label="Tu" accessibilityLabel="Tuesday" selected onPress={() => {}} />, { appearance }));
    const on = screen.getByRole('checkbox', { name: 'Tuesday' });
    expect(on.props.accessibilityState).toMatchObject({ selected: true, checked: true });
    expect(flatStyle(on).backgroundColor).toBe(p.green);
    expect(flatStyle(screen.getByText('Tu')).color).toBe(p.greenInk);

    await render(withTheme(<CircleToggle label="We" accessibilityLabel="Wednesday" selected={false} onPress={() => {}} />, { appearance }));
    const off = screen.getByRole('checkbox', { name: 'Wednesday' });
    expect(off.props.accessibilityState).toMatchObject({ selected: false, checked: false });
    expect(flatStyle(off)).toMatchObject({ backgroundColor: p.surface, borderColor: p.border });
    expect(flatStyle(screen.getByText('We')).color).toBe(p.ink);
  });

  it('is a circle that can be hit over 44', async () => {
    await render(<CircleToggle label="Mo" accessibilityLabel="Monday" selected={false} onPress={() => {}} />);
    const circle = screen.getByRole('checkbox');
    expect(flatStyle(circle)).toMatchObject({ width: 40, height: 40, borderRadius: 20 });
    expect(touchHeight(circle)).toBeGreaterThanOrEqual(44);
  });

  it('seven fit across an iPhone SE (375) inside the 16 gutters', () => {
    expect(7 * 40 + 6 * 4).toBeLessThanOrEqual(375 - 2 * 16);
  });

  it('toggles on press and not while disabled', async () => {
    const onPress = jest.fn();
    const view = await render(<CircleToggle label="Fr" accessibilityLabel="Friday" selected={false} onPress={onPress} testID="edit-day-fri" />);
    await fireEvent.press(screen.getByTestId('edit-day-fri'));
    expect(onPress).toHaveBeenCalledTimes(1);
    await view.rerender(<CircleToggle label="Fr" accessibilityLabel="Friday" selected={false} disabled onPress={onPress} testID="edit-day-fri" />);
    await fireEvent.press(screen.getByTestId('edit-day-fri'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('edit-day-fri').props.accessibilityState).toMatchObject({ disabled: true });
  });
});
