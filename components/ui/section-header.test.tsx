import { fireEvent, render, screen } from '@testing-library/react-native';

import { SectionHeader } from '@/components/ui/section-header';
import { flatStyle, touchHeight } from '@/components/ui/test-utils';
import { colors, radius } from '@/constants/futty-theme';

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
});
