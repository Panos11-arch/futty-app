import { act, renderHook } from '@testing-library/react-native';

import {
  CHECK_EVERY_MS,
  CHECKS,
  clearShareInFlight,
  FORGET_AFTER_MS,
  isAlreadyPaid,
  isShareInFlight,
  markShareInFlight,
  resetSharesInFlight,
  settleShareInFlight,
  usePaymentConfirmation,
  useSharesInFlight,
} from './payment-in-flight';

beforeEach(() => resetSharesInFlight());

describe('shares in flight (the app’s memory only)', () => {
  it('remembers a share until it is cleared', () => {
    expect(isShareInFlight('s1')).toBe(false);
    markShareInFlight('s1');
    expect(isShareInFlight('s1')).toBe(true);
    clearShareInFlight('s1');
    expect(isShareInFlight('s1')).toBe(false);
  });

  it('is cleared only once the server no longer says pending', () => {
    markShareInFlight('s1');
    settleShareInFlight('s1', 'pending');
    expect(isShareInFlight('s1')).toBe(true);
    settleShareInFlight('s1', 'authorized');
    expect(isShareInFlight('s1')).toBe(false);
  });

  it('nothing to remember without a share', () => {
    markShareInFlight(null);
    expect(isShareInFlight(null)).toBe(false);
  });

  it('screens re-render when a share is remembered or cleared', async () => {
    const { result } = await renderHook(() => useSharesInFlight());
    expect(result.current.has('s1')).toBe(false);
    await act(async () => markShareInFlight('s1'));
    expect(result.current.has('s1')).toBe(true);
    await act(async () => clearShareInFlight('s1'));
    expect(result.current.has('s1')).toBe(false);
  });
});

// A payment that silently failed must not hide Pay for ever: a share is
// forgotten 3 minutes after it was marked. Pay is safe again: if Stripe has
// it, create-share-payment answers already_paid and it is marked again.
describe('forgotten after 3 minutes', () => {
  beforeEach(() => jest.useFakeTimers({ now: new Date('2026-12-11T18:00:00Z') }));
  afterEach(() => jest.useRealTimers());

  it('marked: in flight; 3 minutes later: not; marked again (already_paid): in flight', async () => {
    expect(FORGET_AFTER_MS).toBe(3 * 60_000);
    const { result } = await renderHook(() => useSharesInFlight());
    await act(async () => markShareInFlight('s1'));
    expect(isShareInFlight('s1')).toBe(true);
    expect(result.current.has('s1')).toBe(true);

    await act(async () => jest.advanceTimersByTime(FORGET_AFTER_MS - 1));
    expect(isShareInFlight('s1')).toBe(true);
    await act(async () => jest.advanceTimersByTime(1));
    expect(isShareInFlight('s1')).toBe(false);
    expect(result.current.has('s1')).toBe(false);

    await act(async () => markShareInFlight('s1'));
    expect(isShareInFlight('s1')).toBe(true);
    expect(result.current.has('s1')).toBe(true);
  });

  it('marking again starts the 3 minutes again', async () => {
    markShareInFlight('s1');
    jest.advanceTimersByTime(2 * 60_000);
    markShareInFlight('s1');
    jest.advanceTimersByTime(2 * 60_000);
    expect(isShareInFlight('s1')).toBe(true);
    jest.advanceTimersByTime(60_000);
    expect(isShareInFlight('s1')).toBe(false);
  });

  it('older than 3 minutes is not in flight even if no timer ran (the app was asleep)', () => {
    markShareInFlight('s1');
    jest.setSystemTime(new Date('2026-12-11T18:03:00Z'));
    expect(isShareInFlight('s1')).toBe(false);
  });
});

describe('already_paid', () => {
  it('is the server saying Stripe already has the payment', () => {
    expect(isAlreadyPaid({ status: 'error', message: 'x', code: 'already_paid' })).toBe(true);
    expect(isAlreadyPaid({ status: 'error', message: 'x', code: 'player_in_debt' })).toBe(false);
    expect(isAlreadyPaid({ status: 'paid' })).toBe(false);
  });
});

describe('usePaymentConfirmation', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  // The order screen's numbers (app/venue/order-sent.tsx): every 2 s, 6 times.
  it('asks the server again every 2 s, 6 times, then says not confirmed yet', async () => {
    expect([CHECK_EVERY_MS, CHECKS]).toEqual([2000, 6]);
    const refresh = jest.fn();
    const { result } = await renderHook(() => usePaymentConfirmation(true, refresh));
    expect(result.current.phase).toBe('confirming');
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS * CHECKS));
    expect(refresh).toHaveBeenCalledTimes(CHECKS);
    expect(result.current.phase).toBe('confirming');
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS));
    expect(result.current.phase).toBe('not_confirmed');
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS * 10));
    expect(refresh).toHaveBeenCalledTimes(CHECKS);
  });

  it('Try again asks at once and starts over', async () => {
    const refresh = jest.fn();
    const { result } = await renderHook(() => usePaymentConfirmation(true, refresh));
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS * (CHECKS + 1)));
    refresh.mockClear();
    await act(async () => result.current.retry());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('confirming');
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS * CHECKS));
    expect(refresh).toHaveBeenCalledTimes(1 + CHECKS);
  });

  it('asks nothing while no payment is in flight, and stops once it lands', async () => {
    const refresh = jest.fn();
    const { rerender } = await renderHook(({ active }: { active: boolean }) => usePaymentConfirmation(active, refresh), {
      initialProps: { active: false },
    });
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS * 3));
    expect(refresh).not.toHaveBeenCalled();
    await rerender({ active: true });
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS));
    expect(refresh).toHaveBeenCalledTimes(1);
    await rerender({ active: false });
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS * 3));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
