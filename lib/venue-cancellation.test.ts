import { i18n } from '@/lib/i18n';

import {
  cashHandBackWords,
  describeCancellationPolicyError,
  fetchCashToHandBack,
  fetchVenueCancellationTerms,
  markCashHandedBack,
  saveVenueCutoff,
  type CashHandBack,
} from './venue-cancellation';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

beforeEach(() => mockRpc.mockReset());
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('the venue’s cutoff', () => {
  it('reads cancellation_terms for the venue', async () => {
    mockRpc.mockResolvedValue({
      data: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12, refund_cutoff_choices: [6, 12, 24], no_credit_refunds: true },
      error: null,
    });
    const loaded = await fetchVenueCancellationTerms('v1');
    expect(mockRpc).toHaveBeenCalledWith('cancellation_terms', { p_venue_id: 'v1' });
    expect(loaded).toEqual({
      data: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12, refund_cutoff_choices: [6, 12, 24], no_credit_refunds: true },
    });
  });

  it('an error says it couldn’t load', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await fetchVenueCancellationTerms('v1')).toEqual({ error: 'Couldn’t load your cancellation policy.' });
  });

  it('saves the chosen hours with set_venue_refund_cutoff', async () => {
    mockRpc.mockResolvedValue({ data: 24, error: null });
    expect(await saveVenueCutoff('v1', 24)).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('set_venue_refund_cutoff', { p_venue_id: 'v1', p_hours: 24 });
  });

  it.each([
    ['not_venue_staff', 'Only the venue’s staff can change this.'],
    ['invalid_refund_cutoff', 'Pick one of the choices.'],
    ['something_else', 'Couldn’t save. Try again.'],
  ])('a refusal (%s) in words', async (code, words) => {
    mockRpc.mockResolvedValue({ data: null, error: { message: code } });
    expect(await saveVenueCutoff('v1', 12)).toBe(words);
    expect(describeCancellationPolicyError(code)).toBe(words);
  });
});

describe('cash to hand back', () => {
  const row: CashHandBack = {
    id: 'h1',
    booking_id: 'b1',
    share_id: 's1',
    profile_id: 'p1',
    player_name: 'Marios',
    amount_cents: 595,
    reason: 'cancelled',
    created_at: '2026-12-08T10:00:00Z',
    booking_day: '2026-12-09',
    start_time: '18:00:00',
  };
  const now = new Date('2026-12-08T15:00:00Z');

  it('lists the server’s rows for the venue', async () => {
    mockRpc.mockResolvedValue({ data: [row], error: null });
    expect(await fetchCashToHandBack('v1')).toEqual({ data: [row] });
    expect(mockRpc).toHaveBeenCalledWith('venue_cash_to_hand_back', { p_venue_id: 'v1' });
  });

  it('an error says it couldn’t load', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_venue_staff' } });
    expect(await fetchCashToHandBack('v1')).toEqual({ error: 'Couldn’t load cash to hand back.' });
  });

  it('Handed back calls mark_cash_handed_back with the row’s id', async () => {
    mockRpc.mockResolvedValue({ data: true, error: null });
    expect(await markCashHandedBack('h1')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('mark_cash_handed_back', { p_hand_back_id: 'h1' });
  });

  it('already handed back, or another error, in words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'already_handed_back' } });
    expect(await markCashHandedBack('h1')).toBe('Already marked as handed back.');
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await markCashHandedBack('h1')).toBe('Couldn’t mark it. Try again.');
  });

  it('a row in words: name, the server’s amount, why and when (worked example 13: €5.95)', () => {
    expect(cashHandBackWords(row, now)).toEqual({ title: 'Marios', amount: 'Hand back €5.95 in cash', why: 'Cancelled · Tomorrow, 18:00' });
    expect(cashHandBackWords({ ...row, reason: 'format_switch', amount_cents: 100 }, now)).toEqual({
      title: 'Marios',
      amount: 'Hand back €1.00 in cash',
      why: 'Format switched · Tomorrow, 18:00',
    });
  });

  // P1d (Panos, 8 and 9 December): a late-cancelled spot someone filled, and
  // the venue's goodwill refund, also hand cash back.
  it('names the two P1d reasons', () => {
    expect(cashHandBackWords({ ...row, reason: 'late_filled' }, now).why).toBe(
      'Spot filled after a late cancel · Tomorrow, 18:00',
    );
    expect(cashHandBackWords({ ...row, reason: 'goodwill' }, now).why).toBe('Goodwill refund · Tomorrow, 18:00');
  });

  it('names the two P1d reasons in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(cashHandBackWords({ ...row, reason: 'late_filled' }, now).why).toBe(
      'Η θέση καλύφθηκε μετά από αργή ακύρωση · Αύριο, 18:00',
    );
    expect(cashHandBackWords({ ...row, reason: 'goodwill' }, now).why).toBe(
      'Επιστροφή χρημάτων από το γήπεδο · Αύριο, 18:00',
    );
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(cashHandBackWords(row, now)).toEqual({
      title: 'Marios',
      amount: 'Επέστρεψε 5,95 € σε μετρητά',
      why: 'Ακύρωση · Αύριο, 18:00',
    });
  });
});
