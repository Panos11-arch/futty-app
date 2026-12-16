// The push ask (Panos, 16 December; spec 05 section 19): when a notification
// arrives and push is off for this phone, a pop-up asks. Never over a sheet,
// a modal or the Kick-off animation, and "Turn on" waits until the pop-up's
// own Modal has gone (iOS shows one at a time).
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { COVER_SETTLE_MS, PushAsk } from '@/components/notifications/push-ask';
import { useScreenCover } from '@/lib/screen-covers';

jest.mock('@/components/ui/sheet', () => jest.requireActual('../sheet-stub').sheetStub());
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));

let mockSegments: string[] = ['(tabs)'];
jest.mock('expo-router', () => ({ useSegments: () => mockSegments }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'p1' } }) }));

// The realtime channel: the test inserts a notification through it.
let mockOnInsert: (() => void) | null = null;
const mockRemoveChannel = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: () => {
      const channel = {
        on: (_event: string, filter: { event: string; filter: string }, cb: () => void) => {
          if (filter.event === 'INSERT' && filter.filter === 'profile_id=eq.p1') mockOnInsert = cb;
          return channel;
        },
        subscribe: () => channel,
      };
      return channel;
    },
    removeChannel: (c: unknown) => mockRemoveChannel(c),
  },
}));

const mockAsk = {
  shouldAsk: jest.fn(),
  markAsked: jest.fn(),
  answerLater: jest.fn(),
  answerNever: jest.fn(),
  turnOnPush: jest.fn(),
  syncPushQuietly: jest.fn(),
  hasUnreadNotifications: jest.fn(),
};
jest.mock('@/lib/push-ask', () => ({
  shouldAsk: (...a: unknown[]) => mockAsk.shouldAsk(...a),
  markAsked: () => mockAsk.markAsked(),
  answerLater: (...a: unknown[]) => mockAsk.answerLater(...a),
  answerNever: () => mockAsk.answerNever(),
  turnOnPush: (id: string) => mockAsk.turnOnPush(id),
  syncPushQuietly: (id: string) => mockAsk.syncPushQuietly(id),
  hasUnreadNotifications: () => mockAsk.hasUnreadNotifications(),
}));

const TITLE = 'Get notified on your phone?';

function Cover({ on }: { on: boolean }) {
  useScreenCover(on);
  return null;
}

beforeEach(() => {
  jest.useFakeTimers();
  mockSegments = ['(tabs)'];
  mockOnInsert = null;
  Object.values(mockAsk).forEach((f) => f.mockReset());
  mockAsk.shouldAsk.mockResolvedValue(true);
  mockAsk.syncPushQuietly.mockResolvedValue(false);
  mockAsk.hasUnreadNotifications.mockResolvedValue(false);
  mockAsk.turnOnPush.mockResolvedValue('registered');
});
afterEach(() => {
  jest.useRealTimers();
});

async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

async function notificationArrives() {
  await act(async () => {
    mockOnInsert?.();
  });
  await wait(COVER_SETTLE_MS);
}

const open = () => screen.queryByTestId(`sheet-open:${TITLE}`);

it('shows when a new notification arrives and push is off', async () => {
  await render(<PushAsk />);
  expect(open()).toBeNull();
  await notificationArrives();
  expect(open()).toBeTruthy();
  expect(screen.getByText('Hear about bookings, matches and messages straight away.')).toBeTruthy();
  expect(mockAsk.markAsked).toHaveBeenCalledTimes(1);
});

it('shows when the app opens with an unread notification', async () => {
  mockAsk.hasUnreadNotifications.mockResolvedValue(true);
  await render(<PushAsk />);
  await wait(COVER_SETTLE_MS);
  expect(open()).toBeTruthy();
});

it('does not show when shouldAsk says no (push on, "Don\'t ask again", within 3 days, or asked this session)', async () => {
  mockAsk.shouldAsk.mockResolvedValue(false);
  await render(<PushAsk />);
  await notificationArrives();
  expect(open()).toBeNull();
  expect(mockAsk.markAsked).not.toHaveBeenCalled();
});

it('registers the token quietly on open, with no pop-up, when the phone allows push', async () => {
  mockAsk.syncPushQuietly.mockResolvedValue(true);
  mockAsk.shouldAsk.mockResolvedValue(false);
  await render(<PushAsk />);
  await wait(0);
  expect(mockAsk.syncPushQuietly).toHaveBeenCalledWith('p1');
  expect(open()).toBeNull();
});

it('waits until a sheet or modal has gone, then shows', async () => {
  const cover = await render(<Cover on />);
  await render(<PushAsk />);
  await notificationArrives();
  expect(open()).toBeNull();
  await cover.rerender(<Cover on={false} />);
  await wait(COVER_SETTLE_MS - 1);
  expect(open()).toBeNull();
  await wait(1);
  expect(open()).toBeTruthy();
});

it('never shows on a modal screen (the phone ask), only once back', async () => {
  mockSegments = ['account', 'phone'];
  const view = await render(<PushAsk />);
  await notificationArrives();
  expect(open()).toBeNull();
  mockSegments = ['(tabs)'];
  await view.rerender(<PushAsk />);
  await wait(COVER_SETTLE_MS);
  expect(open()).toBeTruthy();
});

it('"Ask me later" saves the 3-day wait and closes', async () => {
  await render(<PushAsk />);
  await notificationArrives();
  await fireEvent.press(screen.getByTestId('push-ask-later'));
  expect(mockAsk.answerLater).toHaveBeenCalledTimes(1);
  expect(open()).toBeNull();
  expect(mockAsk.turnOnPush).not.toHaveBeenCalled();
});

it('"Don\'t ask again" saves it and closes', async () => {
  await render(<PushAsk />);
  await notificationArrives();
  await fireEvent.press(screen.getByTestId('push-ask-never'));
  expect(mockAsk.answerNever).toHaveBeenCalledTimes(1);
  expect(open()).toBeNull();
});

it('"Turn on" asks the phone only once the pop-up has left the screen', async () => {
  await render(<PushAsk />);
  await notificationArrives();
  await fireEvent.press(screen.getByTestId('push-ask-turn-on'));
  expect(open()).toBeNull();
  expect(mockAsk.turnOnPush).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId(`sheet-dismissed:${TITLE}`));
  expect(mockAsk.turnOnPush).toHaveBeenCalledWith('p1');
  expect(mockAsk.answerLater).not.toHaveBeenCalled();
});

it('closing it without a choice asks nothing of the phone', async () => {
  await render(<PushAsk />);
  await notificationArrives();
  await fireEvent.press(screen.getByTestId(`sheet-close:${TITLE}`));
  await fireEvent.press(screen.getByTestId(`sheet-dismissed:${TITLE}`));
  expect(mockAsk.turnOnPush).not.toHaveBeenCalled();
});
