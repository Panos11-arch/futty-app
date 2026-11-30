// The keyboard never hides what you type or search: its height (to lift
// sheets and end lists above it), and the props every search box and its
// results share.
import { act, renderHook } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import { keyboardListProps, keyboardScrollProps, searchInputProps, useKeyboardHeight, useKeyboardInset } from '@/lib/keyboard';

type Listener = (e: { endCoordinates: { height: number } }) => void;

function captureKeyboard() {
  const listeners: Record<string, Listener[]> = {};
  const removed: string[] = [];
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: Listener) => {
    (listeners[event] ??= []).push(listener);
    return { remove: () => removed.push(event) };
  }) as never);
  return {
    emit: (event: string, height = 0) => listeners[event]?.forEach((l) => l({ endCoordinates: { height } })),
    events: () => Object.keys(listeners).sort(),
    removed,
  };
}

afterEach(() => jest.restoreAllMocks());

describe('useKeyboardHeight', () => {
  it('iPhone: follows the keyboard as it starts to move (will show / will hide)', async () => {
    const kb = captureKeyboard();
    const { result, unmount } = await renderHook(() => useKeyboardHeight());
    expect(Platform.OS).toBe('ios');
    expect(kb.events()).toEqual(['keyboardWillHide', 'keyboardWillShow']);
    expect(result.current).toBe(0);
    await act(async () => kb.emit('keyboardWillShow', 336));
    expect(result.current).toBe(336);
    await act(async () => kb.emit('keyboardWillHide'));
    expect(result.current).toBe(0);
    await unmount();
    expect(kb.removed.sort()).toEqual(['keyboardWillHide', 'keyboardWillShow']);
  });

  it('Android: the did events (the only ones it sends)', async () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      const kb = captureKeyboard();
      const { result } = await renderHook(() => useKeyboardHeight());
      expect(kb.events()).toEqual(['keyboardDidHide', 'keyboardDidShow']);
      await act(async () => kb.emit('keyboardDidShow', 300));
      expect(result.current).toBe(300);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    }
  });
});

describe("useKeyboardInset (a screen's own list)", () => {
  it('iPhone: 0, the list adjusts its own insets', async () => {
    const kb = captureKeyboard();
    const { result } = await renderHook(() => useKeyboardInset());
    await act(async () => kb.emit('keyboardWillShow', 336));
    expect(result.current).toBe(0);
    expect(keyboardScrollProps).toEqual({ automaticallyAdjustKeyboardInsets: true });
  });

  it("Android: the keyboard's height, so the list ends above it", async () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      const kb = captureKeyboard();
      const { result } = await renderHook(() => useKeyboardInset());
      await act(async () => kb.emit('keyboardDidShow', 300));
      expect(result.current).toBe(300);
      await act(async () => kb.emit('keyboardDidHide'));
      expect(result.current).toBe(0);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    }
  });
});

describe('search props', () => {
  it('the return key reads Search, and submitting closes the keyboard', () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    expect(searchInputProps.returnKeyType).toBe('search');
    expect(searchInputProps.submitBehavior).toBe('blurAndSubmit');
    searchInputProps.onSubmitEditing();
    expect(dismiss).toHaveBeenCalled();
  });

  it('results: dragging closes the keyboard; a tap works on the first try with it up', () => {
    expect(keyboardListProps).toEqual({ keyboardDismissMode: 'on-drag', keyboardShouldPersistTaps: 'handled' });
  });
});
