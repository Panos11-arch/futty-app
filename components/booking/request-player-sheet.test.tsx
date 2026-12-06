// N2: the Request a player sheet. 1 up to the server's max; the request is
// sent with the number picked; an error stays in the sheet; at 200% and in
// dark mode nothing is cut.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { RequestPlayerSheet } from '@/components/booking/request-player-sheet';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);

function sheet(props: Partial<Parameters<typeof RequestPlayerSheet>[0]> = {}) {
  return (
    <RequestPlayerSheet visible maxPlayers={3} onClose={jest.fn()} onRequest={jest.fn(async () => null)} {...props} />
  );
}

describe('RequestPlayerSheet', () => {
  it('starts at one player, minus disabled', async () => {
    await show(sheet(), 'light', 1, 1);
    expect(screen.getByText('Request a player')).toBeTruthy();
    expect(screen.getByText('How many players?')).toBeTruthy();
    expect(screen.getByTestId('request-player-count')).toHaveTextContent('1');
    expect(screen.getByTestId('request-player-minus')).toBeDisabled();
    expect(screen.getByTestId('request-player-plus')).toBeEnabled();
  });

  it('goes up to the server’s max and no further', async () => {
    await show(sheet(), 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('request-player-plus'));
    await fireEvent.press(screen.getByTestId('request-player-plus'));
    expect(screen.getByTestId('request-player-count')).toHaveTextContent('3');
    expect(screen.getByTestId('request-player-plus')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('request-player-minus'));
    expect(screen.getByTestId('request-player-count')).toHaveTextContent('2');
  });

  it('a max of one: both steps disabled', async () => {
    await show(sheet({ maxPlayers: 1 }), 'light', 1, 1);
    expect(screen.getByTestId('request-player-minus')).toBeDisabled();
    expect(screen.getByTestId('request-player-plus')).toBeDisabled();
  });

  it('sends the number picked, then closes', async () => {
    const onRequest = jest.fn(async () => null);
    const onClose = jest.fn();
    await show(sheet({ onRequest, onClose }), 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('request-player-plus'));
    await fireEvent.press(screen.getByTestId('request-player-send'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRequest).toHaveBeenCalledWith(2);
  });

  it('keeps the sheet open with the error', async () => {
    const onClose = jest.fn();
    await show(sheet({ onRequest: jest.fn(async () => 'Every spot is taken.'), onClose }), 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('request-player-send'));
    expect(await screen.findByText('Every spot is taken.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('while sending, the steps and the button wait', async () => {
    let finish: (v: string | null) => void = () => {};
    const onRequest = jest.fn(() => new Promise<string | null>((resolve) => (finish = resolve)));
    await show(sheet({ onRequest }), 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('request-player-send'));
    expect(screen.getByTestId('request-player-plus')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('request-player-send'));
    expect(onRequest).toHaveBeenCalledTimes(1);
    finish(null);
    await waitFor(() => expect(screen.getByTestId('request-player-plus')).toBeEnabled());
  });

  it.each(CASES)('%s at %s: nothing cut', async (scheme, _label, slider, phone) => {
    await show(sheet(), scheme, slider, phone);
    expectNotCut('Request a player');
    expectNotCut('How many players?');
    expect(screen.getByTestId('request-player-count')).toHaveTextContent('1');
  });
});
