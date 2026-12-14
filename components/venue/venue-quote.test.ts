import { withMoveCharges } from '@/components/venue/venue-quote';
import { appRoster, rosterPlayer, venueQuote } from '@/lib/venue-today.fixtures';
import { venueQuoteWords } from '@/lib/venue-today';

// Spec 13 worked example E: the booker paid €64.50 for the 5 v 5, then
// €41.80 when the venue moved it to a 7 v 7. The server's cancellation plan
// sends the difference as its own line (share_id null, move_charge_id set);
// the sheet shows the booker one amount, €106.30.

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const base = venueQuote().lines[0];
const share = { ...base, share_id: 's1', profile_id: 'u1', is_booker: true, action: 'refund' as const, paid_cents: 6450, value_cents: 6450, refund_cents: 6450, fee_cents: 450 };
const difference = {
  ...base,
  share_id: null,
  move_charge_id: 'mc1',
  profile_id: 'u1',
  is_booker: true,
  action: 'refund' as const,
  paid_cents: 4180,
  fee_cents: 180,
  value_cents: 4180,
  refund_cents: 4180,
  stripe_intent_id: 'pi_move',
};
const roster = appRoster({ players: [rosterPlayer({ share_id: 's1', profile_id: 'u1', name: 'E2E Android One', is_booker: true })] });

describe('withMoveCharges', () => {
  it('example E: the difference joins the booker’s line, €64.50 + €41.80 = €106.30', () => {
    const merged = withMoveCharges(venueQuote({ lines: [share, difference], venue_stripe_fee_cents: 0 }));
    expect(merged.lines).toHaveLength(1);
    expect(merged.lines[0]).toMatchObject({ share_id: 's1', paid_cents: 10630, refund_cents: 10630, value_cents: 10630, fee_cents: 630 });
    expect(venueQuoteWords(merged, roster)).toEqual([
      'Booking cancelled and pitches released. Every player is told.',
      'E2E Android One: €106.30 back to their card.',
    ]);
  });

  it('without it the sheet named only the first payment (the bug)', () => {
    expect(venueQuoteWords(venueQuote({ lines: [share, difference], venue_stripe_fee_cents: 0 }), roster)).toContain(
      'E2E Android One: €64.50 back to their card.',
    );
  });

  it('a quote with no format change is unchanged', () => {
    const quote = venueQuote();
    expect(withMoveCharges(quote)).toBe(quote);
  });

  it('refunded from the original first: a share line that keeps it all takes the difference’s action', () => {
    const kept = { ...share, action: 'keep' as const, refund_cents: 0 };
    const back = { ...difference, action: 'keep_and_refund' as const, refund_cents: 3000, kept_cents: 1180 };
    const merged = withMoveCharges(venueQuote({ lines: [kept, back] }));
    expect(merged.lines[0]).toMatchObject({ action: 'keep_and_refund', refund_cents: 3000, kept_cents: 1180 });
  });

  it('other players’ lines and the guarantee stay as the server sent them', () => {
    const other = { ...base, share_id: 's2', profile_id: 'u2', paid_cents: 680, refund_cents: 680 };
    const guarantee = { ...base, share_id: null, guarantee_id: 'g1', action: 'release' as const };
    const merged = withMoveCharges(venueQuote({ lines: [share, other, difference, guarantee] }));
    expect(merged.lines.map((l) => l.share_id ?? l.guarantee_id)).toEqual(['s1', 's2', 'g1']);
    expect(merged.lines[1]).toEqual(other);
  });

  it('a difference with no share line to join stays as it was', () => {
    const merged = withMoveCharges(venueQuote({ lines: [difference] }));
    expect(merged.lines).toEqual([difference]);
  });
});
