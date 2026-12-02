// R0 (Futty Redesign 2, 06 Profile): stats are rings, not tiles.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { StatRing } from '@/components/ui/stat-ring';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette, type } from '@/constants/futty-theme';

describe('StatRing', () => {
  it('shows the number inside a ring and the label under it, read together', async () => {
    await render(<StatRing value={1} label="Wins" tone="green" testID="profile-stat-wins" />);
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('Wins')).toBeTruthy();
    expect(screen.getByTestId('profile-stat-wins').props.accessibilityLabel).toBe('Wins: 1');
  });

  it('draws the number in the heading font, on one line that shrinks to fit', async () => {
    await render(<StatRing value={128} label="Goals" />);
    const number = screen.getByText('128');
    expect(flatStyle(number).fontFamily).toBe(type.number.fontFamily);
    expect(number.props.numberOfLines).toBe(1);
    expect(number.props.adjustsFontSizeToFit).toBe(true);
  });

  describe.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s', (appearance, p) => {
    it.each([
      ['green', p.green],
      ['warning', p.ratingTop],
      ['info', p.info],
      ['neutral', p.border],
    ] as const)('%s ring', async (tone, colour) => {
      await render(withTheme(<StatRing value={0} label="MOTM" tone={tone} />, { appearance }));
      expect(flatStyle(screen.getByTestId('stat-ring-circle'))).toMatchObject({ borderColor: colour, borderRadius: 32 });
    });
  });

  it('is a circle of the size asked', async () => {
    await render(<StatRing value="–" label="Showed up" size={72} />);
    expect(flatStyle(screen.getByTestId('stat-ring-circle'))).toMatchObject({ width: 72, height: 72, borderRadius: 36 });
  });

  it('opens what it counts when pressable', async () => {
    const onPress = jest.fn();
    await render(<StatRing value={3} label="TOTW" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'TOTW: 3' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is not a button without onPress', async () => {
    await render(<StatRing value={3} label="TOTW" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
