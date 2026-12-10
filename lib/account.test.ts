import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { deleteErrorWords, deleteMyAccount } from '@/lib/account';
import { i18n } from '@/lib/i18n';

const mockGetUser = jest.fn();
const mockInvoke = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => mockGetUser() },
    functions: { invoke: (...args: unknown[]) => mockInvoke(...args) },
  },
}));

const mockGetAppleDeletionCode = jest.fn();
jest.mock('@/lib/auth-providers', () => ({
  getAppleDeletionCode: () => mockGetAppleDeletionCode(),
}));

jest.mock('@/lib/edge-functions', () => ({
  ...jest.requireActual('@/lib/edge-functions'),
  readFunctionError: (error: { message: string; body?: Record<string, unknown> }) =>
    Promise.resolve({
      message: error.message,
      body: error.body ?? null,
      reason: typeof error.body?.reason === 'string' ? error.body.reason : null,
    }),
}));

function userWith(...providers: string[]) {
  return { data: { user: { id: 'u1', identities: providers.map((provider) => ({ provider })) } }, error: null };
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  Platform.OS = 'ios';
  mockInvoke.mockResolvedValue({ data: { deleted: true }, error: null });
});

describe('deleteMyAccount', () => {
  it('an Apple account confirms with Apple and sends the code for the revoke step', async () => {
    mockGetUser.mockResolvedValue(userWith('apple'));
    mockGetAppleDeletionCode.mockResolvedValue('fresh-code');
    await expect(deleteMyAccount()).resolves.toBeNull();
    expect(mockInvoke).toHaveBeenCalledWith('delete-account', {
      body: { appleAuthorizationCode: 'fresh-code', platform: 'ios' },
    });
  });

  it('an Apple account linked to email still revokes', async () => {
    mockGetUser.mockResolvedValue(userWith('email', 'apple'));
    mockGetAppleDeletionCode.mockResolvedValue('fresh-code');
    await deleteMyAccount();
    expect(mockInvoke).toHaveBeenCalledWith('delete-account', {
      body: { appleAuthorizationCode: 'fresh-code', platform: 'ios' },
    });
  });

  it('cancelling the Apple sheet deletes nothing', async () => {
    mockGetUser.mockResolvedValue(userWith('apple'));
    mockGetAppleDeletionCode.mockResolvedValue(null);
    await expect(deleteMyAccount()).resolves.toEqual({ message: 'Confirm with Apple to delete your account.', fix: null });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('an Apple error deletes nothing and is shown', async () => {
    mockGetUser.mockResolvedValue(userWith('apple'));
    mockGetAppleDeletionCode.mockRejectedValue(new Error('Apple is unavailable'));
    await expect(deleteMyAccount()).resolves.toEqual({ message: 'Apple is unavailable', fix: null });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it.each([['android'], ['web']])(
    'an Apple account on %s is deleted without the Apple sheet (the server skips the revoke and logs it)',
    async (os) => {
      Platform.OS = os as typeof Platform.OS;
      mockGetUser.mockResolvedValue(userWith('apple'));
      await expect(deleteMyAccount()).resolves.toBeNull();
      expect(mockGetAppleDeletionCode).not.toHaveBeenCalled();
      expect(mockInvoke).toHaveBeenCalledWith('delete-account', { body: { platform: os } });
    }
  );

  it('the account cannot be read (offline): a network error, and nothing is sent', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: new Error('Network request failed') });
    await expect(deleteMyAccount()).resolves.toEqual({
      message: 'Could not reach Futty. Check your connection and try again.',
      fix: null,
    });
    expect(mockGetAppleDeletionCode).not.toHaveBeenCalled();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('getUser throwing is the same network error', async () => {
    mockGetUser.mockRejectedValue(new TypeError('Network request failed'));
    expect((await deleteMyAccount())?.message).toMatch(/Could not reach Futty/);
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it.each([['google'], ['email']])('a %s account deletes without the Apple sheet', async (provider) => {
    mockGetUser.mockResolvedValue(userWith(provider));
    await expect(deleteMyAccount()).resolves.toBeNull();
    expect(mockGetAppleDeletionCode).not.toHaveBeenCalled();
    expect(mockInvoke).toHaveBeenCalledWith('delete-account', { body: { platform: 'ios' } });
  });

  it("a successful deletion clears this user's stored has-a-username flag", async () => {
    await AsyncStorage.setItem('futty.has_username.u1', 'true');
    mockGetUser.mockResolvedValue(userWith('google'));
    await expect(deleteMyAccount()).resolves.toBeNull();
    expect(await AsyncStorage.getItem('futty.has_username.u1')).toBeNull();
  });

  it('a refused deletion keeps the flag (the account still exists)', async () => {
    await AsyncStorage.setItem('futty.has_username.u1', 'true');
    mockGetUser.mockResolvedValue(userWith('google'));
    mockInvoke.mockResolvedValue({ data: null, error: { message: 'You still have upcoming games.' } });
    await deleteMyAccount();
    expect(await AsyncStorage.getItem('futty.has_username.u1')).toBe('true');
  });

  it("the server's error is shown", async () => {
    mockGetUser.mockResolvedValue(userWith('google'));
    mockInvoke.mockResolvedValue({ data: null, error: { message: 'You still have upcoming games.' } });
    await expect(deleteMyAccount()).resolves.toEqual({ message: 'You still have upcoming games.', fix: null });
  });

  it('upcoming games: the message plus a way to My bookings', async () => {
    mockGetUser.mockResolvedValue(userWith('google'));
    mockInvoke.mockResolvedValue({
      data: null,
      error: { message: 'You still have upcoming games.', body: { reason: 'upcoming_games' } },
    });
    await expect(deleteMyAccount()).resolves.toEqual({
      message: 'You still have upcoming games. Cancel your bookings (or wait until they have been played) and then try again.',
      fix: 'bookings',
    });
  });

  it("money owed: the server's message with its amount, plus a way to Payments", async () => {
    mockGetUser.mockResolvedValue(userWith('google'));
    const message = 'You owe €6.80. Pay it from Payments, then try again.';
    mockInvoke.mockResolvedValue({
      data: null,
      error: { message, body: { reason: 'money_owed', owed_cents: 680 } },
    });
    await expect(deleteMyAccount()).resolves.toEqual({ message, fix: 'payments' });
  });
});

// N4c-3: the server's code in `reason` picks the app's own words; `error` is
// today's English, kept for app builds already on phones.
describe('deleteErrorWords', () => {
  afterEach(() => i18n.changeLanguage('en'));

  const CASES: [string, string, string][] = [
    [
      'upcoming_games',
      'You still have upcoming games. Cancel your bookings (or wait until they have been played) and then try again.',
      'Έχεις ακόμα αγώνες που έρχονται. Ακύρωσε τις κρατήσεις σου (ή περίμενε να παιχτούν) και μετά δοκίμασε ξανά.',
    ],
    [
      'owed_check_failed',
      'Could not check what you owe. Try again.',
      'Δεν ήταν δυνατή η επαλήθευση του ποσού που χρωστάς. Δοκίμασε ξανά.',
    ],
    [
      'account_load_failed',
      'Could not load your account. Try again.',
      'Δεν ήταν δυνατή η φόρτωση του λογαριασμού σου. Δοκίμασε ξανά.',
    ],
    [
      'apple_id_mismatch',
      'That Apple ID is not the one linked to your Futty account. Confirm with the Apple ID you sign in with.',
      'Αυτό το Apple ID δεν είναι αυτό που έχει συνδεθεί με τον λογαριασμό σου στο Futty. Επιβεβαίωσε με το Apple ID που χρησιμοποιείς για σύνδεση.',
    ],
    [
      'apple_revoke_failed',
      'Apple could not confirm the deletion. Try again.',
      'Η Apple δεν μπόρεσε να επιβεβαιώσει τη διαγραφή. Δοκίμασε ξανά.',
    ],
    [
      'apple_confirm_needed',
      'Confirm with Apple to delete your account.',
      'Επιβεβαίωσε με την Apple για να διαγράψεις τον λογαριασμό σου.',
    ],
    ['profile_delete_failed', 'Could not delete your profile details.', 'Δεν ήταν δυνατή η διαγραφή των στοιχείων του προφίλ σου.'],
    ['login_delete_failed', 'Could not delete your login.', 'Δεν ήταν δυνατή η διαγραφή των στοιχείων σύνδεσής σου.'],
  ];

  it.each(CASES)('%s: its words in English and in Greek, never the server text', async (reason, en, el) => {
    expect(deleteErrorWords(reason, 'server text', { reason })).toBe(en);
    await i18n.changeLanguage('el');
    expect(deleteErrorWords(reason, 'server text', { reason })).toBe(el);
  });

  it('money owed: the server cents, formatted for the language (€6.80 / 6,80 €)', async () => {
    const NBSP = String.fromCharCode(0xa0);
    const body = { reason: 'money_owed', owed_cents: 680 };
    expect(deleteErrorWords('money_owed', 'server text', body)).toBe('You owe €6.80. Pay it from Payments, then try again.');
    await i18n.changeLanguage('el');
    expect(deleteErrorWords('money_owed', 'server text', body)).toBe(
      `Χρωστάς 6,80${NBSP}€. Πλήρωσέ το από τις Πληρωμές και μετά δοκίμασε ξανά.`
    );
    expect(deleteErrorWords('money_owed', 'server text', { reason: 'money_owed', owed_cents: 123450 })).toBe(
      `Χρωστάς 1.234,50${NBSP}€. Πλήρωσέ το από τις Πληρωμές και μετά δοκίμασε ξανά.`
    );
  });

  it('money owed without the cents: the server text, never an amount the app made up', () => {
    const message = 'You owe €1.00. Pay it from Payments, then try again.';
    expect(deleteErrorWords('money_owed', message, { reason: 'money_owed' })).toBe(message);
  });

  it('an unknown code: the general line, in both languages', async () => {
    expect(deleteErrorWords('something_new', 'server text', null)).toBe('Something went wrong.');
    await i18n.changeLanguage('el');
    expect(deleteErrorWords('something_new', 'server text', null)).toBe('Κάτι πήγε στραβά.');
  });

  it('no code (a function not yet redeployed): the server text, as before', () => {
    const message = 'Could not check what you owe. Try again.';
    expect(deleteErrorWords(null, message, null)).toBe(message);
  });

  it('deleteMyAccount shows the Greek words for the code on a Greek phone', async () => {
    await i18n.changeLanguage('el');
    mockGetUser.mockResolvedValue(userWith('google'));
    mockInvoke.mockResolvedValue({
      data: null,
      error: { message: 'Could not load your account. Try again.', body: { reason: 'account_load_failed' } },
    });
    await expect(deleteMyAccount()).resolves.toEqual({
      message: 'Δεν ήταν δυνατή η φόρτωση του λογαριασμού σου. Δοκίμασε ξανά.',
      fix: null,
    });
  });
});
