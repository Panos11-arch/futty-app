import { act, renderHook, waitFor } from '@testing-library/react-native';

import {
  markBlocked,
  markPostGone,
  refreshPostsEnabled,
  resetHiddenForTesting,
  resetPostsEnabledForTesting,
  useHiddenContent,
  usePostDefaults,
  usePostsEnabled,
  useUnderAgeViewer,
} from './use-posts';

const mockEnabled = jest.fn();
const mockDefaults = jest.fn();
const mockAdSettings = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/posts/posts', () => ({
  fetchPostsEnabled: () => mockEnabled(),
  fetchPostDefaults: () => mockDefaults(),
}));
jest.mock('@/lib/ads', () => ({ getAdSettings: () => mockAdSettings() }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});

beforeEach(() => {
  jest.clearAllMocks();
  resetPostsEnabledForTesting();
  resetHiddenForTesting();
});

describe('usePostsEnabled', () => {
  it('off until the server says on', async () => {
    let resolve: (v: boolean) => void = () => {};
    mockEnabled.mockReturnValue(new Promise<boolean>((r) => (resolve = r)));
    const { result } = await renderHook(() => usePostsEnabled());
    expect(result.current).toBe(false);
    await act(async () => resolve(true));
    expect(result.current).toBe(true);
  });

  it('stays off when the server says off', async () => {
    mockEnabled.mockResolvedValue(false);
    const { result } = await renderHook(() => usePostsEnabled());
    await waitFor(() => expect(mockEnabled).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });

  it('switching off on the server hides posts again on the next check', async () => {
    mockEnabled.mockResolvedValue(true);
    const { result } = await renderHook(() => usePostsEnabled());
    await waitFor(() => expect(result.current).toBe(true));
    mockEnabled.mockResolvedValue(false);
    await act(() => refreshPostsEnabled());
    expect(result.current).toBe(false);
  });

  it('a failure is off', async () => {
    mockEnabled.mockRejectedValue(new Error('x'));
    await expect(refreshPostsEnabled()).resolves.toBe(false);
  });
});

describe('usePostDefaults', () => {
  const defaults = { audiences: ['everyone'], defaultAudience: 'everyone', photos: true, agreed: false, guidelinesVersion: 1 };

  it('asks the server only when posts are on', async () => {
    await renderHook(() => usePostDefaults(false));
    expect(mockDefaults).not.toHaveBeenCalled();
  });

  it('loads, and I agree marks agreed', async () => {
    mockDefaults.mockResolvedValue({ data: defaults, error: null });
    const { result } = await renderHook(() => usePostDefaults(true));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    await act(async () => result.current.markAgreed());
    expect(result.current.state).toEqual({ status: 'ready', defaults: { ...defaults, agreed: true } });
  });

  it('an error', async () => {
    mockDefaults.mockResolvedValue({ data: null, error: 'account_suspended' });
    const { result } = await renderHook(() => usePostDefaults(true));
    await waitFor(() => expect(result.current.state).toEqual({ status: 'error', code: 'account_suspended' }));
  });
});

describe('useUnderAgeViewer', () => {
  it('from my_ad_settings', async () => {
    mockAdSettings.mockResolvedValue({ adsAllowed: true, underAge: false });
    const { result } = await renderHook(() => useUnderAgeViewer());
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('under 18', async () => {
    mockAdSettings.mockResolvedValue({ adsAllowed: true, underAge: true });
    const { result } = await renderHook(() => useUnderAgeViewer());
    await waitFor(() => expect(mockAdSettings).toHaveBeenCalled());
    expect(result.current).toBe(true);
  });

  it('unknown counts as under 18', async () => {
    mockAdSettings.mockResolvedValue(null);
    const { result } = await renderHook(() => useUnderAgeViewer());
    await waitFor(() => expect(mockAdSettings).toHaveBeenCalled());
    expect(result.current).toBe(true);
  });
});

describe('useHiddenContent', () => {
  it('a block and a delete reach every listener', async () => {
    const a = await renderHook(() => useHiddenContent());
    const b = await renderHook(() => useHiddenContent());
    await act(async () => markBlocked('u9'));
    await act(async () => markPostGone('p1'));
    for (const h of [a, b]) {
      expect(h.result.current.blockedIds.has('u9')).toBe(true);
      expect(h.result.current.goneIds.has('p1')).toBe(true);
      expect(h.result.current.version).toBe(2);
    }
  });
});
