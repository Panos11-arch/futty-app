import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo, Modal } from 'react-native';
import { router } from 'expo-router';

import { NewSheet } from '@/components/community/new-sheet';
import { Sheet } from '@/components/ui/sheet';
import { loadWithFile } from '@/components/ui/test-utils';

loadWithFile(Modal, Sheet);

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

/** Community owns the + sheet's visibility, as app/(tabs)/community.tsx does. */
function Harness({ onNewTeam, postsOn = false }: { onNewTeam: () => void; postsOn?: boolean }) {
  const [open, setOpen] = useState(true);
  return <NewSheet visible={open} onClose={() => setOpen(false)} onNewTeam={onNewTeam} postsOn={postsOn} />;
}

describe.each([false, true])('NewSheet (Reduce Motion %s)', (reduceMotion) => {
  beforeEach(() => {
    jest.mocked(router.push).mockClear();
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

  // iOS can't present the New team sheet while this one is still on screen
  // (29 November e2e run, and Panos's iPhone): it opens once this one is gone.
  it('opens New team only once the + sheet has left the screen', async () => {
    const onNewTeam = jest.fn();
    await render(<Harness onNewTeam={onNewTeam} />);
    await settle();
    await fireEvent.press(screen.getByTestId('community-new-team'));
    if (!reduceMotion) expect(onNewTeam).not.toHaveBeenCalled();
    await settle();
    expect(screen.queryByTestId('community-new-team')).toBeNull();
    expect(onNewTeam).toHaveBeenCalledTimes(1);
  });

  // The same for every row (S7b's New post and Squad post): nothing opens
  // while the + sheet is still on screen.
  it.each([
    [false, 'community-new-post', '/my-bookings'],
    [true, 'community-new-post', '/post/new'],
    [true, 'community-new-squad-post', '/my-bookings'],
  ])('posts on %s: %s opens %s once the + sheet has gone', async (postsOn, testID, href) => {
    const onNewTeam = jest.fn();
    await render(<Harness onNewTeam={onNewTeam} postsOn={postsOn} />);
    await settle();
    await fireEvent.press(screen.getByTestId(testID));
    if (!reduceMotion) expect(router.push).not.toHaveBeenCalled();
    await settle();
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith(href);
    expect(onNewTeam).not.toHaveBeenCalled();
  });

  it('closing it any other way opens nothing', async () => {
    const onNewTeam = jest.fn();
    await render(<Harness onNewTeam={onNewTeam} />);
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await settle();
    expect(onNewTeam).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});
