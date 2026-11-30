// S20B: keeping the lock screen's next game in step, whenever the app runs.
// iPhone: register the push-to-start token; for the game in its window,
// start the Live Activity if none is running (the player opened the app or
// the booking) and register its update token; end it when there is no game,
// or the player switched it off. Android: one ongoing notification for the
// same window, scheduled for when it opens, cleared when it shouldn't show.
import { act, render } from '@testing-library/react-native';
import { AppState } from 'react-native';

import type { NextGameBooking, NextGameProps } from '@/lib/next-game';
import { clearNextGame, NextGameSync, syncNextGame, type SyncDeps } from '@/lib/next-game-sync';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const NOW = new Date('2026-12-02T12:00:00Z');
const game = (over: Partial<NextGameBooking> = {}): NextGameBooking => ({
  bookingId: 'b1',
  kickoffAt: '2026-12-02T18:00:00.000Z',
  endsAt: '2026-12-02T19:00:00.000Z',
  joinedAt: '2026-11-20T10:00:00.000Z',
  ...over,
});
const props: NextGameProps = {
  bookingId: 'b1', venue: 'Kato Park', pitch: null, format: '5-a-side',
  kickoffAt: '2026-12-02T18:00:00.000Z', endsAt: '2026-12-02T19:00:00.000Z', time: '20:00',
  paid: 8, spots: 10, weather: null, status: 'upcoming',
};

function instance(token: string | null = 'act-token') {
  const listeners: ((e: { activityId: string; pushToken: string }) => void)[] = [];
  return {
    end: jest.fn().mockResolvedValue(undefined),
    update: jest.fn().mockResolvedValue(undefined),
    getPushToken: jest.fn().mockResolvedValue(token),
    addPushTokenListener: jest.fn((l: (e: { activityId: string; pushToken: string }) => void) => {
      listeners.push(l);
      return { remove: jest.fn(() => listeners.splice(listeners.indexOf(l), 1)) };
    }),
    emit: (t: string) => listeners.forEach((l) => l({ activityId: 'a1', pushToken: t })),
  };
}

function deps(over: Partial<SyncDeps> = {}) {
  const running: ReturnType<typeof instance>[] = [];
  const started = instance();
  const d: SyncDeps = {
    platform: 'ios',
    now: () => NOW,
    fetchGames: jest.fn().mockResolvedValue([game()]),
    wanted: jest.fn().mockResolvedValue(true),
    fetchProps: jest.fn().mockResolvedValue(props),
    registerActivityToken: jest.fn().mockResolvedValue(null),
    activity: () => ({
      start: jest.fn(() => started),
      getInstances: jest.fn(() => running),
    }) as never,
    notifications: {
      setChannel: jest.fn().mockResolvedValue(undefined),
      schedule: jest.fn().mockResolvedValue('next-game'),
      cancelScheduled: jest.fn().mockResolvedValue(undefined),
      dismiss: jest.fn().mockResolvedValue(undefined),
    },
    ...over,
  };
  return { d, running, started };
}

describe('iPhone', () => {
  it('the game in its window and nothing running: starts it with the server\'s booking, opening futtyapp://next-game, and sends its token', async () => {
    const { d, started } = deps();
    const factory = { start: jest.fn(() => started), getInstances: jest.fn(() => []) };
    d.activity = () => factory as never;
    await expect(syncNextGame('me', d)).resolves.toBe('started');
    expect(d.fetchGames).toHaveBeenCalledWith('me', NOW);
    expect(d.fetchProps).toHaveBeenCalledWith('b1', NOW);
    expect(factory.start).toHaveBeenCalledWith(props, 'futtyapp://next-game');
    expect(d.registerActivityToken).toHaveBeenCalledWith('b1', 'act-token');
    // A new token later is sent too.
    started.emit('newer-token');
    expect(d.registerActivityToken).toHaveBeenLastCalledWith('b1', 'newer-token');
  });

  it('one already running (the server\'s push started it): no second one; its token is sent', async () => {
    const { d, running } = deps();
    running.push(instance('pushed-token'));
    const factory = { start: jest.fn(), getInstances: jest.fn(() => running) };
    d.activity = () => factory as never;
    await expect(syncNextGame('me', d)).resolves.toBe('running');
    expect(factory.start).not.toHaveBeenCalled();
    expect(d.registerActivityToken).toHaveBeenCalledWith('b1', 'pushed-token');
  });

  it('two running (a push and the app at once): the extra one ends at once', async () => {
    const { d, running } = deps();
    running.push(instance('one'), instance('two'));
    d.activity = () => ({ start: jest.fn(), getInstances: () => running }) as never;
    await syncNextGame('me', d);
    expect(running[0].end).not.toHaveBeenCalled();
    expect(running[1].end).toHaveBeenCalledWith('immediate');
  });

  it('no token yet: nothing sent until iOS gives one', async () => {
    const { d, running } = deps();
    const quiet = instance(null);
    running.push(quiet);
    d.activity = () => ({ start: jest.fn(), getInstances: () => running }) as never;
    await syncNextGame('me', d);
    expect(d.registerActivityToken).not.toHaveBeenCalled();
    quiet.emit('late-token');
    expect(d.registerActivityToken).toHaveBeenCalledWith('b1', 'late-token');
  });

  it('no game in its window: anything running ends; nothing starts', async () => {
    const { d, running } = deps({ fetchGames: jest.fn().mockResolvedValue([game({ endsAt: '2026-12-02T23:00:00.000Z', kickoffAt: '2026-12-02T22:00:00.000Z' })]) });
    running.push(instance());
    const factory = { start: jest.fn(), getInstances: () => running };
    d.activity = () => factory as never;
    await expect(syncNextGame('me', d)).resolves.toBe('none');
    expect(running[0].end).toHaveBeenCalledWith('immediate');
    expect(factory.start).not.toHaveBeenCalled();
  });

  it('switched off in Settings: ends it and starts nothing, without reading the games', async () => {
    const { d, running } = deps({ wanted: jest.fn().mockResolvedValue(false) });
    running.push(instance());
    d.activity = () => ({ start: jest.fn(), getInstances: () => running }) as never;
    await expect(syncNextGame('me', d)).resolves.toBe('off');
    expect(running[0].end).toHaveBeenCalledWith('immediate');
    expect(d.fetchGames).not.toHaveBeenCalled();
  });

  it('Live Activities off on the phone, or the booking unreadable: nothing, no crash', async () => {
    const { d } = deps();
    d.activity = () => ({
      start: () => {
        throw new Error('Live Activities are disabled');
      },
      getInstances: () => [],
    }) as never;
    await expect(syncNextGame('me', d)).resolves.toBe('unavailable');
    const noProps = deps({ fetchProps: jest.fn().mockResolvedValue(null) });
    noProps.d.activity = () => ({ start: jest.fn(), getInstances: () => [] }) as never;
    await expect(syncNextGame('me', noProps.d)).resolves.toBe('unavailable');
    const noFactory = deps();
    noFactory.d.activity = () => null;
    await expect(syncNextGame('me', noFactory.d)).resolves.toBe('unavailable');
  });

  it("the setting can't be read (no signal): the running activity is left alone", async () => {
    const { d, running } = deps({ wanted: jest.fn().mockResolvedValue(null) });
    running.push(instance());
    const factory = { start: jest.fn(), getInstances: () => running };
    d.activity = () => factory as never;
    await expect(syncNextGame('me', d)).resolves.toBe('unavailable');
    expect(running[0].end).not.toHaveBeenCalled();
    expect(factory.start).not.toHaveBeenCalled();
    expect(d.fetchGames).not.toHaveBeenCalled();
  });

  it('offline: nothing changes', async () => {
    const { d, running } = deps({ fetchGames: jest.fn().mockRejectedValue(new Error('offline')) });
    running.push(instance());
    d.activity = () => ({ start: jest.fn(), getInstances: () => running }) as never;
    await expect(syncNextGame('me', d)).resolves.toBe('unavailable');
    expect(running[0].end).not.toHaveBeenCalled();
  });
});

describe('Android: the ongoing notification', () => {
  const android = (over: Partial<SyncDeps> = {}) => deps({ platform: 'android', ...over }).d;

  it('the game in its window: shown now, ongoing, on its own quiet channel, opening the booking', async () => {
    const d = android();
    await expect(syncNextGame('me', d)).resolves.toBe('started');
    expect(d.notifications.setChannel).toHaveBeenCalled();
    expect(d.notifications.cancelScheduled).toHaveBeenCalled();
    expect(d.notifications.schedule).toHaveBeenCalledWith(
      { title: 'Next game', body: 'Kato Park · Today 20:00 · 8/10 paid', data: { type: 'next_game', bookingId: 'b1' } },
      null,
    );
  });

  it('the next game later: scheduled for its window (8 hours before its end)', async () => {
    const d = android({
      now: () => new Date('2026-12-02T08:00:00Z'),
      fetchGames: jest.fn().mockResolvedValue([game()]),
    });
    await syncNextGame('me', d);
    expect((d.notifications.schedule as jest.Mock).mock.calls[0][1]).toEqual(new Date('2026-12-02T11:00:00.000Z'));
  });

  it('scheduled the evening before: its words are as of when it opens ("Today", not "Tomorrow")', async () => {
    // Now: Monday 30 November, 21:00 Cyprus. The game: Tuesday 1 December, 20:00-21:00.
    const tuesday = game({ kickoffAt: '2026-12-01T18:00:00.000Z', endsAt: '2026-12-01T19:00:00.000Z' });
    const d = android({
      now: () => new Date('2026-11-30T19:00:00Z'),
      fetchGames: jest.fn().mockResolvedValue([tuesday]),
      fetchProps: jest.fn().mockResolvedValue({ ...props, kickoffAt: tuesday.kickoffAt, endsAt: tuesday.endsAt }),
    });
    await expect(syncNextGame('me', d)).resolves.toBe('started');
    expect(d.notifications.schedule).toHaveBeenCalledWith(
      { title: 'Next game', body: 'Kato Park · Today 20:00 · 8/10 paid', data: { type: 'next_game', bookingId: 'b1' } },
      // Tuesday 13:00 Cyprus: 8 hours before the end.
      new Date('2026-12-01T11:00:00.000Z'),
    );
  });

  it('no game, or switched off: cleared, nothing scheduled', async () => {
    const none = android({ fetchGames: jest.fn().mockResolvedValue([]) });
    await expect(syncNextGame('me', none)).resolves.toBe('none');
    expect(none.notifications.dismiss).toHaveBeenCalled();
    expect(none.notifications.cancelScheduled).toHaveBeenCalled();
    expect(none.notifications.schedule).not.toHaveBeenCalled();

    const off = android({ wanted: jest.fn().mockResolvedValue(false) });
    await expect(syncNextGame('me', off)).resolves.toBe('off');
    expect(off.notifications.dismiss).toHaveBeenCalled();
    expect(off.notifications.schedule).not.toHaveBeenCalled();
  });

  it("the setting can't be read (no signal): the notification is left as it is", async () => {
    const d = android({ wanted: jest.fn().mockResolvedValue(null) });
    await expect(syncNextGame('me', d)).resolves.toBe('unavailable');
    expect(d.notifications.cancelScheduled).not.toHaveBeenCalled();
    expect(d.notifications.dismiss).not.toHaveBeenCalled();
    expect(d.notifications.schedule).not.toHaveBeenCalled();
  });

  it('the booking unreadable: nothing shown', async () => {
    const d = android({ fetchProps: jest.fn().mockResolvedValue(null) });
    await expect(syncNextGame('me', d)).resolves.toBe('unavailable');
    expect(d.notifications.schedule).not.toHaveBeenCalled();
  });
});

it('web: nothing', async () => {
  const { d } = deps({ platform: 'web' });
  await expect(syncNextGame('me', d)).resolves.toBe('unavailable');
  expect(d.fetchGames).not.toHaveBeenCalled();
});

describe('<NextGameSync />', () => {
  it('syncs on mount and each time the app comes back; sends the push-to-start token; stops when unmounted', async () => {
    const sync = jest.fn().mockResolvedValue('none');
    const registerStart = jest.fn().mockResolvedValue(null);
    let startListener: ((token: string) => void) | null = null;
    const startSub = { remove: jest.fn() };
    const appStateListeners: ((s: string) => void)[] = [];
    const appSub = { remove: jest.fn() };
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, l) => {
      appStateListeners.push(l as (s: string) => void);
      return appSub as never;
    });

    const view = await render(
      <NextGameSync
        profileId="me"
        sync={sync}
        registerStartToken={registerStart}
        addPushToStartTokenListener={(l) => {
          startListener = l;
          return startSub as never;
        }}
      />,
    );
    expect(sync).toHaveBeenCalledWith('me');
    await act(async () => startListener?.('start-token'));
    expect(registerStart).toHaveBeenCalledWith('start-token');
    await act(async () => appStateListeners.forEach((l) => l('background')));
    expect(sync).toHaveBeenCalledTimes(1);
    await act(async () => appStateListeners.forEach((l) => l('active')));
    expect(sync).toHaveBeenCalledTimes(2);
    await act(async () => view.unmount());
    expect(startSub.remove).toHaveBeenCalled();
    expect(appSub.remove).toHaveBeenCalled();
  });

  it('signed out: nothing', async () => {
    const sync = jest.fn();
    await render(<NextGameSync profileId={null} sync={sync} registerStartToken={jest.fn()} addPushToStartTokenListener={jest.fn()} />);
    expect(sync).not.toHaveBeenCalled();
  });
});

// Anghelo's review: the last player's game never stays on this phone.
describe('a new player on this phone', () => {
  const noListeners = { registerStartToken: jest.fn().mockResolvedValue(null), addPushToStartTokenListener: () => null };

  it('first mount with a player: nothing is cleared (a push-started activity stays)', async () => {
    const clear = jest.fn().mockResolvedValue(undefined);
    const sync = jest.fn().mockResolvedValue('running');
    await render(<NextGameSync profileId="a" sync={sync} clear={clear} {...noListeners} />);
    expect(clear).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledWith('a');
  });

  it('signed out: cleared, and nothing syncs', async () => {
    const clear = jest.fn().mockResolvedValue(undefined);
    const sync = jest.fn().mockResolvedValue('running');
    const view = await render(<NextGameSync profileId="a" sync={sync} clear={clear} {...noListeners} />);
    sync.mockClear();
    await act(async () => view.rerender(<NextGameSync profileId={null} sync={sync} clear={clear} {...noListeners} />));
    expect(clear).toHaveBeenCalledTimes(1);
    expect(sync).not.toHaveBeenCalled();
  });

  it("player A, then player B: cleared before B syncs; A's activity is never registered under B's booking", async () => {
    const order: string[] = [];
    const running: ReturnType<typeof instance>[] = [];
    const aActivity = instance('a-token');
    const factory = {
      start: jest.fn(() => {
        running.push(aActivity);
        return aActivity;
      }),
      getInstances: jest.fn(() => [...running]),
    };
    aActivity.end.mockImplementation(async () => {
      running.splice(running.indexOf(aActivity), 1);
    });
    const register = jest.fn().mockResolvedValue(null);
    const { d } = deps({
      registerActivityToken: register,
      fetchGames: jest.fn(async (id: string) => (id === 'a' ? [game({ bookingId: 'ba' })] : [game({ bookingId: 'bb' })])),
      fetchProps: jest.fn(async (bookingId: string) => ({ ...props, bookingId })),
    });
    d.activity = () => factory as never;
    const sync = (id: string) => {
      order.push('sync ' + id);
      return syncNextGame(id, d);
    };
    const clear = () => {
      order.push('clear');
      return clearNextGame(d);
    };

    const view = await render(<NextGameSync profileId="a" sync={sync} clear={clear} {...noListeners} />);
    await act(async () => undefined);
    expect(register).toHaveBeenCalledWith('ba', 'a-token');

    const bActivity = instance('b-token');
    factory.start.mockImplementation(() => {
      running.push(bActivity);
      return bActivity;
    });
    await act(async () => view.rerender(<NextGameSync profileId="b" sync={sync} clear={clear} {...noListeners} />));
    await act(async () => undefined);

    expect(order).toEqual(['sync a', 'clear', 'sync b']);
    expect(aActivity.end).toHaveBeenCalledWith('immediate');
    expect(register).toHaveBeenCalledWith('bb', 'b-token');
    expect(register).not.toHaveBeenCalledWith('bb', 'a-token');
    // A late token from A's activity goes nowhere.
    register.mockClear();
    aActivity.emit('a-late');
    expect(register).not.toHaveBeenCalled();
  });
});

describe('clearNextGame', () => {
  it('iPhone: ends every NextGame and removes the token listener', async () => {
    const running = [instance('one'), instance('two')];
    const { d } = deps();
    d.activity = () => ({ start: jest.fn(() => running[0]), getInstances: () => running }) as never;
    const register = d.registerActivityToken as jest.Mock;
    await syncNextGame('me', d);
    await clearNextGame(d);
    expect(running[0].end).toHaveBeenCalledWith('immediate');
    expect(running[1].end).toHaveBeenCalledWith('immediate');
    register.mockClear();
    running[0].emit('late');
    expect(register).not.toHaveBeenCalled();
  });

  it('Android: cancels the scheduled notification and dismisses the shown one', async () => {
    const { d } = deps({ platform: 'android' });
    await clearNextGame(d);
    expect(d.notifications.cancelScheduled).toHaveBeenCalled();
    expect(d.notifications.dismiss).toHaveBeenCalled();
  });

  it('never throws: an old build without the module, or everything failing', async () => {
    const { d } = deps();
    d.activity = () => null;
    await expect(clearNextGame(d)).resolves.toBeUndefined();
    d.activity = () => {
      throw new Error('Cannot find native module ExpoWidgets');
    };
    await expect(clearNextGame(d)).resolves.toBeUndefined();
    const broken = instance();
    broken.end.mockRejectedValue(new Error('gone'));
    d.activity = () => ({ start: jest.fn(), getInstances: () => [broken] }) as never;
    await expect(clearNextGame(d)).resolves.toBeUndefined();
    const android = deps({ platform: 'android' }).d;
    (android.notifications.cancelScheduled as jest.Mock).mockRejectedValue(new Error('x'));
    (android.notifications.dismiss as jest.Mock).mockRejectedValue(new Error('x'));
    await expect(clearNextGame(android)).resolves.toBeUndefined();
  });
});
