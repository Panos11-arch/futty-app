// The keyboard never hides what you type or search: its height (to lift
// sheets and end lists above it), and the props every search box and its
// results share.
import { act, renderHook } from '@testing-library/react-native';
import { Keyboard, LayoutAnimation, Platform } from 'react-native';

import {
  keyboardLayoutAnimation,
  keyboardListProps,
  keyboardScrollProps,
  searchInputProps,
  useKeyboardHeight,
  useKeyboardInset,
} from '@/lib/keyboard';

type KeyboardEvent = { endCoordinates: { height: number }; duration?: number; easing?: string };
type Listener = (e: KeyboardEvent) => void;

function captureKeyboard() {
  const listeners: Record<string, Listener[]> = {};
  const removed: string[] = [];
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: Listener) => {
    (listeners[event] ??= []).push(listener);
    return { remove: () => removed.push(event) };
  }) as never);
  return {
    emit: (event: string, height = 0, motion: { duration?: number; easing?: string } = {}) =>
      listeners[event]?.forEach((l) => l({ endCoordinates: { height }, ...motion })),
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

function onAndroid(run: () => Promise<void> | void) {
  return async () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      await run();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    }
  };
}

describe('keyboardLayoutAnimation (iPhone: move with the keyboard)', () => {
  it("uses the keyboard event's own duration and curve", () => {
    expect(keyboardLayoutAnimation({ duration: 250, easing: 'keyboard' })).toEqual({
      duration: 250,
      update: { duration: 250, type: 'keyboard' },
    });
    expect(keyboardLayoutAnimation({ duration: 300, easing: 'easeInEaseOut' })).toEqual({
      duration: 300,
      update: { duration: 300, type: 'easeInEaseOut' },
    });
  });

  it("falls back to iOS's keyboard curve for a curve it doesn't know", () => {
    expect(keyboardLayoutAnimation({ duration: 250, easing: 'bounce' as never })?.update?.type).toBe('keyboard');
  });

  it('nothing for a keyboard that moves at once, and at least 10 ms otherwise (iOS minimum)', () => {
    expect(keyboardLayoutAnimation({ duration: 0, easing: 'keyboard' })).toBeNull();
    expect(keyboardLayoutAnimation({ duration: 5, easing: 'keyboard' })?.duration).toBe(10);
  });

  it('nothing on Android', onAndroid(() => {
    expect(keyboardLayoutAnimation({ duration: 250, easing: 'keyboard' })).toBeNull();
  }));
});

describe('useKeyboardHeight({ follow })', () => {
  it('iPhone, follow on: sets up the animation, then moves', async () => {
    const kb = captureKeyboard();
    const order: string[] = [];
    let result!: { current: number };
    jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {
      order.push(`animate at ${result.current}`);
    });
    ({ result } = await renderHook(() => useKeyboardHeight({ follow: true })));
    await act(async () => kb.emit('keyboardWillShow', 336, { duration: 250, easing: 'keyboard' }));
    expect(order).toEqual(['animate at 0']);
    expect(result.current).toBe(336);
    await act(async () => kb.emit('keyboardWillHide', 0, { duration: 250, easing: 'keyboard' }));
    expect(order).toEqual(['animate at 0', 'animate at 336']);
    expect(result.current).toBe(0);
  });

  it('follow off (the default, and Reduce Motion): moves at once', async () => {
    const kb = captureKeyboard();
    const configure = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
    const { result } = await renderHook(() => useKeyboardHeight());
    await act(async () => kb.emit('keyboardWillShow', 336, { duration: 250, easing: 'keyboard' }));
    expect(configure).not.toHaveBeenCalled();
    expect(result.current).toBe(336);
  });

  it('turning follow off (Reduce Motion switched on) takes effect for the next move', async () => {
    const kb = captureKeyboard();
    const configure = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
    const { result, rerender } = await renderHook(({ follow }: { follow: boolean }) => useKeyboardHeight({ follow }), {
      initialProps: { follow: true },
    });
    await rerender({ follow: false });
    await act(async () => kb.emit('keyboardWillShow', 336, { duration: 250, easing: 'keyboard' }));
    expect(configure).not.toHaveBeenCalled();
    expect(result.current).toBe(336);
  });

  it('Android, follow on: as before, at once', onAndroid(async () => {
    const kb = captureKeyboard();
    const configure = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
    const { result } = await renderHook(() => useKeyboardHeight({ follow: true }));
    await act(async () => kb.emit('keyboardDidShow', 300, { duration: 0, easing: 'keyboard' }));
    expect(configure).not.toHaveBeenCalled();
    expect(result.current).toBe(300);
  }));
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
