// N4b-1a: the sign-in lib lines on a Greek phone, read when they're needed,
// never frozen when a file is imported: each one is asked in English, then
// again after the language switches, without importing anything again.
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';

import { ageErrorFallback, describeAgeError, dobInvalidMessage, dobLockedMessage, tooYoungMessage } from '@/lib/age';
import {
  describeAuthError,
  EmailTakenError,
  emailTakenMessage,
  linkExpiredMessage,
  linkFailedMessage,
  resendNeedsEmailMessage,
} from '@/lib/auth-errors';
import { emailError, passwordError, usernameError } from '@/lib/auth-fields';
import { COUNTRIES, getPhoneNumberError } from '@/lib/countries';
import { flagName } from '@/lib/flags';
import { i18n } from '@/lib/i18n';
import { describeLeagueError } from '@/lib/league-errors';
import { describeMessageError } from '@/lib/messages';
import { getPasswordLengthError } from '@/lib/password';
import { usernameRulesMessage } from '@/lib/username';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

afterEach(() => i18n.changeLanguage('en'));

/** Asks in English, switches to Greek, asks again: both answers. */
async function bothLanguages(ask: () => string | null) {
  await i18n.changeLanguage('en');
  const en = ask();
  await i18n.changeLanguage('el');
  return { en, el: ask() };
}

describe('the auth errors', () => {
  it.each([
    ['over_email_send_rate_limit', "Couldn't send the email. Try again in a few minutes.", 'Το email δεν στάλθηκε. Δοκίμασε ξανά σε λίγα λεπτά.'],
    ['over_request_rate_limit', 'Too many attempts. Wait a moment and try again.', 'Πολλές προσπάθειες. Περίμενε λίγο και δοκίμασε ξανά.'],
    ['email_not_confirmed', 'Confirm your email first. Open the link we sent.', 'Επιβεβαίωσε πρώτα το email σου. Άνοιξε τον σύνδεσμο που στείλαμε.'],
    ['invalid_credentials', 'Wrong email or password. Try again.', 'Λάθος email ή κωδικός. Δοκίμασε ξανά.'],
    ['user_already_exists', 'This email already has an account. Sign in instead.', 'Αυτό το email έχει ήδη λογαριασμό. Κάνε σύνδεση.'],
    ['email_exists', 'This email already has an account. Sign in instead.', 'Αυτό το email έχει ήδη λογαριασμό. Κάνε σύνδεση.'],
    ['otp_expired', 'This link has expired. Request a new one.', 'Ο σύνδεσμος έληξε. Ζήτα καινούργιο.'],
    ['weak_password', 'Password too weak. Choose a stronger one.', 'Ο κωδικός είναι αδύναμος. Διάλεξε πιο δυνατό.'],
    ['email_address_invalid', "That email can't get mail. Use another one.", 'Αυτό το email δεν παίρνει μηνύματα. Βάλε άλλο.'],
    ['same_password', "That's your current password. Choose a new one.", 'Αυτός είναι ο τωρινός σου κωδικός. Διάλεξε νέο.'],
  ])('%s', async (code, en, el) => {
    const cause = new AuthApiError('raw', 400, code);
    expect(await bothLanguages(() => describeAuthError(cause))).toEqual({ en, el });
  });

  it('no connection and a server error', async () => {
    expect(await bothLanguages(() => describeAuthError(new AuthRetryableFetchError('Failed to fetch', 0)))).toEqual({
      en: "Can't reach Futty. Check your connection and try again.",
      el: 'Δεν ήταν δυνατή η σύνδεση με το Futty. Έλεγξε το δίκτυό σου και δοκίμασε ξανά.',
    });
    expect(await bothLanguages(() => describeAuthError(new AuthRetryableFetchError('{}', 500)))).toEqual({
      en: 'Something went wrong on our side. Try again soon.',
      el: 'Κάτι πήγε στραβά σε εμάς. Δοκίμασε ξανά σε λίγο.',
    });
  });

  it('an error the app does not know is shown as it comes, in both languages', async () => {
    expect(await bothLanguages(() => describeAuthError(new AuthApiError('Raw Supabase line', 400, 'unknown_code')))).toEqual({
      en: 'Raw Supabase line',
      el: 'Raw Supabase line',
    });
    expect(await bothLanguages(() => describeAuthError('not an error'))).toEqual({
      en: 'Something went wrong. Try again.',
      el: 'Κάτι πήγε στραβά. Δοκίμασε ξανά.',
    });
  });

  it('the email-taken error made on a Greek phone is in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(new EmailTakenError().message).toBe('Αυτό το email έχει ήδη λογαριασμό. Κάνε σύνδεση.');
    expect(describeAuthError(new EmailTakenError())).toBe('Αυτό το email έχει ήδη λογαριασμό. Κάνε σύνδεση.');
  });

  it('the link and resend lines', async () => {
    expect(await bothLanguages(emailTakenMessage)).toEqual({
      en: 'This email already has an account. Sign in instead.',
      el: 'Αυτό το email έχει ήδη λογαριασμό. Κάνε σύνδεση.',
    });
    expect(await bothLanguages(linkExpiredMessage)).toEqual({
      en: 'This link has expired. Request a new one.',
      el: 'Ο σύνδεσμος έληξε. Ζήτα καινούργιο.',
    });
    expect(await bothLanguages(linkFailedMessage)).toEqual({
      en: "This link didn't work. Request a new one.",
      el: 'Ο σύνδεσμος δεν λειτούργησε. Ζήτα καινούργιο.',
    });
    expect(await bothLanguages(resendNeedsEmailMessage)).toEqual({
      en: 'Enter your email, then tap Resend email.',
      el: 'Γράψε το email σου και πάτησε Στείλε ξανά.',
    });
  });
});

describe('age', () => {
  it('the lines and the server codes', async () => {
    expect(await bothLanguages(tooYoungMessage)).toEqual({
      en: 'You must be 14 or older to use Futty.',
      el: 'Πρέπει να είσαι 14 ετών και άνω για να χρησιμοποιείς το Futty.',
    });
    expect(await bothLanguages(dobInvalidMessage)).toEqual({
      en: 'Check your date of birth and try again.',
      el: 'Έλεγξε την ημερομηνία γέννησης και δοκίμασε ξανά.',
    });
    expect(await bothLanguages(dobLockedMessage)).toEqual({
      en: 'Date of birth already set. Contact support to change it.',
      el: 'Η ημερομηνία γέννησης έχει ήδη οριστεί. Για αλλαγή, γράψε στην υποστήριξη.',
    });
    expect(await bothLanguages(ageErrorFallback)).toEqual({
      en: 'Something went wrong. Try again.',
      el: 'Κάτι πήγε στραβά. Δοκίμασε ξανά.',
    });
    expect((await bothLanguages(() => describeAgeError('too_young'))).el).toBe(
      'Πρέπει να είσαι 14 ετών και άνω για να χρησιμοποιείς το Futty.',
    );
  });
});

describe('the form lines', () => {
  it('email, username and password', async () => {
    expect(await bothLanguages(() => emailError(''))).toEqual({ en: 'Enter your email.', el: 'Γράψε το email σου.' });
    expect(await bothLanguages(() => emailError('maria@'))).toEqual({
      en: 'Enter a valid email address.',
      el: 'Γράψε ένα σωστό email.',
    });
    expect(await bothLanguages(() => usernameError(''))).toEqual({ en: 'Enter a username.', el: 'Γράψε όνομα χρήστη.' });
    expect(await bothLanguages(() => usernameError('a'))).toEqual({
      en: 'Usernames are 3–24 characters, letters, numbers and underscores only.',
      el: 'Το όνομα χρήστη έχει 3–24 χαρακτήρες: μόνο λατινικά γράμματα, αριθμούς και κάτω παύλες.',
    });
    expect(await bothLanguages(usernameRulesMessage)).toEqual(await bothLanguages(() => usernameError('a')));
    expect(await bothLanguages(() => passwordError('', { isNew: true }))).toEqual({
      en: 'Choose a password.',
      el: 'Διάλεξε κωδικό.',
    });
    expect(await bothLanguages(() => passwordError('', { isNew: false }))).toEqual({
      en: 'Enter your password.',
      el: 'Γράψε τον κωδικό σου.',
    });
    expect(await bothLanguages(() => getPasswordLengthError('abc'))).toEqual({
      en: 'Password must be at least 8 characters.',
      el: 'Ο κωδικός πρέπει να έχει τουλάχιστον 8 χαρακτήρες.',
    });
    expect(await bothLanguages(() => getPasswordLengthError('a'.repeat(51)))).toEqual({
      en: 'Password must be at most 50 characters.',
      el: 'Ο κωδικός πρέπει να έχει το πολύ 50 χαρακτήρες.',
    });
  });
});

// The names lib/countries.ts showed before N4b-1a, word for word: the phone
// field must show exactly these in English (decision 2, Anghelo, 8 December).
const OLD_NAMES: Record<string, string> = {
  CY: 'Cyprus',
  GR: 'Greece',
  GB: 'United Kingdom',
  IE: 'Ireland',
  US: 'United States',
  CA: 'Canada',
  DE: 'Germany',
  FR: 'France',
  IT: 'Italy',
  ES: 'Spain',
  PT: 'Portugal',
  NL: 'Netherlands',
  BE: 'Belgium',
  CH: 'Switzerland',
  AT: 'Austria',
  SE: 'Sweden',
  NO: 'Norway',
  DK: 'Denmark',
  FI: 'Finland',
  PL: 'Poland',
  RO: 'Romania',
  BG: 'Bulgaria',
  TR: 'Turkey',
  IL: 'Israel',
  AE: 'United Arab Emirates',
  EG: 'Egypt',
  IN: 'India',
  AU: 'Australia',
  NZ: 'New Zealand',
  ZA: 'South Africa',
  BR: 'Brazil',
};

describe('the phone field’s countries', () => {
  it('every country has its English name word for word as before, and a Greek one', async () => {
    expect(COUNTRIES.map((c) => c.iso2)).toEqual(Object.keys(OLD_NAMES));
    await i18n.changeLanguage('en');
    expect(Object.fromEntries(COUNTRIES.map((c) => [c.iso2, flagName(c.iso2)]))).toEqual(OLD_NAMES);
    await i18n.changeLanguage('el');
    const greek = COUNTRIES.map((c) => flagName(c.iso2));
    expect(greek.filter((name) => !/^[Ͱ-Ͽ\s]+$/.test(name))).toEqual([]);
    expect(flagName('CY')).toBe('Κύπρος');
  });

  it('the wrong-length line', async () => {
    const cyprus = COUNTRIES[0];
    expect(await bothLanguages(() => getPhoneNumberError(cyprus, '991'))).toEqual({
      en: 'Cyprus numbers should be 8 digits.',
      el: 'Κύπρος: οι αριθμοί έχουν 8 ψηφία.',
    });
    expect(getPhoneNumberError(cyprus, '99123456')).toBeNull();
    expect(getPhoneNumberError(cyprus, '')).toBeNull();
  });

  describe('on a phone without Intl.DisplayNames (Hermes)', () => {
    const original = Intl.DisplayNames;
    beforeEach(() => {
      // @ts-expect-error: removed for this test, as on a phone that lacks it.
      delete Intl.DisplayNames;
    });
    afterEach(() => {
      Object.defineProperty(Intl, 'DisplayNames', { value: original, configurable: true, writable: true });
    });

    it('still names every country in the list, in both languages', async () => {
      expect(await bothLanguages(() => flagName('CY'))).toEqual({ en: 'Cyprus', el: 'Κύπρος' });
      await i18n.changeLanguage('en');
      expect(COUNTRIES.map((c) => flagName(c.iso2))).toEqual(Object.values(OLD_NAMES));
    });

    it('names every country from the words files, and an unknown code as unknown', () => {
      // A fresh lib/flags: Intl's names are kept once made, so this one has
      // never seen Intl.DisplayNames. Since WORDS-GREEK-GAMES the words files
      // name every ISO code (JP included); QZ is no country at all.
      jest.isolateModules(() => {
        const fresh = jest.requireActual<typeof import('@/lib/flags')>('@/lib/flags');
        expect(fresh.flagName('JP')).toBe('Japan');
        expect(fresh.flagName('QZ')).toBe('Unknown country');
        expect(fresh.flagName('CY')).toBe('Cyprus');
      });
    });
  });

  it('with Intl.DisplayNames, a country outside the words files gets Intl’s name', () => {
    expect(flagName('JP')).toBe('Japan');
  });
});

describe('the callers outside sign-in show the Greek after a language switch', () => {
  it('lib/league-errors: too young', async () => {
    const error = { message: 'too_young', code: 'P0001', details: '', hint: '', name: 'PostgrestError' };
    expect(await bothLanguages(() => describeLeagueError(error as never))).toEqual({
      en: 'You must be 14 or older to use Futty.',
      el: 'Πρέπει να είσαι 14 ετών και άνω για να χρησιμοποιείς το Futty.',
    });
  });

  it('lib/messages: too young', async () => {
    expect(await bothLanguages(() => describeMessageError({ message: 'too_young' }))).toEqual({
      en: 'You must be 14 or older to use Futty.',
      el: 'Πρέπει να είσαι 14 ετών και άνω για να χρησιμοποιείς το Futty.',
    });
  });
});
