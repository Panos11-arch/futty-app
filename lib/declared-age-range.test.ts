import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { renderHook, waitFor } from '@testing-library/react-native';

import { maybeReportAgeRange, useAgeRangeCheck } from './declared-age-range';

const mockRequest = jest.fn();
const mockRpc = jest.fn();
const mockSession = jest.fn();
jest.mock('@/modules/declared-age-range', () => ({ requestDeclaredAgeRange: () => mockRequest() }));
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a), auth: { getSession: () => mockSession() } },
}));

// 29 Nov 2026, 10:00 in Cyprus (08:00 UTC).
const DAY1 = new Date('2026-11-29T08:00:00Z');
// 23:30 UTC on 29 Nov is already 30 Nov in Cyprus.
const DAY2 = new Date('2026-11-29T23:30:00Z');

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockRpc.mockResolvedValue({ data: 'match', error: null });
  Platform.OS = 'ios';
});

describe('maybeReportAgeRange', () => {
  it('shared: reports the range with the platform as source', async () => {
    mockRequest.mockResolvedValue({ status: 'shared', lower: 14, upper: 17 });
    await expect(maybeReportAgeRange('u1', DAY1)).resolves.toBe('reported');
    expect(mockRpc).toHaveBeenCalledWith('report_declared_age_range', { p_lower: 14, p_upper: 17, p_source: 'ios' });
  });

  it('Android is the android source', async () => {
    Platform.OS = 'android';
    mockRequest.mockResolvedValue({ status: 'shared', lower: 18, upper: null });
    await maybeReportAgeRange('u1', DAY1);
    expect(mockRpc).toHaveBeenCalledWith('report_declared_age_range', { p_lower: 18, p_upper: null, p_source: 'android' });
  });

  it('a range with no lower bound starts at 0 (the server needs one)', async () => {
    mockRequest.mockResolvedValue({ status: 'shared', lower: null, upper: 13 });
    await maybeReportAgeRange('u1', DAY1);
    expect(mockRpc).toHaveBeenCalledWith('report_declared_age_range', { p_lower: 0, p_upper: 13, p_source: 'ios' });
  });

  it.each([
    [{ status: 'declined' }],
    [{ status: 'unavailable', reason: 'module_missing' }],
    [{ status: 'unavailable', reason: 'native_error' }],
  ])('anything but shared: nothing is sent (%j)', async (answer) => {
    mockRequest.mockResolvedValue(answer);
    await expect(maybeReportAgeRange('u1', DAY1)).resolves.toBe('nothing');
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('at most once a Cyprus day per player, whatever the answer', async () => {
    mockRequest.mockResolvedValue({ status: 'declined' });
    await maybeReportAgeRange('u1', DAY1);
    await expect(maybeReportAgeRange('u1', DAY1)).resolves.toBe('skipped');
    expect(mockRequest).toHaveBeenCalledTimes(1);
    // The next Cyprus day asks again.
    await maybeReportAgeRange('u1', DAY2);
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('another player on the same phone is asked on the same day', async () => {
    mockRequest.mockResolvedValue({ status: 'declined' });
    await maybeReportAgeRange('u1', DAY1);
    await maybeReportAgeRange('u2', DAY1);
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('two calls at once ask once', async () => {
    mockRequest.mockResolvedValue({ status: 'declined' });
    await Promise.all([maybeReportAgeRange('u1', DAY1), maybeReportAgeRange('u1', DAY1)]);
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('never throws: a server error, a storage error', async () => {
    mockRequest.mockResolvedValue({ status: 'shared', lower: 18, upper: null });
    mockRpc.mockRejectedValue(new Error('offline'));
    await expect(maybeReportAgeRange('u1', DAY1)).resolves.toBe('nothing');
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    await expect(maybeReportAgeRange('u3', DAY1)).resolves.toBeDefined();
  });

  it('signed out: nothing', async () => {
    await expect(maybeReportAgeRange(null, DAY1)).resolves.toBe('skipped');
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('useAgeRangeCheck', () => {
  it('asks once for the signed-in player when Home opens', async () => {
    mockSession.mockResolvedValue({ data: { session: { user: { id: 'u-home' } } } });
    mockRequest.mockResolvedValue({ status: 'declined' });
    await renderHook(() => useAgeRangeCheck());
    await waitFor(() => expect(mockRequest).toHaveBeenCalledTimes(1));
  });

  it('no session or a broken auth client: nothing, never a throw', async () => {
    mockSession.mockResolvedValueOnce({ data: { session: null } });
    await renderHook(() => useAgeRangeCheck());
    mockSession.mockRejectedValueOnce(new Error('x'));
    await renderHook(() => useAgeRangeCheck());
    await waitFor(() => expect(mockSession).toHaveBeenCalledTimes(2));
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
