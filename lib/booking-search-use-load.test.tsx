// lib/booking-search.ts useLoad (step A, speed): loading, data, error and
// refresh; with keepOnReload, a refresh keeps the last data on screen
// instead of going back to a skeleton. Without it, nothing changes for the
// screens that use it (payment screens among them).
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useLoad } from '@/lib/booking-search';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

/** A load whose answers the test hands out one by one. */
function deferredLoads<T>() {
  const pending: { resolve: (v: T) => void; reject: (e: Error) => void }[] = [];
  const load = jest.fn(
    () =>
      new Promise<T>((resolve, reject) => {
        pending.push({ resolve, reject });
      })
  );
  return { load, pending };
}

describe('useLoad (booking-search)', () => {
  it('loading, then the data; an error is a message', async () => {
    const { load, pending } = deferredLoads<string>();
    const { result } = await renderHook(() => useLoad('k', load));
    expect(result.current.state).toEqual({ status: 'loading' });
    await act(async () => pending[0].resolve('one'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => {
      void result.current.reload();
    });
    await act(async () => pending[1].reject(new Error('boom')));
    expect(result.current.state).toEqual({ status: 'error', message: 'boom' });
  });

  // lib/payment-in-flight asks again every 2 s while a webhook is on its
  // way: the screen keeps its data, even if one of those reads fails.
  it('refresh() keeps the last data while it loads, and if that read fails', async () => {
    const { load, pending } = deferredLoads<string>();
    const { result } = await renderHook(() => useLoad('k', load));
    await act(async () => pending[0].resolve('one'));
    await act(async () => {
      void result.current.refresh();
    });
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => pending[1].reject(new Error('boom')));
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => {
      void result.current.refresh();
    });
    await act(async () => pending[2].resolve('two'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'two' });
  });

  it('a null key loads nothing', async () => {
    const { load } = deferredLoads<string>();
    const { result } = await renderHook(() => useLoad(null, load));
    expect(load).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({ status: 'loading' });
  });

  it('by default a refresh shows loading again, as before', async () => {
    const { load, pending } = deferredLoads<string>();
    const { result } = await renderHook(() => useLoad('k', load));
    await act(async () => pending[0].resolve('one'));
    await act(async () => {
      void result.current.reload();
    });
    expect(result.current.state).toEqual({ status: 'loading' });
    await act(async () => pending[1].resolve('two'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'two' });
  });

  it('keepOnReload: a refresh keeps the last data until the new data lands', async () => {
    const { load, pending } = deferredLoads<string>();
    const { result } = await renderHook(() => useLoad('k', load, { keepOnReload: true }));
    await act(async () => pending[0].resolve('one'));
    await act(async () => {
      void result.current.reload();
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => pending[1].resolve('two'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'two' });
  });

  it('keepOnReload: a failed refresh shows the error', async () => {
    const { load, pending } = deferredLoads<string>();
    const { result } = await renderHook(() => useLoad('k', load, { keepOnReload: true }));
    await act(async () => pending[0].resolve('one'));
    await act(async () => {
      void result.current.reload();
    });
    await act(async () => pending[1].reject(new Error('boom')));
    expect(result.current.state).toEqual({ status: 'error', message: 'boom' });
  });

  it('keepOnReload: a new key (other filters, another account) starts from loading, never the old data', async () => {
    const { load, pending } = deferredLoads<string>();
    const { result, rerender } = await renderHook(({ k }: { k: string }) => useLoad(k, load, { keepOnReload: true }), {
      initialProps: { k: 'user-a' },
    });
    await act(async () => pending[0].resolve('a-data'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'a-data' });
    await rerender({ k: 'user-b' });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(result.current.state).toEqual({ status: 'loading' });
    await act(async () => pending[1].resolve('b-data'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'b-data' });
  });

  it('an answer for an old key is dropped', async () => {
    const { load, pending } = deferredLoads<string>();
    const { result, rerender } = await renderHook(({ k }: { k: string }) => useLoad(k, load, { keepOnReload: true }), {
      initialProps: { k: 'one' },
    });
    await rerender({ k: 'two' });
    await act(async () => pending[1].resolve('new'));
    await act(async () => pending[0].resolve('old'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'new' });
  });
});
