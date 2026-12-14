// Step 4 (13 December): Call and WhatsApp in the venue dashboard's booking
// sheet on a Greek phone (spec 13 "Moving bookings, refunds until kickoff and
// phone numbers", section 1). The labels and the load error are Greek, no
// English is left but names and WhatsApp's own name, no name is cut, the
// buttons sit beside the name at 100% and under it at 200% (the app's slider
// and the phone's text size), light and dark. English is pinned word for word
// in components/venue/booking-sheet.test.tsx.
import { act, screen, within } from '@testing-library/react-native';
import { Modal, StyleSheet } from 'react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { BookingSheet, type BookingSheetActions } from '@/components/venue/booking-sheet';
import type { Roster } from '@/lib/venue-today';
import { appBooking, appRoster, rosterPlayer, venueQuote } from '@/lib/venue-today.fixtures';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';
import { expectWordsRules } from '@/tests/words';

loadWithFile(Modal, BookingSheet);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => 'el' }));

let mockPhones: unknown[] | 'fail' = [];
const mockRpc = jest.fn(async (fn: unknown) => {
  if (fn !== 'venue_booking_phones') return { data: [], error: null };
  return mockPhones === 'fail' ? { data: null, error: { message: 'boom' } } : { data: mockPhones, error: null };
});
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (fn: unknown) => mockRpc(fn) } }));

function actions(): BookingSheetActions {
  return {
    tickCash: jest.fn(async () => null),
    runCollection: jest.fn(async () => null),
    markCounterPaid: jest.fn(async () => null),
    cancelCounter: jest.fn(async () => null),
    venueQuote: jest.fn(async () => ({ quote: venueQuote() })),
    venueCancel: jest.fn(async () => ({ status: 'cancelled' as const })),
    offerPlayer: jest.fn(async () => null),
    withdrawPlayer: jest.fn(async () => null),
    markArrived: jest.fn(async () => null),
    unmarkArrived: jest.fn(async () => null),
  };
}

/** Names and WhatsApp's own name: data, not words. */
// NG: the booker's avatar, the initials of a name.
const DATA = ['Χαράλαμπος Παπαχριστοδούλου', 'Andreas', 'Eleni', 'WhatsApp', 'NG'];
const LONG = 'Χαράλαμπος Παπαχριστοδούλου';

const row = (o: Record<string, unknown>) => ({
  booking_id: 'b-app',
  profile_id: 'u1',
  name: LONG,
  phone: '+357 99 123456',
  is_minor: false,
  is_booker: false,
  ...o,
});

async function open(roster: Roster, scheme: 'light' | 'dark', slider: number, phone: number) {
  await show(
    <BookingSheet
      venueId="v1"
      visible
      onClose={jest.fn()}
      booking={appBooking()}
      state={{ status: 'ready', roster }}
      onRetry={jest.fn()}
      actions={actions()}
    />,
    scheme,
    slider,
    phone,
  );
  await act(async () => {});
}

const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style ?? {});

describe('Call and WhatsApp in Greek', () => {
  it.each(CASES)('%s, %s: an adult, an under-18, and a booker without a share', async (scheme, _l, slider, phone) => {
    mockPhones = [
      row({ profile_id: 'u9', name: 'Andreas', is_booker: true }),
      row({ profile_id: 'u1' }),
      row({ profile_id: 'u2', name: 'Eleni', phone: '99111222', is_minor: true }),
    ];
    await open(
      appRoster({
        booker_name: 'Andreas',
        players: [
          rosterPlayer({ share_id: 's1', profile_id: 'u1', name: LONG }),
          rosterPlayer({ share_id: 's2', profile_id: 'u2', name: 'Eleni' }),
        ],
      }),
      scheme,
      slider,
      phone,
    );
    expect(screen.getByLabelText(`Κλήση: ${LONG}`)).toBeTruthy();
    expect(screen.getByLabelText(`WhatsApp: ${LONG}`)).toBeTruthy();
    expect(screen.getByLabelText('Κλήση: Eleni')).toBeTruthy();
    expect(screen.queryByLabelText('WhatsApp: Eleni')).toBeNull();
    expect(screen.getByLabelText('Κλήση: Andreas')).toBeTruthy();
    expect(screen.getByLabelText('WhatsApp: Andreas')).toBeTruthy();
    expectNotCut(LONG);
    // Retest 14 December: a booker without a share has their own card too.
    expectNotCut('Andreas');
    expectNotCut('Έκανε την κράτηση');
    expect(englishLeft(DATA)).toEqual([]);
    expectWordsRules();
    // Beside the name at 100%; under it from 120%, so a long name keeps its room.
    const large = slider * phone >= 1.2;
    expect(flat('player-s1-phone-line').flexDirection).toBe(large ? undefined : 'row');
    expect(flat('booker-phone-line').flexDirection).toBe(large ? undefined : 'row');
  });

  it.each(CASES)('%s, %s: the numbers did not load', async (scheme, _l, slider, phone) => {
    mockPhones = 'fail';
    await open(appRoster(), scheme, slider, phone);
    const line = 'Δεν ήταν δυνατή η φόρτωση των κινητών. Δοκίμασε ξανά.';
    expect(within(screen.getByTestId('booking-sheet-phones-failed')).getByText(line)).toBeTruthy();
    expectNotCut(line);
    expect(englishLeft(['Nikos Georgiou', 'Eleni', 'Marios', 'Petros', 'NG'])).toEqual([]);
  });
});
