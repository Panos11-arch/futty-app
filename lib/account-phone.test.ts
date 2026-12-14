// Player phone numbers (spec 13 "Moving bookings, refunds until kickoff and
// phone numbers", section 1): the mobile is required. An existing player
// without one is asked once before their next booking or join, and the
// server's phone_required opens the same ask.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) } }));

type Answer = { data: unknown; error: { message: string } | null };
const mockState = {
  userId: 'u1' as string | null,
  select: { data: { phone: null }, error: null } as Answer,
  update: { data: null, error: null } as Answer,
  updates: [] as { fields: Record<string, unknown>; id: string }[],
};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () =>
        Promise.resolve({ data: { session: mockState.userId ? { user: { id: mockState.userId } } : null } }),
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(mockState.select) }) }),
      update: (fields: Record<string, unknown>) => ({
        eq: (_col: string, id: string) => {
          mockState.updates.push({ fields, id });
          return Promise.resolve(mockState.update);
        },
      }),
    }),
  },
}));

import {
  ensurePhone,
  forgetPhone,
  isPhoneRequired,
  noticePhoneRequired,
  PHONE_ASK_PATH,
  phoneEntryError,
  phoneRequiredLine,
  savePhone,
} from '@/lib/account-phone';
import { COUNTRIES, DEFAULT_COUNTRY } from '@/lib/countries';

beforeEach(() => {
  mockPush.mockClear();
  mockState.userId = 'u1';
  mockState.select = { data: { phone: null }, error: null };
  mockState.update = { data: null, error: null };
  mockState.updates = [];
  forgetPhone();
});

describe('ensurePhone', () => {
  it('asks a player with no mobile, and holds the booking back', async () => {
    await expect(ensurePhone()).resolves.toBe(false);
    expect(mockPush).toHaveBeenCalledWith(PHONE_ASK_PATH);
  });

  it('lets a player with a mobile through, without asking', async () => {
    mockState.select = { data: { phone: '+357 99123456' }, error: null };
    await expect(ensurePhone()).resolves.toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('treats a blank number as none', async () => {
    mockState.select = { data: { phone: '  ' }, error: null };
    await expect(ensurePhone()).resolves.toBe(false);
  });

  it('lets the server decide when the profile can’t be read', async () => {
    mockState.select = { data: null, error: { message: 'offline' } };
    await expect(ensurePhone()).resolves.toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('asks once: after saving, it doesn’t read or ask again', async () => {
    await expect(savePhone(DEFAULT_COUNTRY, '99123456')).resolves.toBeNull();
    mockState.select = { data: { phone: null }, error: null };
    await expect(ensurePhone()).resolves.toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('forgets the answer for another player on this phone', async () => {
    await savePhone(DEFAULT_COUNTRY, '99123456');
    mockState.userId = 'u2';
    await expect(ensurePhone()).resolves.toBe(false);
  });
});

describe('phone_required from the server', () => {
  it('is recognised in any message', () => {
    expect(isPhoneRequired('phone_required')).toBe(true);
    expect(isPhoneRequired('pitch_not_free')).toBe(false);
    expect(isPhoneRequired(null)).toBe(false);
  });

  it('opens the ask and returns its line', () => {
    expect(noticePhoneRequired('phone_required')).toBe(true);
    expect(mockPush).toHaveBeenCalledWith(PHONE_ASK_PATH);
    expect(phoneRequiredLine()).toBe('Add your mobile so the venue can reach you');
  });

  it('does nothing for another error', () => {
    expect(noticePhoneRequired('pitch_not_free')).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

// Retest 14 December, item 1: the venue page's payment sheet opens the ask
// itself, after the sheet has closed (and holds the booking to continue).
describe('a caller that opens the ask itself', () => {
  it('ensurePhone: the caller\'s ask in place of the screen push', async () => {
    const ask = jest.fn();
    await expect(ensurePhone(ask)).resolves.toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('phone_required from the server: the same', () => {
    const ask = jest.fn();
    expect(noticePhoneRequired('phone_required', ask)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(noticePhoneRequired('pitch_not_free', ask)).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe('savePhone', () => {
  it('saves the number as the picker writes it, on the player’s own profile', async () => {
    await expect(savePhone(DEFAULT_COUNTRY, '99123456')).resolves.toBeNull();
    expect(mockState.updates).toEqual([{ fields: { phone: '+357 99123456' }, id: 'u1' }]);
  });

  it('needs a number, of the country’s length', async () => {
    await expect(savePhone(DEFAULT_COUNTRY, '')).resolves.toBe('Enter your mobile.');
    await expect(savePhone(DEFAULT_COUNTRY, '9912')).resolves.toBe('Cyprus numbers should be 8 digits.');
    expect(mockState.updates).toEqual([]);
  });

  it('says another account uses it', async () => {
    mockState.update = { data: null, error: { message: 'phone_taken' } };
    await expect(savePhone(DEFAULT_COUNTRY, '99123456')).resolves.toBe('Another Futty account already uses this mobile.');
  });

  it('never shows the server’s own words', async () => {
    mockState.update = { data: null, error: { message: 'permission denied for table profiles' } };
    await expect(savePhone(DEFAULT_COUNTRY, '99123456')).resolves.toBe('Something went wrong. Try again.');
  });
});

describe('phoneEntryError', () => {
  it('requires a number and checks its length', () => {
    const gb = COUNTRIES.find((c) => c.iso2 === 'GB')!;
    expect(phoneEntryError(DEFAULT_COUNTRY, ' ')).toBe('Enter your mobile.');
    expect(phoneEntryError(gb, '7700900123')).toBeNull();
    expect(phoneEntryError(gb, '77009')).toBe('United Kingdom numbers should be 10 digits.');
  });
});
