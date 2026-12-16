import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import {
  Animated,
  AccessibilityInfo,
  Dimensions,
  Keyboard,
  LayoutAnimation,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
} from 'react-native';

import { Sheet, shouldCloseOnSwipe, type SheetProps } from '@/components/ui/sheet';
import { loadWithFile } from '@/components/ui/test-utils';
import { space } from '@/constants/futty-theme';
import { openCovers } from '@/lib/screen-covers';

// On a cold cache (CI) the first render here used to take longer than the
// 5 s timeout: Modal (~10 s to load) and React Native's renderer, pulled in
// by the sheet's Animated.View (~5 s). Load them with the file instead. The
// slide-up itself costs no real time: beforeEach turns on fake timers.
loadWithFile(Modal, Sheet);

// Draw icons as plain Views (see iconSymbolMock): the native SymbolView's first render costs ~5 s cold.
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));

/** A responder event carrying the touch history PanResponder reads. */
function touch(history: ReturnType<typeof newHistory>, y: number, t: number) {
  const record = history.touchBank[0];
  record.previousPageY = record.currentPageY;
  record.previousTimeStamp = record.currentTimeStamp;
  record.currentPageY = y;
  record.currentTimeStamp = t;
  history.mostRecentTimeStamp = t;
  return {
    nativeEvent: { touches: [{ pageX: 0, pageY: y }], changedTouches: [], pageX: 0, pageY: y, timestamp: t },
    touchHistory: history,
  };
}

function newHistory() {
  return {
    numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: 0,
    touchBank: [
      {
        touchActive: true,
        startPageX: 0,
        startPageY: 0,
        startTimeStamp: 0,
        currentPageX: 0,
        currentPageY: 0,
        currentTimeStamp: 0,
        previousPageX: 0,
        previousPageY: 0,
        previousTimeStamp: 0,
      },
    ],
  };
}

// The sheet only claims the responder on a downward move (so content inside
// can still scroll), and RNTL's fireEvent skips responder events on views that
// don't claim on start. So drive the PanResponder handlers directly.
async function swipeDown(target: { props: Record<string, (e: unknown) => unknown> }, distance: number, ms: number) {
  const history = newHistory();
  const { props } = target;
  await act(async () => {
    // Finger down at y 0, then a 20 pt downward move. As on a device, the
    // capture phase runs first (PanResponder records the move there), then
    // the bubble phase, where the sheet claims it.
    const firstMove = touch(history, 20, 10);
    expect(props.onMoveShouldSetResponderCapture(firstMove)).toBe(false);
    expect(props.onMoveShouldSetResponder(firstMove)).toBe(true);
    props.onResponderGrant(touch(history, 20, 10));
    props.onResponderMove(touch(history, 20 + distance, 10 + ms));
    props.onResponderRelease(touch(history, 20 + distance, 10 + ms));
  });
}

/** A screen that owns the sheet's visibility, the way a real screen would. */
function Harness({ onSecondary, closeOnSwipe }: { onSecondary?: () => void; closeOnSwipe?: SheetProps['closeOnSwipe'] }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)}>
        <Text>Open</Text>
      </Pressable>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title="Cancel my spot"
        closeOnSwipe={closeOnSwipe}
        primaryAction={{ label: 'Cancel my spot', onPress: () => {} }}
        secondaryAction={{ label: 'Keep my spot', onPress: onSecondary }}>
        <Text>Your €6.80 is released.</Text>
      </Sheet>
    </>
  );
}

describe('shouldCloseOnSwipe', () => {
  it.each([
    [120, 0.1, true],
    [20, 1.2, true],
    [20, 0.1, false],
    [-150, -2, false],
  ])('dy %d, vy %d -> %s', (dy, vy, expected) => {
    expect(shouldCloseOnSwipe(dy, vy)).toBe(expected);
  });
});

describe.each([false, true])('Sheet (Reduce Motion %s)', (reduceMotion) => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  async function settle() {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }

  it('renders its title, content and actions when open', async () => {
    await render(<Harness />);
    expect(screen.getByRole('header', { name: 'Cancel my spot' })).toBeTruthy();
    expect(screen.getByText('Your €6.80 is released.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep my spot' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('renders nothing when closed', async () => {
    await render(
      <Sheet visible={false} onClose={() => {}} title="Hidden">
        <Text>Hidden content</Text>
      </Sheet>,
    );
    expect(screen.queryByText('Hidden content')).toBeNull();
  });

  it('closes on the secondary button, after running its handler', async () => {
    const onSecondary = jest.fn();
    await render(<Harness onSecondary={onSecondary} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Keep my spot' }));
    await settle();
    expect(onSecondary).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Your €6.80 is released.')).toBeNull();
  });

  it('closes on the close button', async () => {
    await render(<Harness />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await settle();
    expect(screen.queryByText('Your €6.80 is released.')).toBeNull();
  });

  it('closes on swipe down', async () => {
    await render(<Harness />);
    await swipeDown(screen.getByTestId('sheet'), 200, 400);
    await settle();
    expect(screen.queryByText('Your €6.80 is released.')).toBeNull();
  });

  it('stays open after a short, slow drag', async () => {
    await render(<Harness />);
    await swipeDown(screen.getByTestId('sheet'), 20, 400);
    await settle();
    expect(screen.getByText('Your €6.80 is released.')).toBeTruthy();
  });

  it('by default a drag anywhere closes it, and the handle has no drag of its own', async () => {
    await render(<Harness />);
    expect(screen.getByTestId('sheet').props.onMoveShouldSetResponder).toBeDefined();
    expect(screen.getByTestId('sheet-handle').props.onMoveShouldSetResponder).toBeUndefined();
  });

  it('closeOnSwipe="handle": neither the sheet nor its content takes a drag (a list scrolls)', async () => {
    await render(<Harness closeOnSwipe="handle" />);
    for (const id of ['sheet', 'sheet-content']) {
      for (const [name, value] of Object.entries(screen.getByTestId(id).props)) {
        if (/ShouldSet|ResponderMove|ResponderGrant/.test(name)) expect(value).toBeUndefined();
      }
    }
  });

  it('closeOnSwipe="handle": a swipe down on the handle closes it, a short one does not', async () => {
    await render(<Harness closeOnSwipe="handle" />);
    await swipeDown(screen.getByTestId('sheet-handle'), 20, 400);
    await settle();
    expect(screen.getByText('Your €6.80 is released.')).toBeTruthy();
    await swipeDown(screen.getByTestId('sheet-handle'), 200, 400);
    await settle();
    expect(screen.queryByText('Your €6.80 is released.')).toBeNull();
  });

  it.each(['X', 'outside'])('closeOnSwipe="handle": %s closes it', async (how) => {
    await render(<Harness closeOnSwipe="handle" />);
    const target =
      how === 'X'
        ? screen.getByRole('button', { name: 'Close' })
        : screen.getByTestId('sheet-scrim', { includeHiddenElements: true });
    await fireEvent.press(target);
    await settle();
    expect(screen.queryByText('Your €6.80 is released.')).toBeNull();
  });

  it('puts optional testIDs on its actions, for end-to-end tests', async () => {
    const onPrimary = jest.fn();
    await render(
      <Sheet
        visible
        onClose={() => {}}
        title="Cancel my spot?"
        primaryAction={{ label: 'Confirm', onPress: onPrimary, testID: 'cancel-confirm' }}
        secondaryAction={{ label: 'Keep my spot', testID: 'cancel-keep' }}
      />,
    );
    expect(screen.getByTestId('cancel-keep')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cancel-confirm'));
    expect(onPrimary).toHaveBeenCalledTimes(1);
  });

  it('does not close on the primary action by itself', async () => {
    await render(<Harness />);
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancel my spot' })[0]);
    await settle();
    expect(screen.getByText('Your €6.80 is released.')).toBeTruthy();
  });

  // iOS can't present a second Modal while the first is still up, so a sheet
  // that opens another (Community + → New team) waits for onDismissed: once
  // this sheet has slid away and its Modal is gone.
  it('calls onDismissed once, after it has closed and left the screen', async () => {
    const onDismissed = jest.fn();
    function Closer() {
      const [open, setOpen] = useState(true);
      return (
        <Sheet visible={open} onClose={() => setOpen(false)} onDismissed={onDismissed} title="Create">
          <Text>New team</Text>
        </Sheet>
      );
    }
    await render(<Closer />);
    await settle();
    expect(onDismissed).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    if (!reduceMotion) {
      // Still sliding away: the Modal is up, so nothing yet.
      expect(onDismissed).not.toHaveBeenCalled();
    }
    await settle();
    expect(screen.queryByText('New team')).toBeNull();
    expect(onDismissed).toHaveBeenCalledTimes(1);
  });

  // The push ask (Panos, 16 December) waits until no sheet covers the screen:
  // a sheet counts until its Modal is gone, the slide out included.
  it('counts as a screen cover until it has left the screen', async () => {
    function Closer() {
      const [open, setOpen] = useState(true);
      return (
        <Sheet visible={open} onClose={() => setOpen(false)} title="Create">
          <Text>New team</Text>
        </Sheet>
      );
    }
    const view = await render(<Closer />);
    await settle();
    expect(openCovers()).toBe(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    if (!reduceMotion) expect(openCovers()).toBe(1);
    await settle();
    expect(openCovers()).toBe(0);
    await act(async () => view.unmount());
    expect(openCovers()).toBe(0);
  });

  // Panos, 6 December: a slide-out interrupted on the phone left the sheet up
  // and nothing closed it. It still ends closed, unless it was opened again.
  it('a slide-out that is interrupted still closes it; one reopened stays open', async () => {
    if (reduceMotion) return; // no slide with Reduce Motion
    const timing = jest.spyOn(Animated, 'timing');
    const onDismissed = jest.fn();
    function Closer({ open }: { open: boolean }) {
      return (
        <Sheet visible={open} onClose={() => {}} onDismissed={onDismissed} title="Create">
          <Text>New team</Text>
        </Sheet>
      );
    }
    const view = await render(<Closer open />);
    await settle();
    timing.mockImplementation(
      (() => ({ start: (cb?: (r: { finished: boolean }) => void) => cb?.({ finished: false }), stop: () => {}, reset: () => {} })) as never,
    );
    await view.rerender(<Closer open={false} />);
    await settle();
    expect(screen.queryByText('New team')).toBeNull();
    expect(onDismissed).toHaveBeenCalledTimes(1);

    await view.rerender(<Closer open />);
    await settle();
    expect(screen.getByText('New team')).toBeTruthy();
    timing.mockRestore();
  });

  it('never calls onDismissed for a sheet that was never open', async () => {
    const onDismissed = jest.fn();
    await render(<Sheet visible={false} onClose={() => {}} onDismissed={onDismissed} title="Hidden" />);
    await settle();
    expect(onDismissed).not.toHaveBeenCalled();
  });
});

// The keyboard sweep: a sheet with a search box rises above the keyboard,
// fits in what's left above it, and lets its content scroll.
describe('Sheet and the keyboard', () => {
  type KeyboardEvent = { endCoordinates: { height: number }; duration?: number; easing?: string };
  type Listener = (e: KeyboardEvent) => void;
  const listeners: Record<string, Listener[]> = {};

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    for (const k of Object.keys(listeners)) delete listeners[k];
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: Listener) => {
      (listeners[event] ??= []).push(listener);
      return { remove: () => undefined };
    }) as never);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const emit = async (event: string, height = 0, motion: { duration?: number; easing?: string } = {}) => {
    await act(async () => listeners[event]?.forEach((l) => l({ endCoordinates: { height }, ...motion })));
  };
  const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

  it('keyboard shown: the sheet sits on top of it, its height limited to what is left, its content able to shrink and scroll', async () => {
    const window = Dimensions.get('window').height;
    await render(
      <Sheet visible onClose={() => {}} title="Team">
        <TextInput testID="search" />
        <Text>Omonia</Text>
      </Sheet>,
    );
    // Closed keyboard: on the bottom edge, above the home indicator.
    expect(flat('sheet-keyboard').paddingBottom).toBe(0);
    expect(flat('sheet').paddingBottom).toBe(34);
    expect(flat('sheet').maxHeight).toBe(window - space.lg);

    await emit('keyboardWillShow', 336);
    expect(flat('sheet-keyboard').paddingBottom).toBe(336);
    expect(flat('sheet').maxHeight).toBe(window - 336 - space.lg);
    expect(flat('sheet').paddingBottom).toBe(space.md);
    expect(flat('sheet-content').flexShrink).toBe(1);
    // The search box and the first result are still there to see and use.
    expect(screen.getByTestId('search')).toBeTruthy();
    expect(screen.getByText('Omonia')).toBeTruthy();

    await emit('keyboardWillHide');
    expect(flat('sheet-keyboard').paddingBottom).toBe(0);
    expect(flat('sheet').maxHeight).toBe(window - space.lg);
  });
  // PR #305 made the sheet rise above the keyboard; it jumped there. It now
  // moves with the keyboard: on iPhone with the keyboard event's own
  // duration and curve (the 'keyboard' curve is iOS's own), at once with
  // Reduce Motion on. Android as before: it reports the keyboard once it is up.
  describe('moving with the keyboard', () => {
    const sheet = () =>
      render(
        <Sheet visible onClose={() => {}} title="Team">
          <TextInput testID="search" />
        </Sheet>,
      );

    it("iPhone: rises and falls with the keyboard's own duration and curve", async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      const configure = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
      let paddingWhenConfigured: unknown;
      configure.mockImplementation(() => {
        paddingWhenConfigured = flat('sheet-keyboard').paddingBottom;
      });
      await sheet();

      await emit('keyboardWillShow', 336, { duration: 250, easing: 'keyboard' });
      expect(configure).toHaveBeenCalledTimes(1);
      expect(configure).toHaveBeenCalledWith({ duration: 250, update: { duration: 250, type: 'keyboard' } });
      // Set up before the sheet moved, so the move is the one animated.
      expect(paddingWhenConfigured).toBe(0);
      expect(flat('sheet-keyboard').paddingBottom).toBe(336);

      await emit('keyboardWillHide', 0, { duration: 300, easing: 'easeOut' });
      expect(configure).toHaveBeenLastCalledWith({ duration: 300, update: { duration: 300, type: 'easeOut' } });
      expect(flat('sheet-keyboard').paddingBottom).toBe(0);
    });

    it('iPhone: a keyboard that moves at once (no duration) moves the sheet at once', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      const configure = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
      await sheet();
      await emit('keyboardWillShow', 336, { duration: 0, easing: 'keyboard' });
      expect(configure).not.toHaveBeenCalled();
      expect(flat('sheet-keyboard').paddingBottom).toBe(336);
    });

    it('Reduce Motion on: the sheet moves at once, still above the keyboard', async () => {
      const configure = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
      await sheet();
      await emit('keyboardWillShow', 336, { duration: 250, easing: 'keyboard' });
      expect(configure).not.toHaveBeenCalled();
      expect(flat('sheet-keyboard').paddingBottom).toBe(336);
      expect(flat('sheet').maxHeight).toBe(Dimensions.get('window').height - 336 - space.lg);
      await emit('keyboardWillHide', 0, { duration: 250, easing: 'keyboard' });
      expect(configure).not.toHaveBeenCalled();
      expect(flat('sheet-keyboard').paddingBottom).toBe(0);
    });

    it('Android: as before, on top of the keyboard once it is up', async () => {
      const os = Platform.OS;
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      try {
        jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
        const configure = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
        await sheet();
        await emit('keyboardDidShow', 300, { duration: 0, easing: 'keyboard' });
        expect(configure).not.toHaveBeenCalled();
        expect(flat('sheet-keyboard').paddingBottom).toBe(300);
      } finally {
        Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
      }
    });
  });
});
