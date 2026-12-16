// The ask (spec 13 "Moving bookings, refunds until kickoff and phone
// numbers", section 1): «Πρόσθεσε το κινητό σου για να μπορεί το γήπεδο να
// επικοινωνήσει μαζί σου» / "Add your mobile so the venue can reach you",
// the country-code picker and its length check, and back to the screen the
// player was on once saved.
import { fireEvent, render, screen } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
// The options the screen sets on itself, every render.
const mockOwnOptions: unknown[] = [];
jest.mock('expo-router', () => ({
  router: { back: () => mockBack(), replace: (to: string) => mockReplace(to), canGoBack: () => mockCanGoBack },
  Stack: {
    Screen: ({ options }: { options?: unknown }) => {
      mockOwnOptions.push(options);
      return null;
    },
  },
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View };
});
jest.mock('@/components/popup-modal', () => ({ PopupModal: () => null }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
const mockSave = jest.fn();
jest.mock('@/lib/account-phone', () => ({
  ...jest.requireActual('@/lib/account-phone'),
  savePhone: (...args: unknown[]) => mockSave(...args),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

import PhoneAskScreen from '@/app/account/phone';
import { holdBookingResume, takeBookingResume, type BookingResume } from '@/lib/booking-resume';

beforeEach(() => {
  jest.clearAllMocks();
  mockOwnOptions.length = 0;
  mockCanGoBack = true;
  mockSave.mockResolvedValue(null);
});

it('asks for the mobile in the spec’s words, with the country-code picker', async () => {
  await render(<PhoneAskScreen />);
  expect(screen.getByText('Add your mobile so the venue can reach you')).toBeTruthy();
  expect(screen.getByTestId('phone-field-code')).toBeTruthy();
  expect(screen.getByTestId('phone-field-number')).toBeTruthy();
});

it('saves the number and goes back to the screen the player was on', async () => {
  await render(<PhoneAskScreen />);
  await fireEvent.changeText(screen.getByTestId('phone-field-number'), '99123456');
  await fireEvent.press(screen.getByTestId('phone-ask-save'));
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ iso2: 'CY', dialCode: '+357' }), '99123456');
  expect(mockBack).toHaveBeenCalledTimes(1);
});

// Retest 14 December, item 1: the booking the ask interrupted goes on once
// the mobile is saved (lib/booking-resume.ts), never when it isn't.
const RESUME: BookingResume = {
  venueId: 'v1',
  selection: { day: '2026-12-16', start: '17:00', minutes: 60, format: '5-a-side', playersPerSide: 5 },
  pitchKey: 'p1',
  choice: { mode: 'pay_all', kind: 'whole', pitchIds: ['p1'], pay: { method: 'card', acceptNonRefundable: false, useCredit: false } },
};

it('saved: the booking it interrupted can go on where the player was', async () => {
  holdBookingResume(RESUME);
  await render(<PhoneAskScreen />);
  await fireEvent.changeText(screen.getByTestId('phone-field-number'), '99990001');
  await fireEvent.press(screen.getByTestId('phone-ask-save'));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(takeBookingResume('v1')).toEqual(RESUME);
});

it('not saved: the booking doesn’t go on', async () => {
  holdBookingResume(RESUME);
  mockSave.mockResolvedValue('Another Futty account already uses this mobile.');
  await render(<PhoneAskScreen />);
  await fireEvent.changeText(screen.getByTestId('phone-field-number'), '99990001');
  await fireEvent.press(screen.getByTestId('phone-ask-save'));
  expect(takeBookingResume('v1')).toBeNull();
});

it('opened on its own, saving goes Home', async () => {
  mockCanGoBack = false;
  await render(<PhoneAskScreen />);
  await fireEvent.changeText(screen.getByTestId('phone-field-number'), '99123456');
  await fireEvent.press(screen.getByTestId('phone-ask-save'));
  expect(mockReplace).toHaveBeenCalledWith('/');
});

it('a wrong length is said under the field', async () => {
  await render(<PhoneAskScreen />);
  await fireEvent.changeText(screen.getByTestId('phone-field-number'), '9912');
  mockSave.mockResolvedValue('Cyprus numbers should be 8 digits.');
  await fireEvent.press(screen.getByTestId('phone-ask-save'));
  expect(screen.getByTestId('phone-ask-error').props.children).toBe('Cyprus numbers should be 8 digits.');
  expect(mockBack).not.toHaveBeenCalled();
});

it('a number another account uses: the spec’s line, and the player stays', async () => {
  mockSave.mockResolvedValue('Another Futty account already uses this mobile.');
  await render(<PhoneAskScreen />);
  await fireEvent.changeText(screen.getByTestId('phone-field-number'), '99123456');
  await fireEvent.press(screen.getByTestId('phone-ask-save'));
  expect(screen.getByText('Another Futty account already uses this mobile.')).toBeTruthy();
  expect(mockBack).not.toHaveBeenCalled();
});

// Launch blocker, TestFlight 1.0.0 (14): on iPhone the keyboard closed after
// one digit and the field emptied, because the screen set presentation (and
// its title) on itself after opening. The root layout sets both now
// (tests/navigation/phone-ask-modal.test.tsx).
it('keeps the digits typed when it re-renders, and never changes how it is presented', async () => {
  const view = await render(<PhoneAskScreen />);
  await fireEvent.changeText(screen.getByTestId('phone-field-number'), '9');
  await view.rerender(<PhoneAskScreen />);
  expect(screen.getByTestId('phone-field-number').props.value).toBe('9');
  await fireEvent.changeText(screen.getByTestId('phone-field-number'), '99123456');
  await view.rerender(<PhoneAskScreen />);
  expect(screen.getByTestId('phone-field-number').props.value).toBe('99123456');
  for (const options of mockOwnOptions) {
    expect(options ?? {}).not.toHaveProperty('presentation');
    expect(options ?? {}).not.toHaveProperty('title');
  }
});
