// S5: the venue page screen (app/venue/[id].tsx) wires the view to the
// server: which tab it opens on, the Book tab's choices, the payment sheet
// on Continue, and where each tap goes.
import { act, render, screen } from '@testing-library/react-native';
import { Linking, Share } from 'react-native';

import VenueScreen from '@/app/venue/[id]';
import type { CheckoutViewProps } from '@/components/booking/checkout-view';
import type { VenuePageViewProps } from '@/components/venue/venue-page-view';
import { phoneSavedForBooking, takeBookingResume } from '@/lib/booking-resume';

import { openedProfiles } from '../profile-sheet-mock';

let mockParams: Record<string, string> = {};
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockScreenOptions = jest.fn();
let mockView: VenuePageViewProps | null = null;
let mockCheckout: CheckoutViewProps | null = null;
const mockSlotCheckout = jest.fn();
let mockCheckoutState: Record<string, unknown> = {};
const mockSlots = jest.fn();
const mockWeather = jest.fn();
const mockLoadRefresh = jest.fn();
const mockOnReturn = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: () => mockBack() },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: ({ options }: { options: unknown }) => (mockScreenOptions(options), null) },
  // Runs on mount, as the screen comes into view.
  useFocusEffect: (cb: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(() => cb(), [cb]),
}));
jest.mock('@stripe/stripe-react-native', () => ({ usePaymentSheet: () => ({ initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }) }));
jest.mock('@/components/venue/venue-page-view', () => ({
  VenuePageView: (p: VenuePageViewProps) => ((mockView = p), null),
}));
jest.mock('@/components/booking/checkout-view', () => ({
  CheckoutView: (p: CheckoutViewProps) => ((mockCheckout = p), null),
  dayTimeLabel: () => 'Thu 26 Nov · 20:00',
}));
// Where a swipe down closes the payment sheet (the Sheet's own default is 'anywhere').
let mockCloseOnSwipe: string | undefined;
// Retest 14 December: what the sheet calls once it has left the screen.
let mockSheetDismissed: (() => void) | undefined;
// Like the real Sheet, its content stays mounted while it slides away once
// it has been open (the title stands for "on screen").
jest.mock('@/components/ui', () => ({
  ...jest.requireActual('@/components/ui'),
  Sheet: ({
    visible,
    children,
    title,
    closeOnSwipe,
    onDismissed,
  }: {
    visible: boolean;
    children: unknown;
    title: string;
    closeOnSwipe?: string;
    onDismissed?: () => void;
  }) => {
    if (title === 'Thu 26 Nov · 20:00') {
      mockCloseOnSwipe = closeOnSwipe;
      mockSheetDismissed = onDismissed;
    }
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    const { useRef } = jest.requireActual<typeof import('react')>('react');
    const shown = useRef(false);
    if (visible) shown.current = true;
    return shown.current ? (
      <>
        {visible ? <Text>{title}</Text> : null}
        {children as never}
      </>
    ) : null;
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/components/venue/weather-strip', () => ({ WeatherStrip: () => null }));
const venueData = {
  venue: { id: 'v1', name: 'Nuevo Campo', address: 'Kamares', city: 'Limassol', google_maps_link: null, allows_6v6_on_5s: false },
};
jest.mock('@/lib/use-venue-page', () => ({
  useVenuePage: () => ({ state: { status: 'ready', data: venueData, photoUrls: {} }, reload: jest.fn() }),
}));
jest.mock('@/lib/use-venue-slots', () => ({
  useVenueFormats: () => ({ status: 'ready', formats: ['5-a-side', '7-a-side'], pitchCount: 2 }),
  useVenueSlots: (...a: unknown[]) => (mockSlots(...a), { state: { status: 'idle' }, reload: jest.fn() }),
}));
jest.mock('@/lib/booking-search', () => ({
  ...jest.requireActual('@/lib/booking-search'),
  fetchSearchOptions: jest.fn(),
  useLoad: (key: string | null) => ({
    state: { status: 'ready', data: { today: '2026-11-26', window_days: 6, is_premium: false, six_on_five_available: false } },
    reload: jest.fn(),
    refresh: () => mockLoadRefresh(key),
  }),
}));
jest.mock('@/lib/use-slot-checkout', () => ({
  useSlotCheckout: (...a: unknown[]) => (
    mockSlotCheckout(...a),
    {
      quote: { status: 'loading' },
      pitches: { status: 'ready', data: [{ pitch_ids: ['p2'], label: 'Pitch 2' }] },
      retry: jest.fn(),
      pay: jest.fn(),
      paying: false,
      error: null,
      errorLink: null,
      bookingHeld: false,
      ...mockCheckoutState,
    }
  ),
}));
jest.mock('@/lib/venue-highlights', () => ({ fetchVenueHighlights: jest.fn(() => new Promise(() => undefined)) }));
jest.mock('@/lib/use-owed', () => ({
  useDebtBlock: () => ({ message: null, blocked: false }),
  useReloadOnReturn: (reload: () => void) => mockOnReturn(reload),
}));
jest.mock('@/lib/use-weather', () => ({ useGameWeather: (...a: unknown[]) => (mockWeather(...a), { weather: null, loading: false }) }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// R7b: signed out here; the credit row has its own tests (venue-home-tab, credit-purchase).
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null }) }));
const mockCoordinates = jest.fn((_id: string) => ({ latitude: 34.69, longitude: 33.09 }));
jest.mock('@/lib/venue-location', () => ({
  ...jest.requireActual('@/lib/venue-location'),
  useVenueCoordinates: (id: string) => mockCoordinates(id),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockView = null;
  mockCheckout = null;
  mockCheckoutState = {};
  mockParams = { id: 'v1' };
});

const view = () => mockView!;

describe('the venue page screen', () => {
  it('opens on Home from anywhere else, with no header over the photos', async () => {
    await render(<VenueScreen />);
    expect(view().tab).toBe('home');
    expect(mockScreenOptions).toHaveBeenLastCalledWith(expect.objectContaining({ headerShown: false }));
  });

  // Bug hunt 11–12 December, bug 13: Tina opened from a venue knows its cancellation rules.
  it('Ask Tina opens a new chat with this venue', async () => {
    await render(<VenueScreen />);
    await act(async () => view().onHelp?.());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/futty-ai/[id]', params: { id: 'new', venueId: 'v1' } });
  });

  it('from Book a pitch: opens on Book, with the time chosen there', async () => {
    mockParams = { id: 'v1', day: '2026-11-27', start: '20:00', end: '21:30' };
    await render(<VenueScreen />);
    expect(view().tab).toBe('book');
    expect(view().book.selection).toEqual({ day: '2026-11-27', start: '20:00', minutes: 90, format: '5-a-side', playersPerSide: 5 });
    expect(mockSlots).toHaveBeenLastCalledWith('v1', '2026-11-27', '5-a-side', 90, 5);
    expect(mockSlotCheckout).toHaveBeenLastCalledWith(
      { venueId: 'v1', day: '2026-11-27', start: '20:00', end: '21:30', format: '5-a-side', playersPerSide: 5 },
      expect.anything(),
      expect.objectContaining({ onPhoneAsk: expect.any(Function) }),
    );
    expect(mockWeather).toHaveBeenLastCalledWith('v1', { day: '2026-11-27', start: '20:00', end: '21:30' });
  });

  it('from Book a pitch with 6 v 6 chosen: keeps it', async () => {
    mockParams = { id: 'v1', tab: 'book', day: '2026-11-27', start: '20:00', end: '21:00', format: '5-a-side', playersPerSide: '6' };
    await render(<VenueScreen />);
    expect(view().book.selection).toEqual({ day: '2026-11-27', start: '20:00', minutes: 60, format: '5-a-side', playersPerSide: 6 });
  });

  it('tab=book opens on Book with today, the first format and no time yet', async () => {
    mockParams = { id: 'v1', tab: 'book' };
    await render(<VenueScreen />);
    expect(view().tab).toBe('book');
    expect(view().book.selection).toEqual({ day: '2026-11-26', start: null, minutes: 60, format: '5-a-side', playersPerSide: 5 });
    expect(view().book.pitches).toBeNull();
    expect(mockSlotCheckout).toHaveBeenLastCalledWith(null, expect.anything(), expect.anything());
  });

  it('choosing on Book updates the choice and forgets the pitch tapped', async () => {
    mockParams = { id: 'v1', tab: 'book' };
    await render(<VenueScreen />);
    await act(async () => view().book.onPitch('p3'));
    expect(view().book.pitchKey).toBe('p3');
    await act(async () => view().book.onSelect({ ...view().book.selection, start: '19:00' }));
    expect(view().book.selection.start).toBe('19:00');
    expect(view().book.pitchKey).toBeNull();
  });

  it('Continue opens the payment sheet on the chosen pitch; closing it stays on the page', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    await render(<VenueScreen />);
    expect(mockCheckout).toBeNull();
    await act(async () => view().book.onContinue('p2'));
    expect(screen.getByText('Thu 26 Nov · 20:00')).toBeTruthy();
    expect(mockCheckout).toMatchObject({ variant: 'sheet', pitchKey: 'p2', venueName: 'Nuevo Campo' });
  });

  // Panos, 11 December: scrolling the payment sheet's choices back up closed
  // the sheet. Its content scrolls, so only the handle and title close it.
  it('the payment sheet closes on a swipe at its handle only, so its choices scroll', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    await render(<VenueScreen />);
    await act(async () => view().book.onContinue('p2'));
    expect(mockCloseOnSwipe).toBe('handle');
  });

  // Panos, 6 December: closing the sheet cleared its pitch while it slid away,
  // so the checkout showed "This pitch was just taken" and the sheet stuck.
  it('closing the sheet keeps its pitch while it slides away; Continue again opens it on the new pitch', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    await render(<VenueScreen />);
    await act(async () => view().book.onContinue('p2'));
    await act(async () => mockCheckout!.onHelp!());
    expect(screen.queryByText('Thu 26 Nov · 20:00')).toBeNull();
    expect(mockCheckout?.pitchKey).toBe('p2');
    await act(async () => view().book.onContinue('p3'));
    expect(screen.getByText('Thu 26 Nov · 20:00')).toBeTruthy();
    expect(mockCheckout?.pitchKey).toBe('p3');
  });

  // Pay fails without a word (30 November).
  it('a Pay error reaches the sheet; "See My bookings" closes the sheet, then opens My bookings', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '18:00', end: '19:00' };
    mockCheckoutState = { error: 'You already have an 18:00 booking here. See My bookings.', errorLink: 'my-bookings' };
    await render(<VenueScreen />);
    await act(async () => view().book.onContinue('p2'));
    expect(mockCheckout?.error).toBe('You already have an 18:00 booking here. See My bookings.');
    await act(async () => mockCheckout!.onErrorPress!());
    expect(screen.queryByText('Thu 26 Nov · 20:00')).toBeNull();
    expect(mockPush).toHaveBeenCalledWith('/my-bookings');
  });

  it('an error with nowhere to go is not a link', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '18:00', end: '19:00' };
    mockCheckoutState = { error: 'Your hold ran out. Choose again.', errorLink: null };
    await render(<VenueScreen />);
    await act(async () => view().book.onContinue('p2'));
    expect(mockCheckout?.error).toBe('Your hold ran out. Choose again.');
    expect(mockCheckout?.onErrorPress).toBeUndefined();
  });

  // S20, Team vs team (a friend chat → Book a pitch): the payment sheet starts on half pitch.
  it('Team vs team: the payment sheet starts on half pitch; otherwise its own default', async () => {
    const { armBookingPreselect } = jest.requireActual<typeof import('@/lib/booking-preselect')>('@/lib/booking-preselect');
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    armBookingPreselect({ oppositionTeamId: 't-ben' });
    const team = await render(<VenueScreen />);
    await act(async () => view().book.onContinue('p2'));
    expect(mockCheckout).toMatchObject({ initialKind: 'half' });
    await team.unmount();

    armBookingPreselect({ inviteProfileId: 'p-ben' });
    await render(<VenueScreen />);
    await act(async () => view().book.onContinue('p2'));
    expect(mockCheckout?.initialKind).toBeUndefined();
    armBookingPreselect(null);
  });

  it('Back, Share, Website and Call, a player and a team', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<VenueScreen />);
    view().onBack();
    expect(mockBack).toHaveBeenCalled();
    view().onShare();
    expect(share).toHaveBeenCalledWith({ message: expect.stringContaining('Nuevo Campo\nKamares, Limassol') });
    view().onOpenUrl('tel:+35722123456');
    expect(open).toHaveBeenCalledWith('tel:+35722123456');
    // S22 (b): a top player opens the profile sheet, not the page.
    await act(async () => view().home.onPlayer('pl1'));
    expect(openedProfiles.at(-1)).toEqual({ profileId: 'pl1' });
    expect(mockPush).not.toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'pl1' } });
    view().home.onTeam('t1');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't1' } });
  });

  it('changing tab', async () => {
    await render(<VenueScreen />);
    await act(async () => view().onTabChange('facilities'));
    expect(view().tab).toBe('facilities');
  });
});

describe('S17: the Home tab\'s map and today\'s weather', () => {
  afterEach(() => jest.useRealTimers());

  it('Home: the venue\'s coordinates, and the weather at the venue this hour (Cyprus time)', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-27T12:40:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
    await render(<VenueScreen />);
    expect(mockCoordinates).toHaveBeenCalledWith('v1');
    expect(view().home.coordinates).toEqual({ latitude: 34.69, longitude: 33.09 });
    expect(mockWeather).toHaveBeenCalledWith('v1', { day: '2026-11-27', start: '14:00', end: '15:00' });
    expect(view().home.weather).toEqual({ weather: null, loading: false });
  });

  it('other tabs don\'t ask for today\'s weather (only Book\'s chosen time)', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-27T12:40:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
    mockParams = { id: 'v1', tab: 'book' };
    await render(<VenueScreen />);
    expect(mockWeather).not.toHaveBeenCalledWith('v1', { day: '2026-11-27', start: '14:00', end: '15:00' });
  });

  it('a tap on the map opens Directions: on Android straight to Google Maps', async () => {
    const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
    const os = Platform.OS;
    Platform.OS = 'android';
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<VenueScreen />);
    await act(async () => view().home.onMap?.());
    expect(open).toHaveBeenCalledWith(expect.stringContaining('google.com/maps'));
    Platform.OS = os;
  });
});

// Android retest, 14 December, item 1: after saving the mobile the phone ask
// asked for, the app went back to the venue page on Home with the booking's
// choices lost. Now the page holds them, closes its sheet, opens the ask,
// and once the mobile is saved goes on with the same booking: Book, the
// same day, time, format and pitch, the payment sheet open on the same way
// to pay.
describe('the phone ask in the middle of a booking', () => {
  const choice = {
    mode: 'pay_all' as const,
    kind: 'whole' as const,
    pitchIds: ['p2'],
    pay: { method: 'card' as const, acceptNonRefundable: false, useCredit: false },
  };
  const checkoutOptions = () => mockSlotCheckout.mock.calls.at(-1)![2] as { onPhoneAsk: (c: typeof choice) => void };

  beforeEach(() => {
    takeBookingResume('v1');
    mockSheetDismissed = undefined;
  });

  it('Pay with no mobile: the sheet closes first, then the ask opens', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    await render(<VenueScreen />);
    await act(async () => view().book.onContinue('p2'));
    await act(async () => checkoutOptions().onPhoneAsk(choice));
    expect(screen.queryByText('Thu 26 Nov · 20:00')).toBeNull();
    expect(mockPush).not.toHaveBeenCalledWith('/account/phone');
    await act(async () => mockSheetDismissed!());
    expect(mockPush).toHaveBeenCalledWith('/account/phone');
    // Once only: closing the sheet again later opens nothing.
    await act(async () => mockSheetDismissed!());
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('saved, the page back (even mounted afresh): the same booking on Book, the sheet open on the same choice', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    const first = await render(<VenueScreen />);
    await act(async () => view().book.onSelect({ ...view().book.selection, format: '7-a-side' }));
    await act(async () => view().book.onContinue('p2'));
    await act(async () => checkoutOptions().onPhoneAsk(choice));
    await first.unmount();
    phoneSavedForBooking();

    mockParams = { id: 'v1' };
    mockCheckout = null;
    await render(<VenueScreen />);
    expect(view().tab).toBe('book');
    expect(view().book.selection).toEqual({ day: '2026-11-26', start: '20:00', minutes: 60, format: '7-a-side', playersPerSide: 5 });
    expect(screen.getByText('Thu 26 Nov · 20:00')).toBeTruthy();
    expect(mockCheckout).toMatchObject({ variant: 'sheet', pitchKey: 'p2', startChoice: choice });
  });

  it('back without saving: the page as it opens, nothing continued', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    const first = await render(<VenueScreen />);
    await act(async () => view().book.onContinue('p2'));
    await act(async () => checkoutOptions().onPhoneAsk(choice));
    await first.unmount();

    mockParams = { id: 'v1' };
    mockCheckout = null;
    await render(<VenueScreen />);
    expect(view().tab).toBe('home');
    expect(mockCheckout).toBeNull();
  });
});

// Android retest, 14 December, item 3: the La Rouleta row showed while its
// screen said no two pitches were free. The row's quote was asked once per
// time; the player's own hold, made afterwards on one of the pitches, took
// it, and the screen's fresh quote counted that. The row now asks again.
describe('the La Rouleta row stays in step with the server', () => {
  const ROULETA = 'v1|2026-11-26|20:00|5-a-side';

  it('asks la_rouleta_quote again once a booking is held here, and again when it goes', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    const page = await render(<VenueScreen />);
    expect(mockLoadRefresh).not.toHaveBeenCalledWith(ROULETA);
    mockCheckoutState = { bookingHeld: true };
    await page.rerender(<VenueScreen />);
    expect(mockLoadRefresh).toHaveBeenCalledWith(ROULETA);
    mockLoadRefresh.mockClear();
    mockCheckoutState = { bookingHeld: false };
    await page.rerender(<VenueScreen />);
    expect(mockLoadRefresh).toHaveBeenCalledWith(ROULETA);
  });

  it('asks again on return to the page', async () => {
    mockParams = { id: 'v1', day: '2026-11-26', start: '20:00', end: '21:00' };
    await render(<VenueScreen />);
    mockLoadRefresh.mockClear();
    for (const [reload] of mockOnReturn.mock.calls) reload();
    expect(mockLoadRefresh).toHaveBeenCalledWith(ROULETA);
  });
});
