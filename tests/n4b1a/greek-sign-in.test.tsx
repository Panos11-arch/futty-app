// N4b-1a: sign in and sign-up on a Greek phone. Every screen a new player
// sees from opening the app to the end of sign-up, in its main states: the
// Greek words are there, no English is left, and nothing is cut, at 100% and
// 200% (the app's slider and the phone's text size), light and dark. English
// is pinned, word for word, by each screen's own tests in tests/auth.
import { mockAuth } from '../auth/mocks';

import { AuthApiError } from '@supabase/supabase-js';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';

import AgeLockedScreen from '@/app/age-locked';
import ChooseUsernameScreen from '@/app/choose-username';
import ConfirmEmailScreen from '@/app/confirm-email';
import DateOfBirthScreen from '@/app/date-of-birth';
import ForgotPasswordScreen from '@/app/forgot-password';
import ResetPasswordScreen from '@/app/reset-password';
import SignInScreen from '@/app/sign-in';
import { LockScreen } from '@/components/lock-screen';
import { controlSize, space } from '@/constants/futty-theme';
import { i18n, t } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';
import { textWidth } from '@/tests/font-metrics';

// The phone field's country list (closed here) needs no safe area.
jest.mock('@/components/popup-modal', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    PopupModal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
      visible ? <View>{children}</View> : null,
  };
});

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
// The picker: a tap picks 5 May 2000, as the native spinner would.
jest.mock('@react-native-community/datetimepicker', () => {
  const { Pressable } = jest.requireActual<typeof import('react-native')>('react-native');
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({ testID, onChange }: { testID: string; onChange: (e: { type: string }, d: Date) => void }) =>
      createElement(Pressable, { testID, onPress: () => onChange({ type: 'set' }, new Date(2000, 4, 5)) }),
    DateTimePickerAndroid: { open: jest.fn() },
  };
});
const mockLock = { label: 'Face ID', unlock: jest.fn() };
jest.mock('@/lib/app-lock', () => ({ useAppLock: () => mockLock }));
const mockSaveDob = jest.fn();
jest.mock('@/lib/age', () => ({
  ...jest.requireActual<typeof import('@/lib/age')>('@/lib/age'),
  isDateOfBirthAllowed: jest.fn(async () => true),
  saveDateOfBirth: (...a: unknown[]) => mockSaveDob(...a),
}));

const EMAIL = 'maria@example.com';
const SCREEN_WIDTH = 375;

beforeAll(() => i18n.changeLanguage('el'));
afterAll(() => i18n.changeLanguage('en'));

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.session = null;
  mockAuth.recoveryError = null;
  mockAuth.linkError = null;
  mockLock.label = 'Face ID';
  mockLock.unlock.mockResolvedValue(false);
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
});

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

/** Every word drawn or read by VoiceOver on the screen now. */
function shownWords(): string[] {
  const out: string[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (n === null) return;
    if (typeof n === 'string') return void out.push(n);
    if (Array.isArray(n)) return n.forEach(walk);
    for (const prop of ['accessibilityLabel', 'accessibilityHint', 'placeholder']) {
      if (typeof n.props[prop] === 'string') out.push(n.props[prop] as string);
    }
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as Node | Node[] | null);
  return out;
}

/** Names that stay as they are in Greek, the player's own email, the
 *  placeholder address, and Apple's own button (drawn by iOS in the phone's
 *  language; the test stand-in carries an English label). */
// CY: the mobile's country code (components/phone-field.tsx), the same in every language.
const ALLOWED = [/Continue with Apple/g, /\S+@\S+/g, /maria_k/g, /\b(Futty|futty|Google|Apple|Face ID|Touch ID|Email|email|CY)\b/g];

function expectNoEnglish() {
  const left = shownWords()
    .map((w) => ALLOWED.reduce((text, re) => text.replace(re, ''), w))
    .filter((w) => /[A-Za-z]{2,}/.test(w));
  expect(left).toEqual([]);
}

function flat(style: unknown): Record<string, unknown> {
  return (StyleSheet.flatten(style as object) ?? {}) as Record<string, unknown>;
}

/** Already two lines at 200% in English today (wider than the button): the
 *  Greek may be too, as long as it is no wider than the English. */
const WRAPS_IN_ENGLISH: Record<string, string> = { 'Συνέχεια με Google': 'Continue with Google' };

/** A button's label fits on one line: its width at this text size, against
 *  the room a full-width button or a small pill has on a 375 pt phone. */
function expectOneLine(label: string, phoneScale: number, room: number) {
  for (const node of screen.getAllByText(label)) {
    const style = flat(node.props.style);
    const max = Number(node.props.maxFontSizeMultiplier ?? phoneScale);
    const size = Number(style.fontSize) * Math.min(phoneScale, max);
    const width = textWidth(label, String(style.fontFamily), size);
    const english = WRAPS_IN_ENGLISH[label];
    const allowed = english ? Math.max(room, textWidth(english, String(style.fontFamily), size)) : room;
    expect({ label, fits: width <= allowed }).toEqual({ label, fits: true });
  }
}

const FULL_WIDTH = SCREEN_WIDTH - 2 * space.lg - 2 * space.xl;
const SMALL_PILL = SCREEN_WIDTH - 2 * space.lg - 2 * space.lg;

function checkWords(phoneScale: number, words: { titles?: string[]; buttons?: string[]; links?: string[]; lines?: string[] }) {
  for (const text of [...(words.titles ?? []), ...(words.lines ?? [])]) {
    expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    expectNotCut(text);
  }
  for (const label of words.buttons ?? []) {
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expectNotCut(label);
    expectOneLine(label, phoneScale, FULL_WIDTH);
  }
  for (const label of words.links ?? []) {
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expectOneLine(label, phoneScale, SMALL_PILL);
  }
  expectNoEnglish();
}

describe('sign in in Greek', () => {
  it.each(CASES)('%s, %s: sign in', async (scheme, _label, slider, phoneScale) => {
    await show(<SignInScreen />, scheme, slider, phoneScale);
    checkWords(phoneScale, {
      titles: ['Καλώς ήρθες ξανά'],
      buttons: ['Σύνδεση', 'Συνέχεια με Google'],
      links: ['Φτιάξε λογαριασμό', 'Επαναφορά κωδικού'],
      lines: ['Θυμήσου το email μου', 'ή', 'Κωδικός πρόσβασης'],
    });
    expect(screen.getByLabelText('Θυμήσου το email μου')).toBeTruthy();
    await screen.unmount();
  });

  it.each(CASES)('%s, %s: create account', async (scheme, _label, slider, phoneScale) => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ mode: 'sign-up' });
    await show(<SignInScreen />, scheme, slider, phoneScale);
    await fireEvent.changeText(screen.getByTestId('sign-in-password'), 'abc');
    checkWords(phoneScale, {
      titles: ['Δημιουργία λογαριασμού'],
      buttons: ['Εγγραφή', 'Συνέχεια με Google'],
      links: ['Έχω ήδη λογαριασμό'],
      lines: [
        'Όνομα χρήστη',
        'Ονοματεπώνυμο (προαιρετικό)',
        'Ημερομηνία γέννησης',
        'Διάλεξε ημερομηνία',
        'Ο κωδικός πρέπει να έχει τουλάχιστον 8 χαρακτήρες.',
        'Αδύναμος',
      ],
    });
    expect(screen.getByLabelText('Ισχύς κωδικού: Αδύναμος')).toBeTruthy();
    expect(screen.getByLabelText('Ημερομηνία γέννησης')).toBeTruthy();
    await screen.unmount();
  });

  it('the password strength in Greek, all three steps', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ mode: 'sign-up' });
    await show(<SignInScreen />, 'light', 1, 1);
    await fireEvent.changeText(screen.getByTestId('sign-in-password'), 'abcdefgh1');
    expect(screen.getByText('Μέτριος')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('sign-in-password'), 'Abcdefgh1234!');
    expect(screen.getByText('Δυνατός')).toBeTruthy();
    await screen.unmount();
  });

  it('a mapped error from Supabase is in Greek', async () => {
    mockAuth.signIn.mockRejectedValue(new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'));
    await show(<SignInScreen />, 'light', 1, 1);
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), EMAIL);
    await fireEvent.changeText(screen.getByTestId('sign-in-password'), 'secret-password');
    await fireEvent.press(screen.getByTestId('sign-in-submit'));
    expect(screen.getByText('Λάθος email ή κωδικός. Δοκίμασε ξανά.')).toBeTruthy();
    expectNoEnglish();
    await screen.unmount();
  });

  it('a taken username, in Greek, with the name in Greek quotes', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ mode: 'sign-up' });
    mockAuth.isUsernameAvailable.mockResolvedValue(false);
    await show(<SignInScreen />, 'light', 1, 1);
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), EMAIL);
    await fireEvent.changeText(screen.getByLabelText('Όνομα χρήστη'), 'maria_k');
    await fireEvent.changeText(screen.getByTestId('sign-in-password'), 'secret-password');
    await fireEvent.press(screen.getByTestId('sign-in-dob'));
    await fireEvent.press(screen.getByTestId('sign-in-dob-picker'));
    expect(screen.getByLabelText('Ημερομηνία γέννησης 2000-05-05')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('phone-field-number'), '99123456');
    await fireEvent.press(screen.getByTestId('sign-in-submit'));
    expect(screen.getByText('Το «maria_k» χρησιμοποιείται ήδη.')).toBeTruthy();
    expectNoEnglish();
    await screen.unmount();
  });

  it.each(CASES)('%s, %s: an old email link, with Resend email', async (scheme, _label, slider, phoneScale) => {
    mockAuth.linkError = t('auth.errors.linkExpired');
    await show(<SignInScreen />, scheme, slider, phoneScale);
    checkWords(phoneScale, {
      links: ['Στείλε ξανά'],
      lines: ['Ο σύνδεσμος έληξε. Ζήτα καινούργιο.'],
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Στείλε ξανά' }));
    expect(screen.getByText('Γράψε το email σου και πάτησε Στείλε ξανά.')).toBeTruthy();
    await screen.unmount();
  });
});

describe('forgot and reset password in Greek', () => {
  // The resend wait outlives the screen (module state): each case starts
  // two minutes after the last, so the wait is over.
  let clock = Date.now();
  it.each(CASES)('%s, %s: forgot password, then sent', async (scheme, _label, slider, phoneScale) => {
    clock += 120_000;
    const now = jest.spyOn(Date, 'now').mockReturnValue(clock);
    mockAuth.requestPasswordReset.mockResolvedValue(undefined);
    await show(<ForgotPasswordScreen />, scheme, slider, phoneScale);
    checkWords(phoneScale, {
      titles: ['Επαναφορά κωδικού'],
      buttons: ['Στείλε σύνδεσμο'],
      links: ['Σύνδεση'],
    });
    await fireEvent.changeText(screen.getByLabelText('Email'), EMAIL);
    await fireEvent.press(screen.getByRole('button', { name: 'Στείλε σύνδεσμο' }));
    checkWords(phoneScale, {
      titles: ['Δες τα εισερχόμενά σου'],
      lines: ['Αν είναι καταχωρημένο, άνοιξε τον σύνδεσμο σε αυτό το τηλέφωνο.', 'Ξανά σε 60 δευτ.'],
    });
    await screen.unmount();
    now.mockRestore();
  });

  it.each(CASES)('%s, %s: reset password, every state', async (scheme, _label, slider, phoneScale) => {
    await show(<ResetPasswordScreen />, scheme, slider, phoneScale);
    checkWords(phoneScale, {
      titles: ['Άνοιξε τον σύνδεσμο'],
      lines: ['Άνοιξε τον σύνδεσμο από το email επαναφοράς σε αυτό το τηλέφωνο.'],
      links: ['Σύνδεση'],
    });
    await screen.unmount();

    mockAuth.recoveryError = t('auth.errors.linkExpired');
    await show(<ResetPasswordScreen />, scheme, slider, phoneScale);
    checkWords(phoneScale, { titles: ['Ο σύνδεσμος έληξε'], buttons: ['Ζήτα σύνδεσμο'] });
    await screen.unmount();

    mockAuth.recoveryError = null;
    mockAuth.session = { user: { email: EMAIL } };
    await show(<ResetPasswordScreen />, scheme, slider, phoneScale);
    await fireEvent.changeText(screen.getByLabelText('Νέος κωδικός'), 'secret-password');
    await fireEvent.changeText(screen.getByLabelText('Επιβεβαίωσε τον νέο κωδικό'), 'other-password');
    await fireEvent.press(screen.getByRole('button', { name: 'Άλλαξε κωδικό' }));
    checkWords(phoneScale, {
      titles: ['Νέος κωδικός'],
      buttons: ['Άλλαξε κωδικό'],
      lines: ['Οι κωδικοί δεν ταιριάζουν. Δοκίμασε ξανά.'],
    });
    await screen.unmount();
  });
});

describe('confirm email in Greek', () => {
  it.each(CASES)('%s, %s: check your inbox, resent once and twice', async (scheme, _label, slider, phoneScale) => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ email: EMAIL });
    mockAuth.resendConfirmation.mockResolvedValue(undefined);
    await show(<ConfirmEmailScreen />, scheme, slider, phoneScale);
    expect(screen.getByText(/Άνοιξε τον σύνδεσμο που στάλθηκε στο/)).toBeTruthy();
    expect(screen.getByText(EMAIL)).toBeTruthy();
    expect(screen.getByText(/σε αυτό το τηλέφωνο\.$/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Στείλε ξανά' }));
    expect(screen.getByText('Στάλθηκε. Κοίτα και στα ανεπιθύμητα.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Στείλε ξανά' }));
    checkWords(phoneScale, {
      titles: ['Δες τα εισερχόμενά σου'],
      buttons: ['Στείλε ξανά'],
      links: ['Άλλαξε email', 'Σύνδεση'],
      lines: ['Στάλθηκε 2 φορές. Κοίτα και στα ανεπιθύμητα.'],
    });
    await screen.unmount();
  });

  it('no email given: "your email" in Greek', async () => {
    await show(<ConfirmEmailScreen />, 'light', 1, 1);
    expect(screen.getByText('email σου')).toBeTruthy();
    expectNoEnglish();
    await screen.unmount();
  });

  it('signing in: VoiceOver says so in Greek', async () => {
    mockAuth.session = { user: { email: EMAIL } };
    await show(<ConfirmEmailScreen />, 'dark', 1, 1);
    expect(screen.getByLabelText('Σε συνδέουμε')).toBeTruthy();
    expectNoEnglish();
    await screen.unmount();
  });
});

describe('the sign-up steps in Greek', () => {
  it.each(CASES)('%s, %s: pick a username', async (scheme, _label, slider, phoneScale) => {
    (mockAuth as unknown as { user: unknown }).user = { id: 'me' };
    mockAuth.isUsernameAvailable.mockResolvedValue(false);
    await show(<ChooseUsernameScreen />, scheme, slider, phoneScale);
    await fireEvent.changeText(screen.getByLabelText('Όνομα χρήστη'), 'maria_k');
    await fireEvent.press(screen.getByRole('button', { name: 'Συνέχεια' }));
    checkWords(phoneScale, {
      titles: ['Διάλεξε όνομα χρήστη'],
      buttons: ['Συνέχεια'],
      links: ['Αποσύνδεση'],
      lines: ['Ονοματεπώνυμο (προαιρετικό)', 'Το «maria_k» χρησιμοποιείται ήδη.'],
    });
    await screen.unmount();
  });

  it('a username that breaks the rules: the rules in Greek', async () => {
    (mockAuth as unknown as { user: unknown }).user = { id: 'me' };
    await show(<ChooseUsernameScreen />, 'light', 1, 1);
    await fireEvent.changeText(screen.getByLabelText('Όνομα χρήστη'), 'μαρία');
    await fireEvent.press(screen.getByRole('button', { name: 'Συνέχεια' }));
    expect(
      screen.getByText('Το όνομα χρήστη έχει 3–24 χαρακτήρες: μόνο λατινικά γράμματα, αριθμούς και κάτω παύλες.'),
    ).toBeTruthy();
    await screen.unmount();
  });

  it.each(CASES)('%s, %s: date of birth', async (scheme, _label, slider, phoneScale) => {
    await show(<DateOfBirthScreen />, scheme, slider, phoneScale);
    checkWords(phoneScale, {
      titles: ['Ημερομηνία γέννησης'],
      buttons: ['Αποθήκευση'],
      links: ['Αποσύνδεση'],
      lines: ['Διάλεξε ημερομηνία'],
    });
    await screen.unmount();
  });

  it('date of birth: the server’s refusal in Greek', async () => {
    mockSaveDob.mockResolvedValue({ error: t('auth.age.dobLocked') });
    await show(<DateOfBirthScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('dob-field'));
    await fireEvent.press(screen.getByTestId('dob-field-picker'));
    await fireEvent.press(screen.getByRole('button', { name: 'Αποθήκευση' }));
    expect(screen.getByText('Η ημερομηνία γέννησης έχει ήδη οριστεί. Για αλλαγή, γράψε στην υποστήριξη.')).toBeTruthy();
    expectNoEnglish();
    await screen.unmount();
  });

  it.each(CASES)('%s, %s: age-locked', async (scheme, _label, slider, phoneScale) => {
    await show(<AgeLockedScreen />, scheme, slider, phoneScale);
    checkWords(phoneScale, {
      buttons: ['Γράψε μας'],
      links: ['Αποσύνδεση'],
      lines: ['Πρέπει να είσαι 14 ετών και άνω για να χρησιμοποιείς το Futty.'],
    });
    await screen.unmount();
  });
});

describe('the lock screen in Greek', () => {
  it.each([
    ['Face ID', 'Με Face ID'],
    ['Touch ID', 'Με Touch ID'],
    ['face unlock', 'Με το πρόσωπο'],
    ['fingerprint', 'Με αποτύπωμα'],
    ['biometrics', 'Με βιομετρικά'],
  ])('%s: %s', async (label, button) => {
    mockLock.label = label;
    for (const [scheme, , slider, phoneScale] of CASES) {
      await show(<LockScreen />, scheme, slider, phoneScale);
      await act(async () => {});
      checkWords(phoneScale, {
        titles: ['Κλειδωμένο'],
        buttons: [button],
        links: ['Αποσύνδεση'],
        lines: ['Δεν αναγνωρίστηκε. Δοκίμασε ξανά ή αποσυνδέσου.'],
      });
      await screen.unmount();
    }
  });
});

describe('the pills are still the sizes R5c set', () => {
  it('a small pill is at least 34 pt in Greek too', async () => {
    await show(<SignInScreen />, 'light', 1, 1);
    const link = screen.getByRole('button', { name: 'Φτιάξε λογαριασμό' });
    expect(flat(link.props.style).minHeight).toBe(controlSize.pill.sm);
    await screen.unmount();
  });
});
