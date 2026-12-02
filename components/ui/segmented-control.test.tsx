import { fireEvent, render, screen } from '@testing-library/react-native';

import { SegmentedControl } from '@/components/ui/segmented-control';
import { flatStyle, touchHeight, withTheme } from '@/components/ui/test-utils';
import { colors, darkPalette, lightPalette, radius } from '@/constants/futty-theme';

const options = [
  { value: 'everyone', label: 'Pay for everyone' },
  { value: 'each', label: 'Each pays' },
];

describe('SegmentedControl', () => {
  it('marks the selected option and reports a change', async () => {
    const onChange = jest.fn();
    await render(
      <SegmentedControl accessibilityLabel="Who pays" options={options} value="everyone" onChange={onChange} />,
    );
    const selected = screen.getByRole('tab', { name: 'Pay for everyone' });
    const other = screen.getByRole('tab', { name: 'Each pays' });
    expect(selected.props.accessibilityState).toMatchObject({ selected: true });
    expect(other.props.accessibilityState).toMatchObject({ selected: false });
    expect(flatStyle(selected).backgroundColor).toBe(colors.selectedFill);
    expect(flatStyle(screen.getByText('Pay for everyone')).color).toBe(colors.onSelected);
    expect(flatStyle(screen.getByText('Each pays')).color).toBe(colors.muted);
    expect(flatStyle(other).backgroundColor).toBeUndefined();
    expect(touchHeight(other)).toBeGreaterThanOrEqual(44);

    await fireEvent.press(other);
    expect(onChange).toHaveBeenCalledWith('each');
  });

  it('on a night header: the selected option is a green pill with dark text', async () => {
    await render(
      withTheme(
        <SegmentedControl onDark accessibilityLabel="Rankings" options={options} value="everyone" onChange={() => {}} />,
        { appearance: 'dark' },
      ),
    );
    const { darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    expect(flatStyle(screen.getByRole('tab', { name: 'Pay for everyone' })).backgroundColor).toBe(darkPalette.green);
    expect(flatStyle(screen.getByText('Pay for everyone')).color).toBe(darkPalette.greenInk);
  });

  it('does not report pressing the option already selected', async () => {
    const onChange = jest.fn();
    await render(<SegmentedControl accessibilityLabel="Who pays" options={options} value="each" onChange={onChange} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Each pays' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('puts an option’s optional testID on its tab, for end-to-end tests', async () => {
    const onChange = jest.fn();
    await render(
      <SegmentedControl
        accessibilityLabel="Who pays"
        options={[{ ...options[0], testID: 'checkout-who-pay-all' }, options[1]]}
        value="each"
        onChange={onChange}
      />,
    );
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(onChange).toHaveBeenCalledWith('everyone');
  });
});

// R0 (Futty Redesign 2, 05 Community): a pill track whose selected segment
// is a filled pill.
describe('SegmentedControl pills', () => {
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a surface pill track with a border; the selected segment is a filled pill', async (appearance, p) => {
    await render(
      withTheme(<SegmentedControl accessibilityLabel="Feed" options={options} value="each" onChange={() => {}} />, { appearance }),
    );
    expect(flatStyle(screen.getByLabelText('Feed'))).toMatchObject({
      backgroundColor: p.surface,
      borderColor: p.border,
      borderRadius: radius.pill,
    });
    const selected = screen.getByRole('tab', { name: 'Each pays' });
    expect(flatStyle(selected)).toMatchObject({ backgroundColor: p.selectedFill, borderRadius: radius.pill });
    expect(flatStyle(screen.getByText('Each pays')).color).toBe(p.onSelected);
  });

  it('light mode: the selected segment is night with white text', () => {
    expect(lightPalette.selectedFill).toBe(lightPalette.night);
    expect(lightPalette.onSelected).toBe(lightPalette.onNight);
  });

  it('on a night header the track is a pill too', async () => {
    await render(<SegmentedControl onDark accessibilityLabel="Rankings" options={options} value="each" onChange={() => {}} />);
    expect(flatStyle(screen.getByLabelText('Rankings'))).toMatchObject({ backgroundColor: lightPalette.night, borderRadius: radius.pill });
  });
});
