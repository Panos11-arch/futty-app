// Reload when the connection comes back (12 December): only a part that
// showed an error, or the screen in view; never on the first render.
import { renderHook } from '@testing-library/react-native';

import { useReloadOnReconnect } from './use-reload-on-reconnect';

let mockReconnects = 0;
let mockNoProvider = false;
jest.mock('@/lib/auth', () => ({
  useAuth: () => {
    if (mockNoProvider) throw new Error('useAuth must be used inside an <AuthProvider>.');
    return { reconnects: mockReconnects };
  },
}));

// useIsFocused: whether the screen is in view.
let mockFocused = true;
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused }));

beforeEach(() => {
  mockReconnects = 0;
  mockFocused = true;
  mockNoProvider = false;
});

it('the screen in view reloads when the connection comes back, once per return', async () => {
  const reload = jest.fn();
  const view = await renderHook(() => useReloadOnReconnect(reload));
  expect(reload).not.toHaveBeenCalled();
  await view.rerender({});
  expect(reload).not.toHaveBeenCalled();
  mockReconnects = 1;
  await view.rerender({});
  expect(reload).toHaveBeenCalledTimes(1);
  await view.rerender({});
  expect(reload).toHaveBeenCalledTimes(1);
  mockReconnects = 2;
  await view.rerender({});
  expect(reload).toHaveBeenCalledTimes(2);
});

it('a screen out of view with good data stays as it is', async () => {
  const reload = jest.fn();
  const view = await renderHook(() => useReloadOnReconnect(reload));
  mockFocused = false;
  await view.rerender({});
  mockReconnects = 1;
  await view.rerender({});
  expect(reload).not.toHaveBeenCalled();
});

it('a part that showed an error reloads even out of view', async () => {
  mockFocused = false;
  const reload = jest.fn();
  const view = await renderHook(({ failed }: { failed: boolean }) => useReloadOnReconnect(reload, { failed }), {
    initialProps: { failed: true },
  });
  mockReconnects = 1;
  await view.rerender({ failed: true });
  expect(reload).toHaveBeenCalledTimes(1);
});

it('outside an AuthProvider (a part rendered on its own): nothing happens, nothing throws', async () => {
  mockNoProvider = true;
  const reload = jest.fn();
  const view = await renderHook(() => useReloadOnReconnect(reload, { failed: true }));
  await view.rerender({});
  expect(reload).not.toHaveBeenCalled();
});

it('no signal yet (an old auth mock): nothing happens', async () => {
  const reload = jest.fn();
  mockReconnects = undefined as unknown as number;
  const view = await renderHook(() => useReloadOnReconnect(reload));
  await view.rerender({});
  expect(reload).not.toHaveBeenCalled();
});
