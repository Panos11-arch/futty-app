// R5c part 2 (restyle only, README rules with 04 Home as the example): the
// Losers pay leave screen's money lines sit on one white card (radius 24),
// and its confirm button is the one main pill. The words and amounts are the
// server's, as today (components/booking/losers-pay-leave-view.test.tsx).
import { screen } from '@testing-library/react-native';

import { LosersPayLeaveView, type LosersPayLeaveViewProps } from '@/components/booking/losers-pay-leave-view';
import { flatStyle } from '@/components/ui/test-utils';
import { controlSize, radius } from '@/constants/futty-theme';
import type { LeaveQuote } from '@/lib/booking-losers-pay';
import { primeRules } from '@/lib/rules.fixtures';

import { A11Y_CASES, expectFollows, showWith } from './a11y';
import { CASES, expectNotCut, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

beforeEach(() => primeRules());

const leave: LeaveQuote = {
  booking_id: 'b1',
  held: true,
  window: 'middle',
  held_cents: 960,
  capture_cents: 480,
  credit_cents: 380,
  released_cents: 480,
  venue_name: 'Kamares',
};
const props: LosersPayLeaveViewProps = {
  action: 'leave',
  state: { status: 'ready', data: leave },
  onRetry: jest.fn(),
  onConfirm: jest.fn(async () => ({ status: 'done' as const })),
  onKeep: jest.fn(),
  onDone: jest.fn(),
};

describe('Losers pay: leave this game', () => {
  it.each(['light', 'dark'] as const)('%s: the money lines on one white card; confirm is the main pill', async (scheme) => {
    await show(<LosersPayLeaveView {...props} />, scheme, 1, 1);
    const quote = screen.getByTestId('losers-pay-leave-quote');
    expect(flatStyle(quote).borderRadius).toBe(radius.card);
    expect(flatStyle(quote).backgroundColor).toBe(palette(scheme).surface);
    expect(flatStyle(screen.getByTestId('losers-pay-leave-confirm')).minHeight).toBe(controlSize.pill.lg);
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<LosersPayLeaveView {...props} />, scheme, slider, phone);
    expectNotCut('Leave this game');
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<LosersPayLeaveView {...props} />, scheme, key);
    expectFollows('Leave this game', key);
  });
});
