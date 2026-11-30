import { render, screen } from '@testing-library/react-native';

import { ResultIcon } from '@/components/ui/result-icon';
import { lightPalette } from '@/constants/futty-theme';

// The icon as a plain view that keeps its name, colour and size.
jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color, size }: { name: string; color: string; size: number }) => (
      <View testID={`icon-${name}`} {...({ color, size } as object)} />
    ),
  };
});

describe('ResultIcon', () => {
  it('right: a tick in a circle, in the success token, labelled "Right"', async () => {
    await render(<ResultIcon correct testID="r" />);
    const icon = screen.getByTestId('icon-checkmark.circle.fill');
    expect(icon.props.color).toBe(lightPalette.success);
    expect(screen.getByLabelText('Right')).toBeTruthy();
  });

  it('wrong: a cross in a circle, in the danger token, labelled "Wrong"', async () => {
    await render(<ResultIcon correct={false} />);
    const icon = screen.getByTestId('icon-xmark.circle.fill');
    expect(icon.props.color).toBe(lightPalette.danger);
    expect(screen.getByLabelText('Wrong')).toBeTruthy();
  });

  it('a label of its own, and the small size', async () => {
    await render(<ResultIcon correct size="small" accessibilityLabel="Kane: right" />);
    expect(screen.getByLabelText('Kane: right')).toBeTruthy();
    expect(screen.getByTestId('icon-checkmark.circle.fill').props.size).toBe(20);
  });
});
