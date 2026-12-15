// Players' phone numbers on the venue dashboard (spec 13 "Moving bookings,
// refunds until kickoff and phone numbers", section 1; spec 05 section 18):
// read from venue_booking_phones each time, Call for every player the server
// returns, WhatsApp for an adult with an international number only.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { callUrl, displayPhone, fetchBookingPhones, useBookingPhones, whatsAppUrl, type BookingPhone } from '@/lib/venue-phones';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

const nikos: BookingPhone = {
  booking_id: 'b1',
  profile_id: 'u1',
  name: 'Nikos',
  phone: '+357 99 123456',
  is_minor: false,
  is_booker: true,
};

beforeEach(() => mockRpc.mockReset());

describe('fetchBookingPhones', () => {
  it('asks venue_booking_phones for one booking at one venue, ids only', async () => {
    mockRpc.mockResolvedValue({ data: [nikos], error: null });
    expect(await fetchBookingPhones('v1', 'b1')).toEqual({ data: [nikos] });
    expect(mockRpc).toHaveBeenCalledWith('venue_booking_phones', { p_venue_id: 'v1', p_booking_id: 'b1' });
  });

  it('an error, a non-list or a thrown call is a failure', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    expect(await fetchBookingPhones('v1', 'b1')).toEqual({ error: true });
    mockRpc.mockResolvedValueOnce({ data: {}, error: null });
    expect(await fetchBookingPhones('v1', 'b1')).toEqual({ error: true });
    mockRpc.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchBookingPhones('v1', 'b1')).toEqual({ error: true });
    mockRpc.mockResolvedValueOnce(undefined);
    expect(await fetchBookingPhones('v1', 'b1')).toEqual({ error: true });
  });

  it('drops a row without a number', async () => {
    mockRpc.mockResolvedValue({ data: [nikos, { ...nikos, profile_id: 'u2', phone: '  ' }, { ...nikos, profile_id: 'u3', phone: null }], error: null });
    expect(await fetchBookingPhones('v1', 'b1')).toEqual({ data: [nikos] });
  });
});

// Bug hunt 15 December: the booker card showed «+35799000001»; the dialer
// and the venue's settings write «+357 99 000001». Spaces that never break.
describe('displayPhone', () => {
  const NB = '\u00A0';
  it.each([
    ['+35799000001', `+357${NB}99${NB}000001`],
    ['+357 99000001', `+357${NB}99${NB}000001`],
    ['+357 99 555 000', `+357${NB}99${NB}555000`],
    ['+306912345678', `+30${NB}6912345678`],
    ['+447700900123', `+44${NB}7700900123`],
  ])('%s is written %s', (stored, shown) => {
    expect(displayPhone(stored)).toBe(shown);
  });

  it('a number with no country code, or one we don’t know, stays as typed', () => {
    expect(displayPhone('99000001')).toBe('99000001');
    expect(displayPhone('+99912345')).toBe('+99912345');
    expect(displayPhone('  ')).toBe('');
  });
});

describe('callUrl', () => {
  it('is a tel: link without spaces, brackets or dashes', () => {
    expect(callUrl('+357 99-123 456')).toBe('tel:+35799123456');
    expect(callUrl('(99) 123456')).toBe('tel:99123456');
  });
});

describe('whatsAppUrl', () => {
  it('is a wa.me link with the international number as digits', () => {
    expect(whatsAppUrl('+357 99 123456')).toBe('https://wa.me/35799123456');
    expect(whatsAppUrl('+44 7700 900123')).toBe('https://wa.me/447700900123');
  });

  it('gives a Cyprus number typed without a code +357, as the WhatsApp settings do', () => {
    expect(whatsAppUrl('99123456')).toBe('https://wa.me/35799123456');
    expect(whatsAppUrl('0035799123456')).toBe('https://wa.me/35799123456');
  });

  it('is null for a number with no country code (Call only)', () => {
    expect(whatsAppUrl('7700900123')).toBeNull();
    expect(whatsAppUrl('+')).toBeNull();
  });
});

describe('useBookingPhones', () => {
  it('loads, then keys each number by player', async () => {
    mockRpc.mockResolvedValue({ data: [nikos], error: null });
    const { result } = await renderHook(() => useBookingPhones('v1', 'b1'));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    const state = result.current.state;
    expect(state.status === 'ready' && state.byProfile.get('u1')).toEqual(nikos);
  });

  it('starts loading, says when it failed and reads again on Try again', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    const { result } = await renderHook(() => useBookingPhones('v1', 'b1'));
    await waitFor(() => expect(result.current.state.status).toBe('error'));
    mockRpc.mockResolvedValueOnce({ data: [nikos], error: null });
    await act(() => result.current.reload());
    expect(result.current.state.status).toBe('ready');
    expect(mockRpc).toHaveBeenCalledTimes(2);
  });

  it('reads nothing when off (a cancelled booking)', async () => {
    const { result } = await renderHook(() => useBookingPhones('v1', 'b1', false));
    expect(result.current.state.status).toBe('off');
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('keeps nothing between screens: opening again reads the server again', async () => {
    mockRpc.mockResolvedValue({ data: [nikos], error: null });
    const first = await renderHook(() => useBookingPhones('v1', 'b1'));
    await waitFor(() => expect(first.result.current.state.status).toBe('ready'));
    first.unmount();
    const second = await renderHook(() => useBookingPhones('v1', 'b1'));
    expect(second.result.current.state.status).toBe('loading');
    await waitFor(() => expect(second.result.current.state.status).toBe('ready'));
    expect(mockRpc).toHaveBeenCalledTimes(2);
  });
});
