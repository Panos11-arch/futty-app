import { render, screen } from '@testing-library/react-native';

import { AuthField } from '@/components/auth-form';
import { MAX_TEXT_SCALE } from '@/lib/theme/build-theme';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

describe('AuthField (S24)', () => {
  it("grows with large text up to the app's cap", async () => {
    await render(<AuthField accessibilityLabel="Score" value="" />);
    expect(screen.getByLabelText('Score').props.maxFontSizeMultiplier).toBe(MAX_TEXT_SCALE);
  });

  it("keeps the caller's props, and a caller's own cap wins", async () => {
    await render(<AuthField accessibilityLabel="Score" value="3" maxFontSizeMultiplier={1.5} keyboardType="number-pad" />);
    const input = screen.getByLabelText('Score');
    expect(input.props.value).toBe('3');
    expect(input.props.keyboardType).toBe('number-pad');
    expect(input.props.maxFontSizeMultiplier).toBe(1.5);
  });
});
