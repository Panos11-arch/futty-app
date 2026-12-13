import { FunctionsHttpError } from '@supabase/supabase-js';

import { i18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

import {
  canPayDifference,
  chargingLine,
  differenceExpiredLine,
  differenceLine,
  payMoveDifference,
  type MoveDifferenceState,
} from './booking-move-difference';

jest.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: jest.fn() } } }));

const invoke = supabase.functions.invoke as jest.Mock;
const refusal = (error: string) => new FunctionsHttpError(new Response(JSON.stringify({ error }), { status: 409 }));

// Worked example E: €41.80, the deadline 15 minutes after the move.
const waiting: MoveDifferenceState = {
  move_id: 'm1', status: 'awaiting_booker', amount_cents: 4180, pay_by: '2026-12-16T14:05:00Z', expired: false,
};

function sheet(present: { error?: { code: string; message: string } } = {}) {
  return { init: jest.fn().mockResolvedValue({}), present: jest.fn().mockResolvedValue(present) };
}

afterEach(async () => {
  invoke.mockReset();
  await i18n.changeLanguage('en');
});

describe('canPayDifference', () => {
  it('only while it waits for the booker and its time has not run out', () => {
    expect(canPayDifference(waiting)).toBe(true);
    expect(canPayDifference({ ...waiting, status: 'charging' })).toBe(false);
    expect(canPayDifference({ ...waiting, status: 'expired', expired: true })).toBe(false);
    expect(canPayDifference({ ...waiting, expired: true })).toBe(false);
    expect(canPayDifference(null)).toBe(false);
  });
});

describe('lines', () => {
  it('in English and Greek', async () => {
    expect(differenceLine()).toBe('Your booking changes to its new format once this is paid.');
    expect(chargingLine()).toBe('Your card is being charged. Check again in a minute.');
    expect(differenceExpiredLine()).toBe("The difference wasn't paid in time, so your booking stays as it was.");
    await i18n.changeLanguage('el');
    expect(differenceExpiredLine()).toBe('Η διαφορά δεν πληρώθηκε εγκαίρως, οπότε η κράτηση μένει όπως ήταν.');
  });
});

describe('payMoveDifference', () => {
  it("E: asks pay-move-difference for the booking, shows the sheet with the server's €41.80", async () => {
    invoke.mockResolvedValue({ data: { clientSecret: 'pi_app_secret', amountCents: 4180 }, error: null });
    const s = sheet();
    await expect(payMoveDifference('b1', s)).resolves.toEqual({ status: 'paid' });
    expect(invoke).toHaveBeenCalledWith('pay-move-difference', { body: { bookingId: 'b1' } });
    expect(s.init).toHaveBeenCalledWith(expect.objectContaining({
      merchantDisplayName: 'Futty', paymentIntentClientSecret: 'pi_app_secret', primaryButtonLabel: 'Pay €41.80',
    }));
  });

  it('the booker closes the sheet: cancelled; the card fails: its line', async () => {
    invoke.mockResolvedValue({ data: { clientSecret: 'pi_app_secret', amountCents: 4180 }, error: null });
    await expect(payMoveDifference('b1', sheet({ error: { code: 'Canceled', message: 'x' } }))).resolves.toEqual({ status: 'cancelled' });
    const failed = await payMoveDifference('b1', sheet({ error: { code: 'Failed', message: 'Your card was declined.' } }));
    expect(failed.status).toBe('error');
    const s = { init: jest.fn().mockResolvedValue({ error: { code: 'Failed', message: 'x' } }), present: jest.fn() };
    expect((await payMoveDifference('b1', s)).status).toBe('error');
    expect(s.present).not.toHaveBeenCalled();
  });

  it("F: its time ran out: the expiry line, marked expired; paid already: paid; the server's other refusals", async () => {
    invoke.mockResolvedValue({ data: null, error: refusal('payment_expired') });
    await expect(payMoveDifference('b1', sheet())).resolves.toEqual({
      status: 'error', message: "The difference wasn't paid in time, so your booking stays as it was.", code: 'payment_expired', expired: true,
    });
    invoke.mockResolvedValue({ data: null, error: refusal('already_paid') });
    await expect(payMoveDifference('b1', sheet())).resolves.toEqual({ status: 'paid', code: 'already_paid' });
    invoke.mockResolvedValue({ data: null, error: refusal('payment_in_progress') });
    expect(await payMoveDifference('b1', sheet())).toEqual({
      status: 'error', message: 'Your card is being charged. Check again in a minute.', code: 'payment_in_progress',
    });
    invoke.mockResolvedValue({ data: null, error: refusal('nothing_to_pay') });
    expect(await payMoveDifference('b1', sheet())).toMatchObject({ message: "There's nothing to pay for this booking." });
    invoke.mockResolvedValue({ data: null, error: refusal('something_else') });
    expect((await payMoveDifference('b1', sheet())).status).toBe('error');
    invoke.mockResolvedValue({ data: null, error: null });
    expect((await payMoveDifference('b1', sheet())).status).toBe('error');
    invoke.mockRejectedValue(new Error('offline'));
    expect((await payMoveDifference('b1', sheet())).status).toBe('error');
  });
});
