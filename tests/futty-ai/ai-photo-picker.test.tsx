// Launch blocker (TestFlight 1.0.0 (14)): iOS can't present the photo picker
// while the "Add photos" sheet's Modal is still on screen, so choosing photos
// did nothing and an invisible Modal stayed over the app. The picker now opens
// only once the sheet says it has gone (onDismissed).
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import FuttyAiChatScreen from '@/app/futty-ai/[id]';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), back: jest.fn() },
    Stack: { Screen: () => null },
    useLocalSearchParams: () => ({ id: 'new' }),
    useFocusEffect: (fn: () => void) => useEffect(fn, [fn]),
  };
});
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/use-premium-player', () => ({ usePremiumPlayer: () => false }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) };
});
jest.mock('@/lib/futty-ai', () => ({
  ...jest.requireActual('@/lib/futty-ai'),
  fetchAiChats: jest.fn(),
  fetchAiChat: jest.fn(),
  sendAiMessage: jest.fn(),
  photoUrls: jest.fn(),
}));
const mockPick = jest.fn();
jest.mock('@/lib/futty-ai-photos', () => ({ pickAiPhotos: (...a: unknown[]) => mockPick(...a) }));
jest.mock('@/components/ui/sheet', () => jest.requireActual('../sheet-stub').sheetStub());

beforeEach(() => {
  mockPick.mockReset();
  mockPick.mockResolvedValue([{ uri: 'file:///a.jpg', base64: 'AAA' }]);
});

describe("Tina's photo button", () => {
  it('"Choose photos" closes the sheet and opens the picker only once the sheet has gone', async () => {
    await render(<FuttyAiChatScreen />);
    await fireEvent.press(screen.getByTestId('ai-attach'));
    await fireEvent.press(screen.getByTestId('ai-attach-library'));
    expect(screen.queryByTestId('sheet-open:Add photos')).toBeNull();
    expect(mockPick).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('sheet-dismissed:Add photos'));
    await waitFor(() => expect(screen.getAllByTestId('ai-attachment-remove')).toHaveLength(1));
    expect(mockPick).toHaveBeenCalledTimes(1);
    expect(mockPick).toHaveBeenCalledWith('library', 3);

    // The choice is used once: a later dismissal opens nothing.
    await fireEvent.press(screen.getByTestId('sheet-dismissed:Add photos'));
    expect(mockPick).toHaveBeenCalledTimes(1);
  });

  it('"Take a photo" opens the camera once the sheet has gone', async () => {
    await render(<FuttyAiChatScreen />);
    await fireEvent.press(screen.getByTestId('ai-attach'));
    await fireEvent.press(screen.getByTestId('ai-attach-camera'));
    expect(mockPick).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('sheet-dismissed:Add photos'));
    await waitFor(() => expect(mockPick).toHaveBeenCalledWith('camera', 3));
    expect(mockPick).toHaveBeenCalledTimes(1);
  });

  it('closing the sheet without choosing never opens the picker', async () => {
    await render(<FuttyAiChatScreen />);
    await fireEvent.press(screen.getByTestId('ai-attach'));
    await fireEvent.press(screen.getByTestId('sheet-close:Add photos'));
    expect(screen.queryByTestId('sheet-open:Add photos')).toBeNull();
    await fireEvent.press(screen.getByTestId('sheet-dismissed:Add photos'));
    expect(mockPick).not.toHaveBeenCalled();
  });
});
