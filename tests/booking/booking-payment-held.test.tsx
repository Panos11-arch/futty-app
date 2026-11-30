// app/booking-payment.tsx: the checkout remounts whenever its quote loads
// again (back from "Pay what I owe": the skeleton, then the checkout). With a
// booking held, it must come back on the choice that created it.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { router } from 'expo-router';

import BookingPaymentScreen from '@/app/booking-payment';
import { checkoutDataFixture, pitchesFixture } from '@/lib/booking-v2.fixtures';
import { primeRules } from '@/lib/rules.fixtures';

const mockPay = jest.fn();
let mockState: Record<string, unknown> = {};

jest.mock('@/lib/use-slot-checkout', () => ({ useSlotCheckout: () => mockState }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({
    venueId: 'v1', venueName: 'Kamares Sports Centre', day: '2026-11-26', start: '20:00', end: '21:00', format: '5-a-side',
  }),
}));
jest.mock('@stripe/stripe-react-native', () => ({ usePaymentSheet: () => ({ initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }) }));
jest.mock('@/lib/use-weather', () => ({ useGameWeather: () => ({ weather: null, loading: false }) }));
jest.mock('@/components/venue/weather-strip', () => ({ WeatherStrip: () => null }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/use-owed', () => ({ useReloadOnReturn: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };
const heldChoice = {
  mode: 'each_pays_responsible' as const,
  kind: 'whole' as const,
  pitchIds: ['p3'],
  pay: { ...card, method: 'cash' as const },
  pitch: pitchesFixture()[1],
};

function held(quote: 'ready' | 'loading') {
  return {
    quote: quote === 'ready' ? { status: 'ready', data: checkoutDataFixture() } : { status: 'loading' },
    pitches: { status: 'ready', data: pitchesFixture() },
    retry: jest.fn(),
    pay: mockPay,
    paying: false,
    error: null,
    bookingHeld: true,
    heldChoice,
  };
}

const selected = (id: string) => screen.getByTestId(id).props.accessibilityState?.selected === true;

beforeEach(() => {
  jest.clearAllMocks();
  primeRules();
  // The fixtures' game is Thu 26 Nov 20:00: days away, so not non-refundable.
  jest.useFakeTimers({
    now: new Date('2026-11-23T08:00:00Z'),
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask'],
  });
});
afterEach(() => jest.useRealTimers());

it('the checkout remounted with a booking held: the same choice, locked, and Pay resumes it', async () => {
  mockState = held('ready');
  const view = await render(<BookingPaymentScreen />);
  // The quote loads again (the skeleton), then the checkout comes back.
  mockState = held('loading');
  await act(async () => view.rerender(<BookingPaymentScreen />));
  expect(screen.queryByTestId('checkout-who-each-pays')).toBeNull();
  mockState = held('ready');
  await act(async () => view.rerender(<BookingPaymentScreen />));

  expect(selected('checkout-pitch-2')).toBe(true);
  expect(selected('checkout-who-each-pays')).toBe(true);
  expect(screen.getByTestId('checkout-cash').props.value).toBe(true);
  const pay = within(screen.getByTestId('sticky-action-bar')).getByRole('button');
  expect(within(pay).getByText('Pay €0.80')).toBeTruthy();
  await fireEvent.press(pay);
  expect(mockPay).toHaveBeenCalledWith({
    mode: 'each_pays_responsible',
    kind: 'whole',
    pitchIds: ['p3'],
    pay: { ...card, method: 'cash' },
  });
});

// Pay fails without a word (30 November).
function failed(error: string, errorLink: 'my-bookings' | null) {
  return { ...held('ready'), bookingHeld: false, heldChoice: null, error, errorLink };
}

it('already booked: the line sits right above Pay; tapping it opens My bookings', async () => {
  mockState = failed('You already have an 18:00 booking here. See My bookings.', 'my-bookings');
  await render(<BookingPaymentScreen />);
  const footer = within(screen.getByTestId('checkout-footer'));
  await fireEvent.press(footer.getByRole('link', { name: 'You already have an 18:00 booking here. See My bookings.' }));
  expect(router.push).toHaveBeenCalledWith('/my-bookings');
  expect(footer.getByTestId('checkout-pay')).toBeTruthy();
});

it('the hold ran out: the line, the choices unlocked, and Pay sends the new choice', async () => {
  mockState = failed('Your hold ran out. Choose again.', null);
  await render(<BookingPaymentScreen />);
  expect(within(screen.getByTestId('checkout-footer')).getByText('Your hold ran out. Choose again.')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('checkout-pitch-2'));
  expect(selected('checkout-pitch-2')).toBe(true);
  await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
  expect(selected('checkout-who-pay-all')).toBe(true);
  await fireEvent.press(within(screen.getByTestId('sticky-action-bar')).getByRole('button'));
  expect(mockPay).toHaveBeenCalledWith(expect.objectContaining({ mode: 'pay_all', pitchIds: pitchesFixture()[1].pitch_ids }));
});
