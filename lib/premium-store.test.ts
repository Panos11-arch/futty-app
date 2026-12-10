import { endConnection, fetchProducts, initConnection } from 'expo-iap';

import {
  holdStore,
  noteStorePrices,
  resetPremiumStoreForTests,
  startStore,
  storeEnded,
  storePriceFor,
  subscribeStorePrices,
} from '@/lib/premium-store';

jest.mock('expo-iap', () => ({
  initConnection: jest.fn(),
  endConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(),
}));

const init = initConnection as jest.Mock;
const end = endConnection as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  resetPremiumStoreForTests();
  init.mockResolvedValue(true);
});

describe('startStore', () => {
  it('connects once for every caller, even callers at the same time', async () => {
    const results = await Promise.all([startStore(), startStore(), startStore()]);
    expect(results).toEqual([true, true, true]);
    await startStore();
    expect(init).toHaveBeenCalledTimes(1);
  });

  it('a failed connection is not kept: the next caller tries again', async () => {
    init.mockRejectedValueOnce(new Error('no store'));
    await expect(startStore()).rejects.toThrow('no store');
    await expect(startStore()).resolves.toBe(true);
    expect(init).toHaveBeenCalledTimes(2);
  });

  it('a store that answers "not connected" is not kept either', async () => {
    init.mockResolvedValueOnce(false);
    await expect(startStore()).resolves.toBe(false);
    await expect(startStore()).resolves.toBe(true);
    expect(init).toHaveBeenCalledTimes(2);
  });

  it('once the connection has ended, the next caller connects again instead of reusing it', async () => {
    await startStore();
    storeEnded();
    await startStore();
    expect(init).toHaveBeenCalledTimes(2);
  });
});

describe('holdStore', () => {
  it('ends the connection when the last holder lets go, and the next caller reconnects', async () => {
    const releaseAccount = holdStore();
    const releasePlans = holdStore();
    await startStore();
    releasePlans();
    expect(end).not.toHaveBeenCalled();
    releaseAccount();
    expect(end).toHaveBeenCalledTimes(1);
    await startStore();
    expect(init).toHaveBeenCalledTimes(2);
  });

  it('letting go twice counts once', () => {
    const releaseA = holdStore();
    const releaseB = holdStore();
    releaseA();
    releaseA();
    expect(end).not.toHaveBeenCalled();
    releaseB();
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('an endConnection that fails is not thrown at the screen', async () => {
    end.mockRejectedValueOnce(new Error('gone'));
    holdStore()();
    await Promise.resolve();
    expect(end).toHaveBeenCalledTimes(1);
  });
});

describe('store prices', () => {
  it('keeps the store\'s display price per product and tells subscribers', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeStorePrices(listener);
    expect(storePriceFor('premium_monthly_v2')).toBeNull();
    noteStorePrices([{ id: 'premium_monthly_v2', displayPrice: '5,99 €' }]);
    expect(storePriceFor('premium_monthly_v2')).toBe('5,99 €');
    expect(listener).toHaveBeenCalledTimes(1);
    noteStorePrices([{ id: 'premium_monthly_v2', displayPrice: '5,99 €' }]);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    noteStorePrices([{ id: 'premium_monthly_v2', displayPrice: '6,49 €' }]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('ignores products with no display price', () => {
    noteStorePrices([{ id: 'premium_monthly_v2' }, { id: 'x', displayPrice: null }]);
    expect(storePriceFor('premium_monthly_v2')).toBeNull();
    expect(storePriceFor('x')).toBeNull();
  });

  it('does not use fetchProducts itself', () => {
    expect(fetchProducts).not.toHaveBeenCalled();
  });
});
