// R5c part 2 (restyle only, image 24 "Sign in and sign-up steps"): the app's
// Futty logo, pill fields, Remember my email as a pill row with its switch,
// the one green main pill, the small links as small pills, the password
// strength as a three-step bar with its word in a pill, and Your level's
// question in one night hero with a five-step bar. Every word, field, check
// and button is today's (tests/auth and the form's own tests keep checking
// those): date of birth stays one field that opens the phone's date picker,
// and Back still appears from the second question on.
import { mockAuth } from '../auth/mocks';

import { fireEvent, render, screen } from '@testing-library/react-native';

import AgeLockedScreen from '@/app/age-locked';
import ChooseUsernameScreen from '@/app/choose-username';
import DateOfBirthScreen from '@/app/date-of-birth';
import ForgotPasswordScreen from '@/app/forgot-password';
import SignInScreen from '@/app/sign-in';
import { StartingLevelForm } from '@/components/match/starting-level-form';
import { flatStyle } from '@/components/ui/test-utils';
import { controlSize, radius } from '@/constants/futty-theme';

import { A11Y_CASES, expectFollows, showWith } from './a11y';
import { CASES, expectNotCut, palette, show } from '../r4c/scale';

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
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
jest.mock('@/lib/auth-providers', () => ({
  ...jest.requireActual('@/lib/auth-providers'),
  saveProfileSetup: jest.fn(),
}));
jest.mock('@/lib/match/levels-api', () => ({ setStartingLevel: jest.fn() }));

const hidden = { includeHiddenElements: true };
const byId = (testID: string) => screen.getByTestId(testID, hidden);
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  jest.clearAllMocks();
  (mockAuth as { user?: { id: string } }).user = { id: 'u1' };
  mockAuth.isUsernameAvailable.mockResolvedValue(true);
  mockAuth.linkError = null;
});

describe('Sign in (image 24)', () => {
  it.each(['light', 'dark'] as const)('%s: logo, pill fields, the main pill and small pills', async (scheme) => {
    await show(<SignInScreen />, scheme, 1, 1);
    const p = palette(scheme);
    expect(byId('auth-logo')).toBeTruthy();
    expect(screen.getByText('Futty')).toBeTruthy();
    const remember = screen.getByTestId('sign-in-remember');
    expect(flatStyle(remember).borderRadius).toBe(radius.pill);
    expect(flatStyle(remember).backgroundColor).toBe(p.surface);
    expect(screen.getByLabelText('Remember my email')).toBeTruthy();
    const submit = screen.getByTestId('sign-in-submit');
    expect(flatStyle(submit).borderRadius).toBe(radius.pill);
    expect(flatStyle(submit).minHeight).toBe(controlSize.pill.lg);
    for (const name of ['Create account', 'Reset password']) {
      expect(flatStyle(button(name)).borderRadius).toBe(radius.pill);
      expect(flatStyle(button(name)).backgroundColor).toBe(p.surface);
    }
    expect(flatStyle(button('Continue with Google')).borderRadius).toBe(radius.pill);
  });

  it('sign-up mode: date of birth is still one field, now a pill, opening the date picker', async () => {
    await show(<SignInScreen />, 'light', 1, 1);
    await fireEvent.press(button('Create account'));
    expect(flatStyle(byId('sign-in-dob-box')).borderRadius).toBe(radius.pill);
    expect(flatStyle(byId('sign-in-dob-box')).minHeight).toBe(controlSize.input);
    expect(screen.getByText('Pick a date')).toBeTruthy();
    expect(flatStyle(button('Sign in instead')).borderRadius).toBe(radius.pill);
  });

  it.each([
    ['abc', 'Weak', 'dangerLight'],
    ['abcdefgh1', 'Medium', 'warningLight'],
    ['Abcdefgh1!xyz', 'Strong', 'greenSoft'],
  ] as const)('the strength of "%s" is a three-step bar and a %s pill', async (password, word, fill) => {
    await show(<SignInScreen />, 'light', 1, 1);
    await fireEvent.press(button('Create account'));
    await fireEvent.changeText(screen.getByTestId('sign-in-password'), password);
    expect(screen.getAllByTestId(/^strength-step-/, hidden)).toHaveLength(3);
    const pill = byId('strength-pill');
    expect(flatStyle(pill).borderRadius).toBe(radius.pill);
    expect(flatStyle(pill).backgroundColor).toBe(palette('light')[fill]);
    expect(screen.getByText(word, hidden)).toBeTruthy();
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<SignInScreen />, scheme, slider, phone);
    for (const label of ['Welcome back', 'Remember my email', 'Sign in', 'Continue with Google', 'Create account', 'Reset password'])
      expectNotCut(label);
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<SignInScreen />, scheme, key);
    for (const label of ['Welcome back', 'Remember my email', 'Create account']) expectFollows(label, key);
  });
});

describe('The sign-up steps (image 24)', () => {
  it('Pick a username: pill fields, the main pill and Sign out as a small pill', async () => {
    await show(<ChooseUsernameScreen />, 'light', 1, 1);
    expect(byId('auth-logo')).toBeTruthy();
    expect(flatStyle(button('Continue')).minHeight).toBe(controlSize.pill.lg);
    expect(flatStyle(button('Sign out')).borderRadius).toBe(radius.pill);
  });

  it('Date of birth: one pill field, Sign out as a small pill', async () => {
    await show(<DateOfBirthScreen />, 'light', 1, 1);
    expect(flatStyle(byId('dob-field-box')).borderRadius).toBe(radius.pill);
    expect(flatStyle(button('Sign out')).borderRadius).toBe(radius.pill);
  });

  it('Reset password and the age lock: small pills for the links', async () => {
    await show(<ForgotPasswordScreen />, 'light', 1, 1);
    expect(flatStyle(button('Sign in')).borderRadius).toBe(radius.pill);
    await screen.unmount();
    await show(<AgeLockedScreen />, 'light', 1, 1);
    expect(flatStyle(button('Sign out')).borderRadius).toBe(radius.pill);
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<ChooseUsernameScreen />, scheme, slider, phone);
    for (const label of ['Pick a username', 'Continue', 'Sign out']) expectNotCut(label);
    await screen.unmount();
    await show(<DateOfBirthScreen />, scheme, slider, phone);
    for (const label of ['Date of birth', 'Pick a date']) expectNotCut(label);
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<ChooseUsernameScreen />, scheme, key);
    for (const label of ['Pick a username', 'Sign out']) expectFollows(label, key);
  });
});

describe('Your level (image 24)', () => {
  it.each(['light', 'dark'] as const)('%s: the question in one night hero with a five-step bar', async (scheme) => {
    await show(<StartingLevelForm onClose={jest.fn()} />, scheme, 1, 1);
    const p = palette(scheme);
    const hero = screen.getByTestId('starting-level-hero');
    expect(flatStyle(hero).backgroundColor).toBe(p.night);
    expect(flatStyle(hero).borderRadius).toBe(radius.hero);
    expect(screen.getByTestId('starting-level-step')).toHaveTextContent('Step 1 of 5');
    const steps = screen.getAllByTestId(/^starting-level-bar-/, hidden);
    expect(steps).toHaveLength(5);
    expect(flatStyle(steps[0]).backgroundColor).toBe(p.green);
    expect(flatStyle(steps[1]).backgroundColor).toBe(p.onNightPill);
  });

  it('answers are pill rows; the picked one is night with a green check and still says Picked', async () => {
    await show(<StartingLevelForm onClose={jest.fn()} />, 'light', 1, 1);
    expect(flatStyle(screen.getByTestId('answer-1_3')).borderRadius).toBe(radius.pill);
    await fireEvent.press(screen.getByTestId('answer-3_10'));
    const picked = screen.getByTestId('answer-3_10');
    expect(flatStyle(picked).backgroundColor).toBe(palette('light').selectedFill);
    expect(byId('answer-3_10-check')).toBeTruthy();
    expect(screen.getByText('Picked', hidden)).toBeTruthy();
    expect(picked.props.accessibilityLabel).toBe('3 to 10 years, picked');
  });

  it('Back shares a row with Continue from the second question, as today; Skip for now is a small pill', async () => {
    await show(<StartingLevelForm onClose={jest.fn()} />, 'light', 1, 1);
    expect(screen.queryByTestId('starting-level-back')).toBeNull();
    expect(flatStyle(screen.getByTestId('starting-level-skip')).borderRadius).toBe(radius.pill);
    expect(flatStyle(screen.getByTestId('starting-level-skip')).minHeight).toBe(controlSize.pill.sm);
    await fireEvent.press(screen.getByTestId('answer-1_3'));
    await fireEvent.press(screen.getByTestId('starting-level-next'));
    expect(screen.getByTestId('starting-level-actions')).toContainElement(screen.getByTestId('starting-level-back'));
    expect(screen.getByTestId('starting-level-actions')).toContainElement(screen.getByTestId('starting-level-next'));
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<StartingLevelForm onClose={jest.fn()} />, scheme, slider, phone);
    for (const label of ['How long have you played football?', 'More than 10 years', 'Continue', 'Skip for now'])
      expectNotCut(label);
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<StartingLevelForm onClose={jest.fn()} />, scheme, key);
    for (const label of ['How long have you played football?', 'Skip for now']) expectFollows(label, key);
  });
});
