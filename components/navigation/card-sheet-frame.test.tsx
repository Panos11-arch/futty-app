// S22: the player-card sheet frame tells its owner once it has slid away
// (onDismissed), so a tap inside it can navigate or open another sheet only
// after its Modal is gone (PR 283). A frame that never opened is never
// "dismissed".
import { render, screen, waitFor } from '@testing-library/react-native';
import { Modal, Text } from 'react-native';

import { CardSheetFrame } from '@/components/navigation/card-sheet-frame';
import { loadWithFile, withTheme } from '@/components/ui/test-utils';

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }), SafeAreaView: View };
});

loadWithFile(Modal);

const IDS = {
  sheet: { testID: 'frame-sheet' },
  backdrop: { testID: 'frame-backdrop' },
  handle: { testID: 'frame-handle' },
};

function frame(visible: boolean, onDismissed?: () => void) {
  return withTheme(
    <CardSheetFrame visible={visible} onClose={jest.fn()} ids={IDS} closeLabel="Close" onDismissed={onDismissed}>
      <Text>inside</Text>
    </CardSheetFrame>,
  );
}

it('calls onDismissed once, after it has closed and left the screen', async () => {
  const onDismissed = jest.fn();
  const { rerender } = await render(frame(true, onDismissed));
  expect(screen.getByTestId('frame-sheet')).toBeTruthy();
  expect(onDismissed).not.toHaveBeenCalled();
  await rerender(frame(false, onDismissed));
  await waitFor(() => expect(screen.queryByTestId('frame-sheet')).toBeNull());
  expect(onDismissed).toHaveBeenCalledTimes(1);
});

it('never calls onDismissed for a frame that was never open', async () => {
  const onDismissed = jest.fn();
  const { rerender } = await render(frame(false, onDismissed));
  await rerender(frame(false, onDismissed));
  expect(onDismissed).not.toHaveBeenCalled();
});

it('works without onDismissed', async () => {
  const { rerender } = await render(frame(true));
  await rerender(frame(false));
  await waitFor(() => expect(screen.queryByTestId('frame-sheet')).toBeNull());
});
