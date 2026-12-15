import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { CheckoutView, type CheckoutViewProps } from '@/components/booking/checkout-view';
import type { CheckoutData, FreePitch } from '@/lib/booking-v2';
import { checkoutDataFixture, pitchesFixture, premiumQuoteV2Fixture, quoteV2Fixture } from '@/lib/booking-v2.fixtures';
import { i18n } from '@/lib/i18n';
import { primeRules } from '@/lib/rules.fixtures';

// Spec 13's rules as the migration's defaults (P10): the text below reads them.
beforeEach(() => {
  primeRules();
});

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const now = new Date('2026-11-23T08:00:00Z');

function props(data: CheckoutData = checkoutDataFixture(), overrides: Partial<CheckoutViewProps> = {}): CheckoutViewProps {
  return {
    venueName: 'Kamares Sports Centre',
    quote: { status: 'ready', data },
    pitches: { status: 'ready', data: pitchesFixture() },
    onRetry: jest.fn(),
    onPay: jest.fn(),
    paying: false,
    error: null,
    bookingHeld: false,
    now,
    ...overrides,
  };
}

const payButton = () => within(screen.getByTestId('sticky-action-bar')).getByRole('button');
const isDisabled = () => payButton().props.accessibilityState?.disabled === true;
const selected = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.selected === true;
const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };

describe('CheckoutView (Booking v2)', () => {
  it('heads with the day and time, then the venue, the chosen pitch, the format and the length', async () => {
    await render(<CheckoutView {...props()} />);
    expect(screen.getByText('Thu 26 Nov · 20:00')).toBeTruthy();
    // R5a: one fact per grey pill.
    const facts = within(screen.getByTestId('checkout-facts'));
    for (const fact of ['Kamares Sports Centre', 'Pitch 2', '5-a-side', '60 min']) expect(facts.getByText(fact)).toBeTruthy();
  });

  // R5a: each way to pay is a card row, a circle in front and its line under
  // it; the selected way is filled; the amounts are the server's.
  it('R5a: the ways to pay are rows with a circle; the chosen one is filled', async () => {
    await render(<CheckoutView {...props()} />);
    for (const id of ['checkout-who-pay-all', 'checkout-who-each-pays']) {
      expect(screen.getByTestId(`${id}-circle`, { includeHiddenElements: true })).toBeTruthy();
      expect(screen.queryByTestId(`${id}-check`, { includeHiddenElements: true })).toBeNull();
    }
    expect(within(screen.getByTestId('checkout-who-pay-all')).getByText('You pay the whole pitch now.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(selected('checkout-who-pay-all')).toBe(true);
    expect(screen.getByTestId('checkout-who-pay-all-check', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    expect(selected('checkout-who-pay-all')).toBe(false);
    expect(screen.getByTestId('checkout-who-each-pays-check', { includeHiddenElements: true })).toBeTruthy();
  });

  describe('the pitch list', () => {
    it('lists the free pitches with name, indoor or outdoor, surface and the server’s price; the first is preselected', async () => {
      await render(<CheckoutView {...props()} />);
      const first = within(screen.getByTestId('checkout-pitch-1'));
      expect(first.getByText('Pitch 2')).toBeTruthy();
      expect(first.getByText('Outdoor · Artificial grass')).toBeTruthy();
      expect(first.getByText('€40.00')).toBeTruthy();
      expect(within(screen.getByTestId('checkout-pitch-2')).getByText('Indoor · Artificial grass')).toBeTruthy();
      expect(selected('checkout-pitch-1')).toBe(true);
      expect(selected('checkout-pitch-2')).toBe(false);
    });

    it('tapping another pitch chooses it, and that pitch is booked', async () => {
      const p = props();
      await render(<CheckoutView {...p} />);
      await fireEvent.press(screen.getByTestId('checkout-pitch-2'));
      expect(selected('checkout-pitch-2')).toBe(true);
      expect(within(screen.getByTestId('checkout-facts')).getByText('Pitch 3')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      await fireEvent.press(payButton());
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'pay_all', kind: 'whole', pitchIds: ['p3'], pay: card });
    });

    it('a combination is listed by its venue name ("Pitch 1 + 2")', async () => {
      const combo: FreePitch = { pitch_ids: ['p1', 'p2'], label: 'Pitch 1 + 2', kind: 'combination', surface: null, indoor: false, price_cents: 9000 };
      await render(<CheckoutView {...props(undefined, { pitches: { status: 'ready', data: [combo] } })} />);
      expect(within(screen.getByTestId('checkout-pitch-1')).getByText('Pitch 1 + 2')).toBeTruthy();
      expect(within(screen.getByTestId('checkout-pitch-1')).getByText('€90.00')).toBeTruthy();
    });

    it('a pitch taken since is gone when the list comes back, and the first free one is chosen', async () => {
      const p = props();
      await render(<CheckoutView {...p} />);
      expect(selected('checkout-pitch-1')).toBe(true);
      await screen.rerender(
        <CheckoutView
          {...p}
          pitches={{ status: 'ready', data: pitchesFixture().slice(1) }}
          error="Pitch 2 is no longer free. Pick another."
        />,
      );
      expect(screen.queryByText('Pitch 2')).toBeNull();
      expect(within(screen.getByTestId('checkout-pitch-1')).getByText('Pitch 3')).toBeTruthy();
      expect(selected('checkout-pitch-1')).toBe(true);
      expect(within(screen.getByTestId('checkout-error')).getByText('Pitch 2 is no longer free. Pick another.')).toBeTruthy();
    });

    it('no free pitch: says so, and Pay stays off', async () => {
      await render(<CheckoutView {...props(undefined, { pitches: { status: 'ready', data: [] } })} />);
      expect(within(screen.getByTestId('checkout-pitches-empty')).getByText('No pitch is free at this time. Pick another time.')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      expect(isDisabled()).toBe(true);
    });
  });

  describe('whole or half pitch', () => {
    it('two big choices with one line each; whole pitch to start with', async () => {
      await render(<CheckoutView {...props()} />);
      expect(within(screen.getByTestId('checkout-kind-whole')).getByText('Whole pitch')).toBeTruthy();
      expect(within(screen.getByTestId('checkout-kind-whole')).getByText('You bring both teams.')).toBeTruthy();
      expect(within(screen.getByTestId('checkout-kind-half')).getByText('Half pitch')).toBeTruthy();
      expect(within(screen.getByTestId('checkout-kind-half')).getByText('Opponents pay half.')).toBeTruthy();
      expect(selected('checkout-kind-whole')).toBe(true);
    });

    it('"Half pitch" is hidden while the server says half pitches aren’t available', async () => {
      const quote = quoteV2Fixture({ half: { ...quoteV2Fixture().half, available: false } });
      await render(<CheckoutView {...props(checkoutDataFixture(quote))} />);
      expect(screen.queryByTestId('checkout-kind-half')).toBeNull();
      expect(screen.queryByText('Half pitch')).toBeNull();
      expect(screen.getByTestId('checkout-kind-whole')).toBeTruthy();
    });

    // S20, Team vs team: the checkout starts on half pitch; the player can
    // still pick whole. The prices are the server's, as always.
    it('starts on half pitch for Team vs team', async () => {
      const p = props(checkoutDataFixture(), { initialKind: 'half' });
      await render(<CheckoutView {...p} />);
      expect(selected('checkout-kind-half')).toBe(true);
      expect(within(screen.getByTestId('checkout-who-pay-all')).getByText('€22.25')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-kind-whole'));
      expect(selected('checkout-kind-whole')).toBe(true);
    });

    it('starts on whole pitch when half isn’t available, even for Team vs team', async () => {
      const quote = quoteV2Fixture({ half: { ...quoteV2Fixture().half, available: false } });
      const p = props(checkoutDataFixture(quote), { initialKind: 'half' });
      await render(<CheckoutView {...p} />);
      expect(screen.queryByTestId('checkout-kind-half')).toBeNull();
      expect(selected('checkout-kind-whole')).toBe(true);
    });
  });

  describe('the ways to pay, each with its server price', () => {
    it('example 1: whole pitch, pay for everyone, €44.50', async () => {
      const p = props();
      await render(<CheckoutView {...p} />);
      const all = within(screen.getByTestId('checkout-who-pay-all'));
      expect(all.getByText('Pay for everyone')).toBeTruthy();
      expect(all.getByText('€44.50')).toBeTruthy();
      expect(all.getByText('You pay the whole pitch now.')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      expect(within(screen.getByTestId('checkout-price')).getByText('€40.00')).toBeTruthy();
      expect(within(screen.getByTestId('checkout-price')).getByText('€4.50')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Pay €44.50' })).toBeTruthy();
      await fireEvent.press(payButton());
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'pay_all', kind: 'whole', pitchIds: ['p2'], pay: card });
    });

    it('example 2: whole pitch, pay for myself, €4.45 each, and one line about the €40.00 hold', async () => {
      const p = props();
      await render(<CheckoutView {...p} />);
      const mine = within(screen.getByTestId('checkout-who-each-pays'));
      expect(mine.getByText('Pay for myself')).toBeTruthy();
      expect(mine.getByText('€4.45 each')).toBeTruthy();
      expect(mine.getByText('You pay your share. You cover unpaid spots.')).toBeTruthy();
      expect(screen.queryByTestId('checkout-guarantee')).toBeNull();
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      expect(within(screen.getByTestId('checkout-guarantee')).getByText(
        'We hold €40.00 on your card for unpaid spots, taken 2 hours after the game.',
      )).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Pay €4.45' }));
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'each_pays_responsible', kind: 'whole', pitchIds: ['p2'], pay: card });
    });

    it('example 4: half pitch, pay for everyone, €22.25 for your team’s half', async () => {
      const p = props();
      await render(<CheckoutView {...p} />);
      await fireEvent.press(screen.getByTestId('checkout-kind-half'));
      const all = within(screen.getByTestId('checkout-who-pay-all'));
      expect(all.getByText('€22.25')).toBeTruthy();
      expect(all.getByText("You pay your team's half now.")).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      await fireEvent.press(screen.getByRole('button', { name: 'Pay €22.25' }));
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'pay_all', kind: 'half', pitchIds: ['p2'], pay: card });
    });

    it('example 5: half pitch, pay for myself, €4.45 each and his side’s €20.00 held', async () => {
      const p = props();
      await render(<CheckoutView {...p} />);
      await fireEvent.press(screen.getByTestId('checkout-kind-half'));
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      expect(within(screen.getByTestId('checkout-guarantee')).getByText(
        'We hold €20.00 on your card for unpaid spots, taken 2 hours after the game.',
      )).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Pay €4.45' }));
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'each_pays_responsible', kind: 'half', pitchIds: ['p2'], pay: card });
    });

    it('example 11: a Premium booker sees €44.05 for everyone and pays €4.00 for myself', async () => {
      await render(<CheckoutView {...props(checkoutDataFixture(premiumQuoteV2Fixture()))} />);
      expect(within(screen.getByTestId('checkout-who-pay-all')).getByText('€44.05')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      expect(screen.getByRole('button', { name: 'Pay €4.00' })).toBeTruthy();
    });

    it('Pay is off until a way to pay is chosen (no default)', async () => {
      await render(<CheckoutView {...props()} />);
      expect(isDisabled()).toBe(true);
    });

    it('no "I’m responsible", no "Just my spot", no Losers pay or Gipedo Pano, and no tick box', async () => {
      await render(<CheckoutView {...props()} />);
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      expect(screen.queryByText(/responsible for the team/)).toBeNull();
      expect(screen.queryByText(/Just my spot/)).toBeNull();
      expect(screen.queryByText(/Losers pay|Gipedo/)).toBeNull();
      expect(screen.queryByTestId('checkout-who-gipedo')).toBeNull();
      expect(screen.queryByRole('checkbox')).toBeNull();
    });
  });

  describe('cash', () => {
    it('a switch on a whole pitch paying for myself: €0.45 now and €4.00 at the venue (example 3)', async () => {
      const p = props();
      await render(<CheckoutView {...p} />);
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      await fireEvent(screen.getByTestId('checkout-cash'), 'valueChange', true);
      expect(screen.getByText('€0.45 fee by card now, €4.00 cash at the venue.')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Pay €0.45' }));
      expect(p.onPay).toHaveBeenCalledWith({
        mode: 'each_pays_responsible',
        kind: 'whole',
        pitchIds: ['p2'],
        pay: { ...card, method: 'cash' },
      });
    });

    it('never on a half pitch, never when paying for everyone, never when the server says no', async () => {
      await render(<CheckoutView {...props()} />);
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      expect(screen.queryByTestId('checkout-cash')).toBeNull();
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      expect(screen.getByTestId('checkout-cash')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-kind-half'));
      expect(screen.queryByTestId('checkout-cash')).toBeNull();
    });

    it('switched on, then a half pitch chosen: the payment is by card', async () => {
      const p = props();
      await render(<CheckoutView {...p} />);
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      await fireEvent(screen.getByTestId('checkout-cash'), 'valueChange', true);
      await fireEvent.press(screen.getByTestId('checkout-kind-half'));
      await fireEvent.press(payButton());
      expect(p.onPay).toHaveBeenCalledWith(expect.objectContaining({ kind: 'half', pay: card }));
    });

    it('not offered while the server doesn’t allow cash', async () => {
      await render(<CheckoutView {...props(checkoutDataFixture(quoteV2Fixture({ cash_allowed: false })))} />);
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      expect(screen.queryByTestId('checkout-cash')).toBeNull();
    });
  });

  describe('credit, as today, on a whole pitch', () => {
    const withCredit = () =>
      checkoutDataFixture(quoteV2Fixture(), {
        available_cents: 3000,
        expires_at: '2027-11-01T10:00:00Z',
        with_credit: {
          pay_all: { credit_cents: 3000, fee_cents: 450, card_cents: 1450 },
          pay_for_myself: { credit_cents: 400, fee_cents: 0, card_cents: 0 },
        },
      });

    it('paying for everyone: the server’s amounts with credit', async () => {
      const p = props(withCredit());
      await render(<CheckoutView {...p} />);
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      await fireEvent.press(screen.getByTestId('checkout-credit'));
      expect(within(screen.getByTestId('checkout-price')).getByText('-€30.00')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Pay €14.50' }));
      expect(p.onPay).toHaveBeenCalledWith({
        mode: 'pay_all',
        kind: 'whole',
        pitchIds: ['p2'],
        pay: { ...card, useCredit: true },
      });
    });

    it('paying for myself: the server’s amounts with credit, and no cash alongside it', async () => {
      const p = props(withCredit());
      await render(<CheckoutView {...p} />);
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      await fireEvent.press(screen.getByTestId('checkout-credit'));
      expect(within(screen.getByTestId('checkout-price')).getByText('-€4.00')).toBeTruthy();
      expect(screen.queryByTestId('checkout-cash')).toBeNull();
      await fireEvent.press(payButton());
      expect(p.onPay).toHaveBeenCalledWith({
        mode: 'each_pays_responsible',
        kind: 'whole',
        pitchIds: ['p2'],
        pay: { ...card, useCredit: true },
      });
    });

    it('not on a half pitch', async () => {
      await render(<CheckoutView {...props(withCredit())} />);
      await fireEvent.press(screen.getByTestId('checkout-kind-half'));
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      expect(screen.queryByTestId('checkout-credit')).toBeNull();
    });
  });

  // P1b: the server's three moments under "If you pay now", in Cyprus time.
  it('"If you pay now": the server’s times in Cyprus time, for the way to pay chosen', async () => {
    await render(<CheckoutView {...props()} />);
    const box = screen.getByTestId('checkout-cancellation');
    expect(within(box).getByText('If you pay now')).toBeTruthy();
    // Bug hunt 1a, bug 8: counted from the payment (app_rules' 60 minutes),
    // not a clock time from when checkout opened.
    expect(within(box).getByText('Free cancel for 1 hour after paying')).toBeTruthy();
    expect(within(box).queryByText(/Free cancel until/)).toBeNull();
    // Re-check 33 (b07/b08): before a way to pay is chosen the fee says per player.
    expect(within(box).getByText('€0.50 per player until Thu 26 Nov, 08:00')).toBeTruthy();
    // Bug 33: no amount back before a way to pay is chosen.
    expect(within(box).queryByText('€3.95 back to your card')).toBeNull();
    await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    expect(within(box).getByText('€0.50 fee until Thu 26 Nov, 08:00')).toBeTruthy();
    expect(within(screen.getByTestId('checkout-cancellation')).getByText('€3.95 back to your card')).toBeTruthy();
    expect(within(box).getByText('No refund after Thu 26 Nov, 08:00')).toBeTruthy();
    expect(within(box).getByText('Kickoff Thu 26 Nov, 20:00')).toBeTruthy();
    expect(screen.queryByText(/Free to cancel for/)).toBeNull();
    expect(screen.queryByTestId('checkout-rules')).toBeNull();
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(within(box).getByText('€5.00 fee until Thu 26 Nov, 08:00')).toBeTruthy();
    expect(within(box).getByText('€39.50 back to your card')).toBeTruthy();
  });

  it('"If you pay now" on a half pitch: the fee per player, no amount the server didn’t give', async () => {
    await render(<CheckoutView {...props()} />);
    await fireEvent.press(screen.getByTestId('checkout-kind-half'));
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    const box = screen.getByTestId('checkout-cancellation');
    expect(within(box).getByText('€0.50 per player until Thu 26 Nov, 08:00')).toBeTruthy();
    expect(within(box).queryByText(/back to your card/)).toBeNull();
  });

  // P1d (Panos, 8 December): window 2's amount back for a half-pitch share
  // and for a share paid with credit too.
  it('"If you pay now" for my half-pitch share: the server’s half amount back', async () => {
    await render(<CheckoutView {...props()} />);
    await fireEvent.press(screen.getByTestId('checkout-kind-half'));
    await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    const box = screen.getByTestId('checkout-cancellation');
    expect(within(box).getByText('€0.50 fee until Thu 26 Nov, 08:00')).toBeTruthy();
    expect(within(box).getByText('€3.95 back to your card')).toBeTruthy();
  });

  it('"If you pay now" for my share with credit: the card part and the credit part back', async () => {
    const quote = quoteV2Fixture();
    const data = checkoutDataFixture(
      { ...quote, cancellation_moments: { ...quote.cancellation_moments!, with_credit: { fee_cents: 50, card_back_cents: 95, credit_back_cents: 300 } } },
      {
        available_cents: 300,
        expires_at: '2027-11-01T10:00:00Z',
        with_credit: {
          pay_all: { credit_cents: 300, fee_cents: 450, card_cents: 4150 },
          pay_for_myself: { credit_cents: 300, fee_cents: 45, card_cents: 145 },
        },
      },
    );
    await render(<CheckoutView {...props(data)} />);
    await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    await fireEvent.press(screen.getByTestId('checkout-credit'));
    const box = screen.getByTestId('checkout-cancellation');
    expect(within(box).getByText('€0.95 back to your card')).toBeTruthy();
    expect(within(box).getByText('€3.00 back to your credit')).toBeTruthy();
  });

  // Bug hunt 15 December, bug 3 (spec 13 example 14): only the €0.45 card
  // fee is paid now; after the free time it's kept and nothing comes back.
  it('"If you pay now" paying cash: the card fee kept, nothing back', async () => {
    await render(<CheckoutView {...props()} />);
    await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    await fireEvent(screen.getByTestId('checkout-cash'), 'valueChange', true);
    const box = screen.getByTestId('checkout-cancellation');
    expect(within(box).getByText(/^€0\.45 fee until /)).toBeTruthy();
    expect(within(box).getByText("Cash: the €0.45 you paid by card is kept. You haven't paid the cash yet, so nothing else is charged.")).toBeTruthy();
    expect(within(box).queryByText(/back to your card|handed back|€0\.50/)).toBeNull();
  });

  it('"If you pay now" inside the cutoff: no free line', async () => {
    const quote = quoteV2Fixture();
    await render(<CheckoutView {...props(checkoutDataFixture({ ...quote, non_refundable: true, cancellation_moments: { ...quote.cancellation_moments!, free_until: null } }))} />);
    expect(screen.queryByText(/Free cancel until/)).toBeNull();
    expect(screen.getByText('No refund after Thu 26 Nov, 08:00')).toBeTruthy();
  });

  it('"If you pay now" in Greek', async () => {
    await i18n.changeLanguage('el');
    try {
      await render(<CheckoutView {...props()} />);
      expect(screen.getByText('Αν πληρώσεις τώρα')).toBeTruthy();
      expect(screen.getByText('Δωρεάν ακύρωση για 1 ώρα μετά την πληρωμή')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      expect(screen.getByText('Επιστροφή 3,95 € στην κάρτα σου')).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('kickoff under 6 hours away: the non-refundable notice must be accepted first', async () => {
    const p = props(checkoutDataFixture(quoteV2Fixture({ non_refundable: true })));
    await render(<CheckoutView {...p} />);
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(isDisabled()).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Accept non-refundable' }));
    await fireEvent.press(payButton());
    expect(p.onPay).toHaveBeenCalledWith(expect.objectContaining({ pay: { ...card, acceptNonRefundable: true } }));
  });

  it('a booking already held fixes the pitch, the kind and the way to pay', async () => {
    const p = props();
    await render(<CheckoutView {...p} />);
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    await screen.rerender(<CheckoutView {...p} bookingHeld />);
    await fireEvent.press(screen.getByTestId('checkout-pitch-2'));
    await fireEvent.press(screen.getByTestId('checkout-kind-half'));
    await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    expect(selected('checkout-pitch-1')).toBe(true);
    expect(selected('checkout-kind-whole')).toBe(true);
    expect(selected('checkout-who-pay-all')).toBe(true);
  });

  // Retest 14 December, item 1: back from adding a mobile, the checkout
  // starts from the choice the phone ask interrupted (no booking was made,
  // so nothing is locked).
  describe('back from the phone ask (startChoice)', () => {
    it('in the sheet: pay for everyone already chosen, Pay ready with it', async () => {
      const p = props(undefined, {
        variant: 'sheet',
        pitchKey: 'p2',
        startChoice: { mode: 'pay_all', kind: 'whole', pitchIds: ['p2'], pay: card },
      });
      await render(<CheckoutView {...p} />);
      expect(selected('checkout-who-pay-all')).toBe(true);
      expect(within(screen.getByTestId('checkout-pay')).getByText('Pay €44.50')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-pay'));
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'pay_all', kind: 'whole', pitchIds: ['p2'], pay: card });
    });

    it('the screen: the pitch, the kind and the way to pay chosen, and still changeable', async () => {
      const p = props(undefined, { startChoice: { mode: 'each_pays_responsible', kind: 'half', pitchIds: ['p3'], pay: card } });
      await render(<CheckoutView {...p} />);
      expect(selected('checkout-pitch-2')).toBe(true);
      expect(selected('checkout-kind-half')).toBe(true);
      expect(selected('checkout-who-each-pays')).toBe(true);
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      expect(selected('checkout-who-pay-all')).toBe(true);
    });
  });

  describe('a held booking, the checkout remounted (heldChoice)', () => {
    const held = (over: Partial<NonNullable<CheckoutViewProps['heldChoice']>> = {}): NonNullable<CheckoutViewProps['heldChoice']> => ({
      mode: 'each_pays_responsible',
      kind: 'whole',
      pitchIds: ['p3'],
      pay: card,
      pitch: pitchesFixture()[1],
      ...over,
    });

    it('starts from the held choice: the pitch, the kind and the way to pay selected and locked; Pay resumes with it', async () => {
      const p = props(undefined, { bookingHeld: true, heldChoice: held() });
      await render(<CheckoutView {...p} />);
      expect(selected('checkout-pitch-2')).toBe(true);
      expect(selected('checkout-kind-whole')).toBe(true);
      expect(selected('checkout-who-each-pays')).toBe(true);
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      await fireEvent.press(screen.getByTestId('checkout-pitch-1'));
      expect(selected('checkout-who-each-pays')).toBe(true);
      expect(selected('checkout-pitch-2')).toBe(true);
      expect(within(payButton()).getByText('Pay €4.45')).toBeTruthy();
      await fireEvent.press(payButton());
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'each_pays_responsible', kind: 'whole', pitchIds: ['p3'], pay: card });
    });

    it('a half pitch with Losers pay and credit stay as they were', async () => {
      const p = props(undefined, {
        bookingHeld: true,
        heldChoice: held({ mode: 'pay_all', kind: 'half', losersPay: true, pitchIds: ['p2'], pitch: pitchesFixture()[0] }),
      });
      await render(<CheckoutView {...p} />);
      expect(selected('checkout-kind-half')).toBe(true);
      expect(selected('checkout-who-pay-all')).toBe(true);
      expect(screen.getByTestId('checkout-losers-pay').props.value).toBe(true);
      await fireEvent.press(payButton());
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'pay_all', kind: 'half', pitchIds: ['p2'], pay: card, losersPay: true });
    });

    it('its pitch no longer listed as free (the held booking has it): still shown, and Pay still resumes', async () => {
      const p = props(undefined, {
        bookingHeld: true,
        heldChoice: held({ pitchIds: ['p2'], pitch: pitchesFixture()[0] }),
        pitches: { status: 'ready', data: pitchesFixture().slice(1) },
      });
      await render(<CheckoutView {...p} />);
      expect(within(screen.getByTestId('checkout-pitch-1')).getByText('Pitch 2')).toBeTruthy();
      expect(selected('checkout-pitch-1')).toBe(true);
      await fireEvent.press(payButton());
      expect(p.onPay).toHaveBeenCalledWith(expect.objectContaining({ pitchIds: ['p2'] }));
    });

    it('in the sheet: the held pitch, even if the list no longer has it; no "just taken" line', async () => {
      const p = props(undefined, {
        variant: 'sheet',
        pitchKey: 'p2',
        bookingHeld: true,
        heldChoice: held({ mode: 'pay_all', pitchIds: ['p2'], pitch: pitchesFixture()[0] }),
        pitches: { status: 'ready', data: pitchesFixture().slice(1) },
      });
      await render(<CheckoutView {...p} />);
      expect(screen.queryByTestId('checkout-pitch-gone')).toBeNull();
      expect(within(screen.getByTestId('checkout-facts')).getByText('Pitch 2')).toBeTruthy();
      expect(within(screen.getByTestId('checkout-pay')).getByText('Pay €44.50')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-pay'));
      expect(p.onPay).toHaveBeenCalledWith({ mode: 'pay_all', kind: 'whole', pitchIds: ['p2'], pay: card });
    });

    it('the non-refundable tick isn\u2019t carried over: it must be ticked again', async () => {
      const p = props(checkoutDataFixture(quoteV2Fixture({ non_refundable: true })), {
        bookingHeld: true,
        heldChoice: held({ mode: 'pay_all', pay: { ...card, acceptNonRefundable: true } }),
      });
      await render(<CheckoutView {...p} />);
      expect(isDisabled()).toBe(true);
      await fireEvent.press(screen.getByRole('button', { name: 'Accept non-refundable' }));
      await fireEvent.press(payButton());
      expect(p.onPay).toHaveBeenCalledWith(expect.objectContaining({ pay: { ...card, acceptNonRefundable: true } }));
    });

    it('a held choice without a booking held is ignored: the choices are free', async () => {
      await render(<CheckoutView {...props(undefined, { bookingHeld: false, heldChoice: held() })} />);
      expect(selected('checkout-who-each-pays')).toBe(false);
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      expect(selected('checkout-who-pay-all')).toBe(true);
    });
  });

  it('in debt: the banner, and Pay stays off', async () => {
    await render(<CheckoutView {...props(checkoutDataFixture(quoteV2Fixture({ in_debt: true, cash_allowed: false })))} />);
    expect(screen.getByText('You owe money to a venue. Pay it before booking.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(isDisabled()).toBe(true);
  });

  it('keeps the weather strip’s testID', async () => {
    await render(<CheckoutView {...props(undefined, { weather: <></> })} />);
    expect(screen.getByTestId('checkout-weather')).toBeTruthy();
  });

  it('loading and error states', async () => {
    const onRetry = jest.fn();
    await render(<CheckoutView {...props(undefined, { quote: { status: 'error', message: 'No connection' }, onRetry })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

// S5: the payment sheet on the venue page (04-payment-sheet). The pitch is
// chosen on the venue's Book tab; the sheet's own title is the day and time.
describe('CheckoutView: the payment sheet (S5)', () => {
  const sheetProps = (overrides: Partial<CheckoutViewProps> = {}) =>
    props(undefined, { variant: 'sheet', pitchKey: 'p3', ...overrides });
  const sheetPay = () => screen.getByTestId('checkout-pay');

  it('no pitch list and no sticky bar: the venue page chose the pitch, and the sheet titles itself', async () => {
    await render(<CheckoutView {...sheetProps()} />);
    expect(screen.queryByTestId('checkout-pitch-1')).toBeNull();
    expect(screen.queryByTestId('sticky-action-bar')).toBeNull();
    expect(screen.queryByText('Thu 26 Nov · 20:00')).toBeNull();
    expect(within(screen.getByTestId('checkout-facts')).getByText('Pitch 3')).toBeTruthy();
  });

  it('S13A: a "?" beside the booking line opens Futty AI, only when given', async () => {
    const onHelp = jest.fn();
    const { rerender } = await render(<CheckoutView {...sheetProps({ onHelp })} />);
    await fireEvent.press(screen.getByTestId('checkout-ask-ai'));
    expect(onHelp).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Ask Tina' })).toBeTruthy();
    expect(within(screen.getByTestId('checkout-ask-ai')).getByTestId('tina-avatar', { includeHiddenElements: true })).toBeTruthy();
    await rerender(<CheckoutView {...sheetProps()} />);
    expect(screen.queryByTestId('checkout-ask-ai')).toBeNull();
  });

  it('"Pitch" heads whole or half, then "Who pays"; Pay books the chosen pitch', async () => {
    const p = sheetProps();
    await render(<CheckoutView {...p} />);
    expect(screen.getByText('Pitch')).toBeTruthy();
    expect(screen.getByText('Who pays')).toBeTruthy();
    expect(sheetPay().props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(within(sheetPay()).getByText('Pay €44.50')).toBeTruthy();
    await fireEvent.press(sheetPay());
    expect(p.onPay).toHaveBeenCalledWith({ mode: 'pay_all', kind: 'whole', pitchIds: ['p3'], pay: card });
  });

  it('"If you pay now" stays', async () => {
    await render(<CheckoutView {...sheetProps()} />);
    expect(within(screen.getByTestId('checkout-cancellation')).getByText('If you pay now')).toBeTruthy();
  });

  it('the chosen pitch taken since: says so, and Pay stays off', async () => {
    await render(<CheckoutView {...sheetProps({ pitchKey: 'p9', error: null })} />);
    expect(within(screen.getByTestId('checkout-pitch-gone')).getByText('This pitch was just taken. Pick another.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(sheetPay().props.accessibilityState?.disabled).toBe(true);
  });
});

// B1d (spec 13 "Losers pay"): a half pitch's Losers pay, with the server's holds.
describe('CheckoutView: Losers pay', () => {
  it('offered on a half pitch only; the ways to pay show the holds (7a €44.50, 8a €8.90 each)', async () => {
    const onPay = jest.fn();
    await render(<CheckoutView {...props(checkoutDataFixture(), { onPay })} />);
    expect(screen.queryByTestId('checkout-losers-pay')).toBeNull();
    await fireEvent.press(screen.getByTestId('checkout-kind-half'));
    await fireEvent(screen.getByTestId('checkout-losers-pay'), 'valueChange', true);
    expect(within(screen.getByTestId('checkout-who-pay-all')).getByText('€44.50')).toBeTruthy();
    expect(within(screen.getByTestId('checkout-who-each-pays')).getByText('€8.90 each')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    expect(screen.getByTestId('checkout-losers-pay-line')).toBeTruthy();
    expect(screen.queryByTestId('checkout-guarantee')).toBeNull();
    await fireEvent.press(payButton());
    expect(onPay).toHaveBeenCalledWith(expect.objectContaining({ mode: 'each_pays_responsible', kind: 'half', losersPay: true }));
  });

  // QA 24 November, T1 and T2: a hold reads as a hold.
  it('Pay for everyone: the whole pitch is held; Hold €44.50, held until the result', async () => {
    await render(<CheckoutView {...props()} />);
    await fireEvent.press(screen.getByTestId('checkout-kind-half'));
    await fireEvent(screen.getByTestId('checkout-losers-pay'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    const pfe = within(screen.getByTestId('checkout-who-pay-all'));
    expect(pfe.getByText('The whole pitch is held until the result.')).toBeTruthy();
    expect(pfe.queryByText(/team's half/)).toBeNull();
    const bar = within(screen.getByTestId('sticky-action-bar'));
    expect(bar.getByText('Hold €44.50')).toBeTruthy();
    expect(bar.getByText('Held until the result.')).toBeTruthy();
    expect(bar.queryByText('Total')).toBeNull();
    expect(bar.queryByText(/^Pay /)).toBeNull();
  });

  it('Pay for myself: Hold €8.90, held until the result', async () => {
    await render(<CheckoutView {...props()} />);
    await fireEvent.press(screen.getByTestId('checkout-kind-half'));
    await fireEvent(screen.getByTestId('checkout-losers-pay'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    const bar = within(screen.getByTestId('sticky-action-bar'));
    expect(bar.getByText('Hold €8.90')).toBeTruthy();
    expect(bar.getByText('Held until the result.')).toBeTruthy();
  });

  it('a normal booking keeps Pay and Total', async () => {
    await render(<CheckoutView {...props()} />);
    await fireEvent.press(screen.getByTestId('checkout-kind-half'));
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    const bar = within(screen.getByTestId('sticky-action-bar'));
    expect(bar.getByText('Pay €22.25')).toBeTruthy();
    expect(bar.getByText('Total')).toBeTruthy();
  });

  it('off: a normal half pitch, and no losersPay sent', async () => {
    const onPay = jest.fn();
    await render(<CheckoutView {...props(checkoutDataFixture(), { onPay })} />);
    await fireEvent.press(screen.getByTestId('checkout-kind-half'));
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(within(screen.getByTestId('checkout-who-pay-all')).getByText('€22.25')).toBeTruthy();
    await fireEvent.press(payButton());
    expect(onPay.mock.calls[0][0].losersPay).toBeUndefined();
  });
});

// Pay fails without a word (30 November): a Pay error is one line right
// above Pay, outside the scrolling choices, so it's seen without scrolling.
describe('CheckoutView: the Pay error line', () => {
  type Node = { type: unknown; parent: Node | null };
  const inScrollView = (node: Node) => {
    for (let n: Node | null = node.parent; n; n = n.parent) if (n.type === 'RCTScrollView') return true;
    return false;
  };

  it.each(['screen', 'sheet'] as const)('%s: the line sits right above Pay, not in the scrolling choices', async (variant) => {
    await render(
      <CheckoutView {...props(undefined, { variant, pitchKey: variant === 'sheet' ? 'p3' : undefined, error: 'Card declined.' })} />,
    );
    const footer = screen.getByTestId('checkout-footer');
    expect(within(footer).getByTestId('checkout-error')).toBeTruthy();
    expect(within(footer).getByText('Card declined.')).toBeTruthy();
    expect(within(footer).getByTestId('checkout-pay')).toBeTruthy();
    expect(inScrollView(footer as unknown as Node)).toBe(false);
    // One line, not a banner: the words only.
    expect(screen.getAllByText('Card declined.')).toHaveLength(1);
  });

  it('no error: no line', async () => {
    await render(<CheckoutView {...props()} />);
    expect(screen.queryByTestId('checkout-error')).toBeNull();
  });

  it('a line with somewhere to go opens it on a tap', async () => {
    const onErrorPress = jest.fn();
    await render(
      <CheckoutView
        {...props(undefined, {
          variant: 'sheet',
          pitchKey: 'p3',
          error: 'You already have an 18:00 booking here. See My bookings.',
          onErrorPress,
        })}
      />,
    );
    const line = screen.getByRole('link', { name: 'You already have an 18:00 booking here. See My bookings.' });
    await fireEvent.press(line);
    expect(onErrorPress).toHaveBeenCalled();
  });

  it('a line with nowhere to go is not a link', async () => {
    await render(<CheckoutView {...props(undefined, { error: 'Your hold ran out. Choose again.' })} />);
    expect(screen.queryByRole('link', { name: 'Your hold ran out. Choose again.' })).toBeNull();
    expect(screen.getByText('Your hold ran out. Choose again.')).toBeTruthy();
  });

  it('the hold ran out: the choices are unlocked again', async () => {
    const onPay = jest.fn();
    await render(<CheckoutView {...props(undefined, { onPay, bookingHeld: false, heldChoice: null, error: 'Your hold ran out. Choose again.' })} />);
    await fireEvent.press(screen.getByTestId('checkout-pitch-2'));
    expect(selected('checkout-pitch-2')).toBe(true);
  });
});

// Re-check 33, in Greek: «0,50 €» before a way to pay is chosen, then 5,00 € for everyone.
describe('CheckoutView: the cancellation fee before a way to pay (re-check 33)', () => {
  it('Greek: the per-person label until a way to pay is chosen', async () => {
    const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
    await i18n.changeLanguage('el');
    try {
      await render(<CheckoutView {...props()} />);
      const box = screen.getByTestId('checkout-cancellation');
      expect(within(box).getByText(/^Χρέωση ακύρωσης 0,50\s€ ανά άτομο έως/u)).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      expect(within(box).getByText(/^Χρέωση ακύρωσης 5,00\s€ έως/u)).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
