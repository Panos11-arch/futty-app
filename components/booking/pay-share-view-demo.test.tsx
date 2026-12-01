// A player who joins a game at the demo venue (spec 13 "Demo venue"): Pay at
// venue only. The pitch part in cash at the venue, from the server; nothing by
// card, no cash choice, no card breakdown and no cancellation line.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { PayShareView, type PayShareViewProps } from '@/components/booking/pay-share-view';
import { detailFixture } from '@/lib/booking-search.fixtures';
import type { PayShareData } from '@/lib/booking-search';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const now = new Date('2026-11-16T08:00:00Z');
const terms = { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 };

function props(data: Partial<PayShareData> = {}, overrides: Partial<PayShareViewProps> = {}): PayShareViewProps {
  return {
    data: {
      status: 'ready',
      data: {
        // Odd amounts from the server, so nothing here is worked out by the app.
        detail: detailFixture({ cash_allowed: true, me: { amount_cents: 680, cash: { cash_cents: 567, card_cents: 79 } } }),
        blocked: false,
        cancellation: terms,
        demo: true,
        ...data,
      },
    },
    onRetry: jest.fn(),
    onPay: jest.fn(),
    paying: false,
    error: null,
    now,
    ...overrides,
  };
}

describe('PayShareView at the demo venue', () => {
  it("shows only the server's pitch part at the venue", async () => {
    await render(<PayShareView {...props()} />);
    expect(screen.getByText('You pay €5.67 in cash at the venue.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay the pitch in cash at the venue' })).toBeNull();
    expect(screen.queryByText('€0.79')).toBeNull();
    expect(screen.queryByText('€6.80')).toBeNull();
    expect(screen.queryByText(/Service fee/)).toBeNull();
    expect(screen.queryByTestId('cancellation')).toBeNull();
  });

  it('Book pays at the venue: cash, no credit', async () => {
    const p = props();
    await render(<PayShareView {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Book' }));
    expect(p.onPay).toHaveBeenCalledWith({ method: 'cash', acceptNonRefundable: false, useCredit: false });
  });

  it('a player in debt still cannot pay', async () => {
    await render(<PayShareView {...props({ blocked: true })} />);
    expect(screen.queryByRole('button', { name: 'Book' })?.props.accessibilityState?.disabled ?? true).toBe(true);
  });

  it('not the demo venue: as before, card first', async () => {
    await render(<PayShareView {...props({ demo: false })} />);
    expect(screen.getByRole('button', { name: 'Pay €6.80' })).toBeTruthy();
  });
});
