import { i18n } from '@/lib/i18n';
import { setCachedRules } from '@/lib/rules';
import { primeRules, SPEC_RULES } from '@/lib/rules.fixtures';
import { supabase } from '@/lib/supabase';

import {
  countdownLabel,
  deadlineLine,
  expiredLine,
  fetchSharePayment,
  isPastDeadline,
  msLeft,
  payByLabel,
  toFinishLine,
} from './booking-pay-window';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

// The re-check's booking: held at 15:50 Cyprus time (13:50 UTC in December),
// so the server's deadline is 16:05.
const PAY_BY = '2026-12-12T14:05:00Z';
const at = (iso: string) => new Date(iso);
const rpc = supabase.rpc as jest.Mock;

afterEach(async () => {
  setCachedRules(null);
  rpc.mockReset();
  await i18n.changeLanguage('en');
});

describe('the deadline in words', () => {
  it('"Pay by 16:05" in Cyprus time, whatever the phone', async () => {
    expect(payByLabel(PAY_BY)).toBe('Pay by 16:05');
    await i18n.changeLanguage('el');
    expect(payByLabel(PAY_BY)).toBe('Πλήρωσε έως 16:05');
  });

  it('counts down in minutes and seconds, rounded up', async () => {
    expect(countdownLabel(12 * 60_000 + 34_000)).toBe('12:34 left');
    expect(countdownLabel(500)).toBe('00:01 left');
    await i18n.changeLanguage('el');
    expect(countdownLabel(14 * 60_000)).toBe('απομένουν 14:00');
  });

  it('msLeft and isPastDeadline from the server time only', () => {
    expect(msLeft(PAY_BY, at('2026-12-12T14:00:00Z'))).toBe(5 * 60_000);
    expect(msLeft(PAY_BY, at('2026-12-12T14:06:00Z'))).toBe(0);
    expect(isPastDeadline(PAY_BY, at('2026-12-12T14:04:59Z'))).toBe(false);
    expect(isPastDeadline(PAY_BY, at('2026-12-12T14:05:00Z'))).toBe(true);
    expect(isPastDeadline(null, at('2026-12-12T14:05:00Z'))).toBe(false);
  });

  it('deadlineLine: deadline and countdown, then the expiry line', async () => {
    primeRules(SPEC_RULES);
    expect(deadlineLine(PAY_BY, at('2026-12-12T13:55:00Z'), 'booking')).toEqual({
      text: 'Pay by 16:05 · 10:00 left',
      expired: false,
    });
    await i18n.changeLanguage('el');
    expect(deadlineLine(PAY_BY, at('2026-12-12T14:05:00Z'), 'booking')).toEqual({
      text: 'Η κράτηση έληξε γιατί δεν πληρώθηκε μέσα σε 15 λεπτά',
      expired: true,
    });
  });
});

describe('expiredLine', () => {
  it("spec 13's 15 minutes from app_rules, booking or spot", async () => {
    primeRules(SPEC_RULES);
    expect(expiredLine('booking')).toBe("Your booking expired because it wasn't paid within 15 minutes");
    expect(expiredLine('spot')).toBe("Your spot expired because it wasn't paid within 15 minutes");
    await i18n.changeLanguage('el');
    expect(expiredLine('booking')).toBe('Η κράτηση έληξε γιατί δεν πληρώθηκε μέσα σε 15 λεπτά');
  });

  it('without the rules, no number', () => {
    setCachedRules(null);
    expect(expiredLine('booking')).toBe("Your booking expired because it wasn't paid in time");
  });
});

describe('toFinishLine', () => {
  it('one or more payments to finish', async () => {
    expect(toFinishLine(1)).toBe('You have 1 payment to finish');
    expect(toFinishLine(2)).toBe('You have 2 payments to finish');
    await i18n.changeLanguage('el');
    expect(toFinishLine(1)).toBe('Έχεις 1 πληρωμή να ολοκληρώσεις');
  });
});

describe('fetchSharePayment', () => {
  it("asks my_share_payment for the booking and returns the server's state", async () => {
    const state = { share_id: 's1', status: 'pending', pay_by: PAY_BY, expired: false };
    rpc.mockResolvedValue({ data: state, error: null });
    await expect(fetchSharePayment('b1')).resolves.toEqual(state);
    expect(rpc).toHaveBeenCalledWith('my_share_payment', { p_booking_id: 'b1' });
  });

  it('null when it fails or throws', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(fetchSharePayment('b1')).resolves.toBeNull();
    rpc.mockRejectedValue(new Error('offline'));
    await expect(fetchSharePayment('b1')).resolves.toBeNull();
  });
});
