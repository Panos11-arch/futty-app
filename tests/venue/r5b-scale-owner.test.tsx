// R5b (Futty Redesign 2): the venue owner screens at 200% text, from the
// app's slider and from the phone's own size, in light and dark. Names,
// times, pitches and amounts are never cut to one line or "…"; nothing
// scrolls sideways (the day calendar's pitch columns excepted, tested in
// day-calendar.test.tsx); there is room under the last card. Every amount is
// the fixture's, shown as the server sent it.
import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { ScrollView } from 'react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { ClosuresView } from '@/components/venue/closures-view';
import { CreditsView } from '@/components/venue/credits-view';
import { CustomersView } from '@/components/venue/customers-view';
import { CustomerView } from '@/components/venue/customer-view';
import { DebtsView } from '@/components/venue/debts-view';
import { HoursView } from '@/components/venue/hours-view';
import { MoneyView } from '@/components/venue/money-view';
import { PayoutsView } from '@/components/venue/payouts-view';
import { PitchesView } from '@/components/venue/pitches-view';
import { PricesView } from '@/components/venue/prices-view';
import { BookingsListView } from '@/components/venue/bookings-list-view';
import { resetRpc, rpc as mockRpc, rpcReplies } from '@/components/venue/setup-test-helpers';
import { space } from '@/constants/futty-theme';
import { overview } from '@/lib/payouts.fixtures';
import {
  bookingsList,
  creditsList,
  customersList,
  debtsList,
  playerDetail,
  revenueScreen,
} from '@/lib/venue-money.fixtures';

loadWithFile(ScrollView);

let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 320, height: 568, scale: 2, fontScale: mockFontScale }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (fn: string, args: unknown) => mockRpc(fn, args) } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('expo-file-system', () => ({ File: jest.fn(), Paths: { cache: 'cache' } }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

const LARGEST = [
  ['the slider, light', 2, 1, 'light'],
  ['the slider, dark', 2, 1, 'dark'],
  ['the phone, light', 1, 2, 'light'],
  ['the phone, dark', 1, 2, 'dark'],
] as const;

async function show(ui: ReactElement, slider: number, phone: number, appearance: 'light' | 'dark') {
  mockFontScale = phone;
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(
    <TestThemeProvider settings={{ textScale: slider, appearance }} system={{ fontScale: phone }}>
      {ui}
    </TestThemeProvider>,
  );
}

/** Words that must never be cut: amounts, times, dates and the fixtures' names. */
const MATTERS = /€|\d{1,2}:\d{2}|\d{1,2} [A-Z][a-z]{2}|Andreas|Maria Georgiou|Nikos|Eleni|Pitch [ABC]|Nuevo Campo/;

type Host = { type: unknown; props: Record<string, unknown>; children: (Host | string)[] };

/** Every host element under the screen's root. */
function hosts(): Host[] {
  const out: Host[] = [];
  const walk = (el: Host) => {
    out.push(el);
    for (const c of el.children) if (typeof c !== 'string') walk(c);
  };
  walk(screen.root as unknown as Host);
  return out;
}

const flat = (style: unknown) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

function expectNothingCut() {
  let checked = 0;
  for (const text of screen.queryAllByText(/./, { includeHiddenElements: true })) {
    const words = [text.props.children].flat(Infinity).filter((c) => typeof c === 'string').join('');
    if (MATTERS.test(words)) {
      checked += 1;
      expect({ words, numberOfLines: text.props.numberOfLines }).toEqual({ words, numberOfLines: undefined });
    }
  }
  // The screen has loaded: there were names, times or amounts to check.
  expect(checked).toBeGreaterThan(0);
}

function expectNoSidewaysScroll() {
  expect(hosts().filter((h) => h.type === 'RCTScrollView' && h.props.horizontal)).toHaveLength(0);
}

function expectRoomUnderLastCard() {
  const scroll = hosts().find((h) => h.type === 'RCTScrollView' && !h.props.horizontal);
  expect(scroll).toBeTruthy();
  const style = flat(scroll!.props.contentContainerStyle);
  expect(Number(style.paddingBottom ?? style.padding ?? 0)).toBeGreaterThanOrEqual(space.xxl);
}

beforeEach(() => {
  resetRpc();
  rpcReplies.venue_revenue = () => ({ data: revenueScreen(), error: null });
  rpcReplies.venue_credit_list = () => ({ data: creditsList(), error: null });
  rpcReplies.venue_debt_list = () => ({ data: debtsList(), error: null });
  rpcReplies.venue_customers = () => ({ data: customersList(), error: null });
  rpcReplies.venue_customer = () => ({ data: playerDetail(), error: null });
  rpcReplies.venue_bookings_list = () => ({ data: bookingsList(), error: null });
});

const SCREENS: [string, () => ReactElement, string][] = [
  ['Money', () => <MoneyView venueId="v1" />, 'revenue-total-venue'],
  ['Credits', () => <CreditsView venueId="v1" />, `credit-${creditsList()[0].profile_id}`],
  ['Debts', () => <DebtsView venueId="v1" />, `debt-${debtsList()[0].debt_id}`],
  ['Customers', () => <CustomersView venueId="v1" onOpen={jest.fn()} />, 'customer-row-player-' + (customersList()[0] as { profile_id?: string }).profile_id],
  ['A customer', () => <CustomerView venueId="v1" kind="player" id="p1" />, 'customer-hero'],
  ['Bookings', () => <BookingsListView venueId="v1" />, ''],
  ['Opening hours', () => <HoursView venueId="v1" />, 'hours-day-1'],
  ['Prices', () => <PricesView venueId="v1" />, ''],
  ['Pitches', () => <PitchesView venueId="v1" />, ''],
  ['Closures', () => <ClosuresView venueId="v1" />, ''],
  [
    'Payouts',
    () => <PayoutsView state={{ status: 'ready', data: overview() }} venueName="Nuevo Campo Larnaca Seafront" onRetry={jest.fn()} onStripe={jest.fn()} onOpenPayout={jest.fn()} />,
    'payouts-hero',
  ],
];

describe.each(SCREENS)('R5b at 200%%: %s', (_name, ui, readyID) => {
  it.each(LARGEST)('from %s: nothing cut, nothing sideways, room under the last card', async (_how, slider, phone, appearance) => {
    await show(ui(), slider, phone, appearance);
    if (readyID) await screen.findByTestId(readyID);
    else await screen.findAllByText(MATTERS);
    expectNothingCut();
    expectNoSidewaysScroll();
    expectRoomUnderLastCard();
  });
});
