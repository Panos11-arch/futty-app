import {
  acceptedVenuePlayers,
  addDetailToCalendar,
  bookingTerms,
  calendarBookingFrom,
  calendarMessage,
  cancelOptions,
  cancelledMessage,
  confirmCancellation,
  countdownLabel,
  cutoffPassed,
  cyprusTimeLabel,
  describeOutcome,
  describeQuote,
  fetchCancellationOutcome,
  describeVenuePlayerAnswerError,
  noticeUnderCancelledTitle,
  openVenueOffers,
  paymentDeadlineLabel,
  rosterRow,
  shareText,
  spotsTaken,
  syncDetailInCalendar,
  type BookingDetailData,
  type CancelDeps,
} from './booking-detail';
import { bookerDetail, line, mySpotQuote, playerDetail, wholeTeamQuote } from './booking-detail.fixtures';
import { v2Fixture } from './booking-opposition.fixtures';
import { primeRules } from '@/lib/rules.fixtures';
import { i18n } from '@/lib/i18n';

// Spec 13's rules as the migration's defaults (P10): the text below reads them.
beforeEach(() => {
  primeRules();
});

const mockAdd = jest.fn();
const mockSync = jest.fn();
jest.mock('@/lib/calendar', () => ({
  addBookingToCalendar: (...args: unknown[]) => mockAdd(...args),
  syncBookingInCalendar: (...args: unknown[]) => mockSync(...args),
}));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

const now = new Date('2026-11-16T08:00:00Z');
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

describe('rosterRow', () => {
  const booker = bookerDetail();
  const player = playerDetail();

  it('the booker sees every amount, exactly as the server sent it (580 -> €5.80)', () => {
    expect(booker.roster.map((r) => rosterRow(r, true).amount)).toEqual([
      '€5.80',
      '€0.80 + €5.00 cash',
      '€0.80 + €5.00 cash',
      '€5.80',
    ]);
  });

  it('another player sees only their own amount', () => {
    expect(player.roster.map((r) => rosterRow(r, false).amount)).toEqual([null, '€0.80 + €5.00 cash', null, null]);
  });

  it('never shows someone else’s amount to a non-booker, even if one were sent', () => {
    const leaked = { ...player.roster[0], amount_cents: 580 };
    expect(rosterRow(leaked, false).amount).toBeNull();
  });

  it.each([
    ['in_app', 'paid', 'Paid in the app'],
    // Bug hunt 1a, bug 4: a card Stripe only holds is held, not paid.
    ['card_held', 'held', 'Held on card'],
    ['cash', 'cash', 'Pays cash at the venue'],
    ['cash_paid', 'paid', 'Paid in cash at the venue'],
    ['unpaid', 'unpaid', 'Not paid yet'],
    ['covered', 'paid', 'The booker paid for this spot'],
  ] as const)('%s shows the %s pill and says "%s"', (state, pill, words) => {
    const row = rosterRow({ ...player.roster[2], state }, false);
    expect(row.pill).toBe(pill);
    expect(row.subtitle).toContain(words);
  });

  it('names the player, "You" for the caller, and marks the booker', () => {
    expect(rosterRow(player.roster[1], false).title).toBe('You');
    expect(rosterRow(player.roster[0], false).title).toBe('Dimitris');
    expect(rosterRow(player.roster[0], false).subtitle).toMatch(/^Booker · /);
  });

  // Phone test, 11 December: the caller's own row said "Not paid yet" while
  // the payment Stripe already had was being confirmed (lib/payment-in-flight).
  it('the caller’s own unpaid row while their payment is in flight: being confirmed', () => {
    const mine = { ...player.roster[1], state: 'unpaid' as const };
    expect(rosterRow(mine, false, false, true).subtitle).toBe('Confirming your payment…');
    expect(rosterRow(mine, false, false, false).subtitle).toBe('Not paid yet');
    expect(rosterRow({ ...mine, is_booker: true }, true, false, true).subtitle).toBe('Booker · Confirming your payment…');
    // Someone else's row, or a row that isn't unpaid, keeps its words.
    expect(rosterRow({ ...player.roster[3], state: 'unpaid' }, false, false, true).subtitle).toBe('Not paid yet');
    expect(rosterRow({ ...mine, state: 'in_app' }, false, false, true).subtitle).toBe('Paid in the app');
  });

  it('a covered spot shows no amount', () => {
    expect(rosterRow({ ...booker.roster[3], state: 'covered', amount_cents: 0 }, true).amount).toBeNull();
  });
});

/** A card player who has paid €6.80, in the middle window unless overridden. */
function cardPlayer(overrides: Partial<BookingDetailData> = {}, me: Partial<NonNullable<BookingDetailData['me']>> = {}) {
  const detail = playerDetail(overrides);
  return {
    ...detail,
    me: { ...detail.me!, status: 'paid', payment_method: 'card' as const, amount_cents: 680, cash_cents: 0, free_until: null, ...me },
  };
}

describe('countdownLabel (spec 13, "Cancellations and refunds")', () => {
  it('in the free hour: free cancellation', () => {
    const detail = cardPlayer({ next_cutoff: { kind: 'free_hour_ends', at: at(42) } }, { status: 'authorized', free_until: at(42) });
    expect(countdownLabel(detail, now)).toBe('Free cancellation ends in 42 min');
  });

  it('a free hour that lasts until refunds stop is still free', () => {
    const detail = cardPlayer({ next_cutoff: { kind: 'refunds_stop', at: at(50) } }, { status: 'authorized', free_until: at(55) });
    expect(countdownLabel(detail, now)).toBe('Free cancellation ends in 50 min');
  });

  it('after the free hour: credit at the venue minus the server’s fee, not a refund', () => {
    const label = (minutes: number) => countdownLabel(cardPlayer({ next_cutoff: { kind: 'refunds_stop', at: at(minutes) } }), now);
    expect(label(180)).toBe('Cancel in the next 3 h and you get credit at Nuevo Campo, minus €1.00.');
    expect(label(185)).toBe('Cancel in the next 3 h 5 min and you get credit at Nuevo Campo, minus €1.00.');
    expect(label(28 * 60)).toBe('Cancel in the next 1 d 4 h and you get credit at Nuevo Campo, minus €1.00.');
    expect(label(48 * 60)).toBe('Cancel in the next 2 d and you get credit at Nuevo Campo, minus €1.00.');
  });

  it('the fee is the server’s, not the app’s', () => {
    const detail = cardPlayer({ next_cutoff: { kind: 'refunds_stop', at: at(180) }, cancellation: { fee_cents: 150, free_minutes: 60, refund_cutoff_hours: 6 } });
    expect(countdownLabel(detail, now)).toBe('Cancel in the next 3 h and you get credit at Nuevo Campo, minus €1.50.');
  });

  it('the booker who paid for everyone: the fee for each player', () => {
    const base = cardPlayer({ is_booker: true, next_cutoff: { kind: 'refunds_stop', at: at(180) } }, { amount_cents: 6550 });
    const detail = { ...base, booking: { ...base.booking, payment_mode: 'pay_all' as const } };
    expect(countdownLabel(detail, now)).toBe('Cancel in the next 3 h and you get credit at Nuevo Campo, minus €1.00 for each player.');
  });

  it('paid with credit only: the credit comes back, minus up to the fee', () => {
    const detail = cardPlayer({ next_cutoff: { kind: 'refunds_stop', at: at(180) } }, { amount_cents: 0 });
    expect(countdownLabel(detail, now)).toBe('Cancel in the next 3 h and your credit at Nuevo Campo comes back, minus up to €1.00.');
  });

  it('a cash player after the free hour: the fee is kept either way, so no countdown', () => {
    const detail = playerDetail({ next_cutoff: { kind: 'refunds_stop', at: at(180) } });
    expect(countdownLabel(detail, now)).toBeNull();
    expect(countdownLabel(playerDetail({ next_cutoff: { kind: 'free_hour_ends', at: at(30) } }), now)).toBe(
      'Free cancellation ends in 30 min',
    );
  });

  it('refunds have stopped: nothing back', () => {
    expect(countdownLabel(cardPlayer({ next_cutoff: null }), now)).toBe('Cancelling now gives no money back.');
  });

  it('only for a player who has paid', () => {
    const next = { kind: 'refunds_stop' as const, at: at(180) };
    expect(countdownLabel(cardPlayer({ next_cutoff: next }, { status: 'pending' }), now)).toBeNull();
    expect(countdownLabel(cardPlayer({ next_cutoff: next }, { status: 'covered' }), now)).toBeNull();
    expect(countdownLabel(cardPlayer({ next_cutoff: null }, { status: 'pending' }), now)).toBeNull();
    expect(countdownLabel({ ...cardPlayer({ next_cutoff: next }), me: null }, now)).toBeNull();
  });

  it('rounds a part minute up, so it never reads "0 min" before the cutoff', () => {
    const detail = cardPlayer({ next_cutoff: { kind: 'free_hour_ends', at: new Date(now.getTime() + 10_000).toISOString() } });
    expect(countdownLabel(detail, now)).toBe('Free cancellation ends in 1 min');
  });

  it('passed: no label, and cutoffPassed says so', () => {
    expect(countdownLabel(cardPlayer({ next_cutoff: { kind: 'refunds_stop', at: at(0) } }), now)).toBeNull();
    expect(cutoffPassed({ kind: 'refunds_stop', at: at(0) }, now)).toBe(true);
    expect(cutoffPassed({ kind: 'refunds_stop', at: at(1) }, now)).toBe(false);
    expect(cutoffPassed(null, now)).toBe(false);
  });
});

describe('paymentDeadlineLabel', () => {
  const pending = (overrides: Partial<BookingDetailData['booking']> = {}, isBooker = true) => {
    const detail = bookerDetail({ is_booker: isBooker });
    return {
      ...detail,
      booking: { ...detail.booking, status: 'pending_payment', payment_window_ends_at: '2026-11-16T08:15:00+00:00', ...overrides },
    };
  };

  it('the booker of a booking waiting for payment: the server’s deadline, in Cyprus time', () => {
    expect(paymentDeadlineLabel(pending())).toBe('Pay by 10:15 or the booking is released.');
  });

  it('summer time in Cyprus is UTC+3', () => {
    expect(cyprusTimeLabel('2026-07-01T08:15:00Z')).toBe('11:15');
  });

  it('nothing once confirmed, for other players, or without a window', () => {
    expect(paymentDeadlineLabel(pending({ status: 'confirmed' }))).toBeNull();
    expect(paymentDeadlineLabel(pending({}, false))).toBeNull();
    expect(paymentDeadlineLabel(pending({ payment_window_ends_at: null }))).toBeNull();
  });
});

describe('describeQuote', () => {
  it('my spot in the middle window: what is kept and what becomes credit', () => {
    expect(describeQuote(mySpotQuote(), 'Nuevo Campo')).toEqual([
      'Your spot opens up and the other players are told.',
      '€1.00 is kept. €5.80 becomes credit at Nuevo Campo.',
    ]);
  });

  describe('my spot in the free hour: everything back, said as the server’s line says it', () => {
    const free = (overrides: Parameters<typeof line>[0]) =>
      describeQuote(mySpotQuote({ lines: [line({ window: 'free', value_cents: 680, refund_cents: 680, ...overrides })] }), 'Nuevo Campo')[1];

    it('a card hold: the hold is released', () => {
      expect(free({ profile_id: 'p2', action: 'release', paid_cents: 680, stripe_intent_id: 'pi_1' })).toBe(
        'You get €6.80 back. The hold on your card is released.',
      );
    });

    it('paid with credit only: the credit goes back, no card hold mentioned', () => {
      expect(free({ profile_id: 'p2', action: 'release', paid_cents: 0, credit_used_cents: 680, stripe_intent_id: null })).toBe(
        'You get €6.80 back. It goes back to your credit at Nuevo Campo.',
      );
    });

    it('card and credit: both', () => {
      expect(free({ profile_id: 'p2', action: 'release', paid_cents: 180, credit_used_cents: 500, stripe_intent_id: 'pi_2' })).toBe(
        'You get €6.80 back: the hold on your card is released and €5.00 goes back to your credit at Nuevo Campo.',
      );
    });

    it('no card payment at Stripe and no credit: just the amount', () => {
      expect(free({ profile_id: 'p2', action: 'release', paid_cents: 680, stripe_intent_id: null })).toBe('You get €6.80 back.');
    });
  });

  it('my spot less than 6 hours before kickoff: nothing back', () => {
    const quote = mySpotQuote({ lines: [line({ profile_id: 'p2', window: 'late', action: 'keep', value_cents: 680, kept_cents: 680 })] });
    expect(describeQuote(quote, 'Nuevo Campo')[1]).toBe('Nothing comes back. €6.80 is kept.');
  });

  it('an unpaid spot: nothing is charged', () => {
    const quote = mySpotQuote({ lines: [line({ profile_id: 'p2', window: null, action: 'none' })] });
    expect(describeQuote(quote, 'Nuevo Campo')[1]).toBe("You haven't paid for this spot, so nothing is charged.");
  });

  it('the whole team: the booker’s share, the others, the hold and the €6.00 charge (spec 13: 6 taken x €1)', () => {
    expect(describeQuote(wholeTeamQuote(), 'Nuevo Campo')).toEqual([
      'The booking is cancelled and the pitch is released.',
      '€1.00 is kept. €4.80 becomes credit at Nuevo Campo.',
      '2 other players get their money back in full. A player whose payment was already taken chooses a card refund or credit within 48 hours.',
      'Your guarantee hold is released.',
      "Cancelling the whole team costs €6.00 (6 players whose payment was taken). It is charged to your card when you confirm. If the charge doesn't go through, the booking is still cancelled.",
    ]);
  });

  // QA 24 November, T5: the guarantee hold is named with the server's amount.
  it('names the guarantee hold it releases with the server’s amount', () => {
    const cash = wholeTeamQuote({
      lines: [
        line({ profile_id: 'p1', is_booker: true, window: 'middle', action: 'keep', value_cents: 80, kept_cents: 80, paid_cents: 80 }),
        line({ profile_id: 'p1', share_id: null, guarantee_id: 'g1', is_booker: true, window: null, action: 'release', stripe_intent_id: 'pi_g1' }),
      ],
      booker_fee: null,
      guarantee_hold_cents: 6000,
    });
    expect(describeQuote(cash, 'Nuevo Campo')).toEqual([
      'The booking is cancelled and the pitch is released.',
      'Nothing comes back. €0.80 is kept.',
      'Your €60.00 guarantee hold is released.',
    ]);
  });

  it('one player taken: singular', () => {
    const quote = wholeTeamQuote({ booker_fee: { profile_id: 'p1', players: 1, amount_cents: 100 } });
    expect(describeQuote(quote, 'Nuevo Campo')).toContain(
      "Cancelling the whole team costs €1.00 (1 player whose payment was taken). It is charged to your card when you confirm. If the charge doesn't go through, the booking is still cancelled.",
    );
  });

  it('the guarantee is only mentioned once its hold has been placed', () => {
    const words = describeQuote(wholeTeamQuote({ guarantee_hold_placed: false }), 'Nuevo Campo');
    expect(words.some((w) => /guarantee/.test(w))).toBe(false);
  });

  it('the whole team late: the others get nothing back', () => {
    const quote = wholeTeamQuote({
      lines: [
        line({ profile_id: 'p1', is_booker: true, window: 'late', action: 'keep', value_cents: 580, kept_cents: 580 }),
        line({ profile_id: 'p2', window: 'other', action: 'keep', value_cents: 580, kept_cents: 580 }),
      ],
      booker_fee: null,
    });
    expect(describeQuote(quote, 'Nuevo Campo')).toEqual([
      'The booking is cancelled and the pitch is released.',
      'Nothing comes back. €5.80 is kept.',
      '1 other player gets nothing back.',
    ]);
  });
});

describe('cancelledMessage', () => {
  it('says what was cancelled', () => {
    expect(cancelledMessage('my_spot', { cancelled: true })).toBe('Your spot is cancelled.');
    expect(cancelledMessage('whole_team', { cancelled: true })).toBe('The booking is cancelled.');
  });

  it('the booker’s charge, with the server’s amount', () => {
    expect(cancelledMessage('whole_team', { cancelled: true, fee: { amountCents: 600, status: 'paid' } })).toBe(
      'The booking is cancelled. €6.00 was charged to your card.',
    );
    expect(cancelledMessage('whole_team', { cancelled: true, fee: { amountCents: 600, status: 'processing' } })).toBe(
      'The booking is cancelled. The €6.00 charge is being processed.',
    );
  });

  it.each(['failed', 'retry', 'requires_action'])('a %s charge: retried until kickoff, then a debt that blocks booking', (status) => {
    expect(cancelledMessage('whole_team', { cancelled: true, fee: { amountCents: 600, status } })).toBe(
      "The booking is cancelled. The €6.00 charge didn't go through. We'll try your card again until kickoff. " +
        "Anything still unpaid then becomes a debt to Futty, and you can't book or join a game until it's paid.",
    );
  });
});

// QA 27 November (Panos): under the "This booking was cancelled." title the
// screen said "The booking is cancelled." again. Said once; money words unchanged.
describe('noticeUnderCancelledTitle', () => {
  const fee = (amountCents: number, status: string) =>
    noticeUnderCancelledTitle(cancelledMessage('whole_team', { cancelled: true, fee: { amountCents, status } }));

  it('nothing else to say: no line under the title', () => {
    expect(noticeUnderCancelledTitle(cancelledMessage('whole_team', { cancelled: true }))).toBeNull();
    expect(noticeUnderCancelledTitle(cancelledMessage('whole_team', { cancelled: true, fee: null }))).toBeNull();
    expect(noticeUnderCancelledTitle(null)).toBeNull();
    expect(noticeUnderCancelledTitle('')).toBeNull();
  });

  it('a charge: only the charge sentence, word for word, with the server’s amount', () => {
    expect(fee(600, 'paid')).toBe('€6.00 was charged to your card.');
    expect(fee(600, 'processing')).toBe('The €6.00 charge is being processed.');
    expect(fee(600, 'failed')).toBe(
      "The €6.00 charge didn't go through. We'll try your card again until kickoff. " +
        "Anything still unpaid then becomes a debt to Futty, and you can't book or join a game until it's paid.",
    );
  });

  it('only your spot: kept, it isn’t a repeat of the title', () => {
    expect(noticeUnderCancelledTitle(cancelledMessage('my_spot', { cancelled: true }))).toBe('Your spot is cancelled.');
    expect(noticeUnderCancelledTitle('Your spot is cancelled. €6.00 was charged to your card.')).toBe(
      'Your spot is cancelled. €6.00 was charged to your card.',
    );
  });

  it('never both sentences', () => {
    for (const status of ['paid', 'processing', 'failed']) expect(fee(600, status)).not.toContain('The booking is cancelled.');
  });
});

describe('confirmCancellation', () => {
  function deps(overrides: Partial<CancelDeps> = {}): jest.Mocked<CancelDeps> {
    return {
      cancel: jest.fn(async () => ({ data: { cancelled: true }, error: null })),
      quote: jest.fn(async () => ({ quote: mySpotQuote({ quote: 'q9' }) })),
      errorCode: jest.fn(async () => 'quote_changed'),
      handleNextAction: jest.fn(async () => ({})),
      removeFromCalendar: jest.fn(async () => undefined),
      ...overrides,
    } as jest.Mocked<CancelDeps>;
  }

  it('sends exactly the quote shown, and says it’s done', async () => {
    const d = deps();
    await expect(confirmCancellation('b1', { scope: 'my_spot', quote: 'q1' }, d)).resolves.toEqual({
      status: 'cancelled',
      notice: 'Your spot is cancelled.',
    });
    expect(d.cancel).toHaveBeenCalledWith('b1', { scope: 'my_spot', quote: 'q1' });
  });

  it('quote_changed: asks for the quote again and hands it back to be confirmed, cancelling nothing', async () => {
    const d = deps({ cancel: jest.fn(async () => ({ data: null, error: new Error('409') })) });
    const result = await confirmCancellation('b1', { scope: 'my_spot', quote: 'q1' }, d);
    expect(d.errorCode).toHaveBeenCalledTimes(1);
    expect(d.quote).toHaveBeenCalledWith('my_spot');
    expect(result).toEqual({ status: 'changed', quote: mySpotQuote({ quote: 'q9' }) });
    expect(d.removeFromCalendar).not.toHaveBeenCalled();
  });

  it('quote_changed but the new quote fails: shows why', async () => {
    const d = deps({
      cancel: jest.fn(async () => ({ data: null, error: new Error('409') })),
      quote: jest.fn(async () => ({ error: 'The game has started, so it can no longer be cancelled.' })),
    });
    await expect(confirmCancellation('b1', { scope: 'my_spot', quote: 'q1' }, d)).resolves.toEqual({
      status: 'error',
      message: 'The game has started, so it can no longer be cancelled.',
    });
  });

  it('another refusal is put into words', async () => {
    const d = deps({ cancel: jest.fn(async () => ({ data: null, error: new Error('403') })), errorCode: jest.fn(async () => 'use_whole_team') });
    await expect(confirmCancellation('b1', { scope: 'my_spot', quote: 'q1' }, d)).resolves.toEqual({
      status: 'error',
      message: 'You paid for everyone. Cancel the whole booking instead.',
    });
    expect(d.quote).not.toHaveBeenCalled();
  });

  it('3-D Secure on the whole-team charge: shown after the cancel, then "being processed"', async () => {
    const d = deps({
      cancel: jest.fn(async () => ({
        data: { cancelled: true, fee: { amountCents: 600, status: 'requires_action', clientSecret: 'pi_fee_secret' } },
        error: null,
      })),
    });
    const result = await confirmCancellation('b1', { scope: 'whole_team', quote: 'q2' }, d);
    expect(d.handleNextAction).toHaveBeenCalledWith('pi_fee_secret');
    expect(result).toEqual({ status: 'cancelled', notice: 'The booking is cancelled. The €6.00 charge is being processed.' });
  });

  it('3-D Secure not completed: the booking is still cancelled, and the retry and debt are explained', async () => {
    const d = deps({
      cancel: jest.fn(async () => ({
        data: { cancelled: true, fee: { amountCents: 600, status: 'requires_action', clientSecret: 'pi_fee_secret' } },
        error: null,
      })),
      handleNextAction: jest.fn(async () => ({ error: { code: 'Canceled' } })),
    });
    const result = await confirmCancellation('b1', { scope: 'whole_team', quote: 'q2' }, d);
    expect(result.status).toBe('cancelled');
    expect(result.status === 'cancelled' && result.notice).toMatch(/didn't go through. We'll try your card again until kickoff/);
  });

  it('no 3-D Secure step when the charge went through', async () => {
    const d = deps({
      cancel: jest.fn(async () => ({ data: { cancelled: true, fee: { amountCents: 600, status: 'paid' } }, error: null })),
    });
    await confirmCancellation('b1', { scope: 'whole_team', quote: 'q2' }, d);
    expect(d.handleNextAction).not.toHaveBeenCalled();
  });

  it('cancel my spot: the calendar event is removed', async () => {
    const d = deps();
    await confirmCancellation('b1', { scope: 'my_spot', quote: 'q1' }, d);
    expect(d.removeFromCalendar).toHaveBeenCalledWith('b1');
  });

  it('a calendar failure doesn’t undo the cancellation', async () => {
    const d = deps({ removeFromCalendar: jest.fn(async () => Promise.reject(new Error('no access'))) });
    await expect(confirmCancellation('b1', { scope: 'my_spot', quote: 'q1' }, d)).resolves.toMatchObject({ status: 'cancelled' });
  });

  it('whole team: the event is left to the sync after the reload (it removes cancelled bookings)', async () => {
    const d = deps();
    await confirmCancellation('b1', { scope: 'whole_team', quote: 'q2' }, d);
    expect(d.removeFromCalendar).not.toHaveBeenCalled();
  });

  it('a booking made before P4a sends no quote', async () => {
    const d = deps();
    await confirmCancellation('b1', { scope: 'whole_team', quote: null }, d);
    expect(d.cancel).toHaveBeenCalledWith('b1', undefined);
  });
});

describe('calendar', () => {
  beforeEach(() => {
    mockAdd.mockReset().mockResolvedValue('added');
    mockSync.mockReset().mockResolvedValue('not_in_calendar');
  });

  const expected = {
    id: 'b1',
    status: 'confirmed',
    venueName: 'Nuevo Campo',
    venueAddress: '2 Aristidou Street, Latsia',
    pitch: null,
    format: '5-a-side',
    bookingDay: '2026-11-16',
    startTime: '19:00:00',
    endTime: '20:00:00',
    players: ['Dimitris', 'Andreas', 'Maria', 'Nikos'],
  };

  it('Add to calendar is called with the booking’s details', async () => {
    await expect(addDetailToCalendar(bookerDetail())).resolves.toBe('added');
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockAdd).toHaveBeenCalledWith(expected);
  });

  it('sync passes the same details', async () => {
    await syncDetailInCalendar(bookerDetail());
    expect(mockSync).toHaveBeenCalledWith(expected);
  });

  it('a player with no name falls back to their username', () => {
    const detail = bookerDetail();
    detail.roster[1] = { ...detail.roster[1], name: null, username: 'andreas7' };
    expect(calendarBookingFrom(detail).players[1]).toBe('andreas7');
  });

  it.each(['added', 'updated', 'permission_denied', 'no_calendar', 'booking_cancelled', 'unavailable'] as const)(
    '%s has a message',
    (result) => {
      expect(calendarMessage(result).length).toBeGreaterThan(0);
    },
  );
});

describe('shareText', () => {
  it('venue, day and time, and the address; no link', () => {
    expect(shareText(bookerDetail())).toBe(
      'Football at Nuevo Campo, Mon 16 Nov · 19:00–20:00. 2 Aristidou Street, Latsia, Nicosia',
    );
  });
});

describe('Gipedo Pano (P8)', () => {
  const gipedo = {
    team: { id: 't1', name: 'Lions' },
    opponent: { state: 'held' as const, team: { id: 't2', name: 'Tigers' } },
    my_side: 'a' as const,
    pull_out: { kind: 'fee' as const, cents: 1000, fee_per_player_cents: 100 },
    choice_due: false,
    choice: null,
    play_normal_cents: 6550,
    settlement: null,
  };

  it('a held card shows the Held pill, never "paid"', () => {
    const player = playerDetail();
    const row = rosterRow({ ...player.roster[0], state: 'held' }, false, true);
    expect(row.pill).toBe('held');
    expect(row.subtitle).toContain('Card held for Gipedo Pano');
  });

  it('a covered spot is covered by the captains’ holds, not "the booker paid"', () => {
    const player = playerDetail();
    expect(rosterRow({ ...player.roster[2], state: 'covered' }, false, true).subtitle).toContain("Covered by the captains' holds");
  });

  it('no refund countdown for a captain’s hold: they pull out instead', () => {
    const detail = bookerDetail({
      gipedo,
      booking: { ...bookerDetail().booking, payment_mode: 'gipedo_pano' },
      me: { ...bookerDetail().me!, status: 'authorized', free_until: null },
      next_cutoff: { kind: 'refunds_stop', at: at(600) },
    });
    expect(countdownLabel(detail, now)).toBeNull();
  });
});

// P6e: a venue's offered players on the booking (spec 13 "Venue-offered
// players"). The server decides who sees what and what can be done.
describe('venue players', () => {
  const kostas = { id: 'o1', name: 'Kostas', state: 'offered' as const, can_answer: true, can_remove: false };
  const loizos = { id: 'o2', name: 'Loizos', state: 'accepted' as const, can_answer: false, can_remove: true };

  it('the open offers are the ones the booker can answer', () => {
    expect(openVenueOffers(bookerDetail({ venue_players: [kostas, loizos] }))).toEqual([kostas]);
    expect(openVenueOffers(bookerDetail({ venue_players: [{ ...kostas, can_answer: false }] }))).toEqual([]);
    expect(openVenueOffers(bookerDetail())).toEqual([]);
  });

  it('accepted venue players, as the booker or another player sees them', () => {
    expect(acceptedVenuePlayers(bookerDetail({ venue_players: [kostas, loizos] }))).toEqual([loizos]);
    const seenByPlayer = { name: 'Loizos', state: 'accepted' as const };
    expect(acceptedVenuePlayers(playerDetail({ venue_players: [seenByPlayer] }))).toEqual([seenByPlayer]);
  });

  it('an accepted venue player takes a spot', () => {
    expect(spotsTaken(bookerDetail())).toBe(4);
    expect(spotsTaken(bookerDetail({ venue_players: [kostas, loizos] }))).toBe(5);
  });

  it.each([
    ['no_empty_spot', 'Every spot is taken; no room for a venue player.'],
    ['offer_closed', 'Kickoff has passed, so this offer has closed.'],
    ['offer_not_open', 'This offer was already answered, or the venue withdrew it.'],
    ['offer_not_found', 'This offer is no longer there.'],
    ['booking_started', 'This game has already started.'],
    ['booking_cancelled', 'This booking was cancelled.'],
  ])('%s in words', (code, words) => {
    expect(describeVenuePlayerAnswerError(code)).toBe(words);
  });
});

// QA 24 November, T4: a cancelled booking says what happened to the
// caller's own money, from the server (my_cancellation_outcome).
describe('describeOutcome', () => {
  it('kept and the guarantee hold released (the QA cash booking)', () => {
    const outcome = {
      scope: 'whole_team' as const,
      lines: [line({ profile_id: 'p1', is_booker: true, window: 'middle', action: 'keep', value_cents: 80, kept_cents: 80, paid_cents: 80 })],
      guarantee_cents: 6000,
    };
    expect(describeOutcome(outcome, 'Nuevo Campo')).toEqual(['Nothing comes back. €0.80 is kept.', 'Your €60.00 guarantee hold is released.']);
  });

  it('the money back, as the sheet said it', () => {
    const outcome = {
      scope: 'whole_team' as const,
      lines: [line({ profile_id: 'p1', is_booker: true, window: 'free', action: 'release', value_cents: 6550, refund_cents: 6550, paid_cents: 6550, stripe_intent_id: 'pi_1' })],
      guarantee_cents: 0,
    };
    expect(describeOutcome(outcome, 'Nuevo Campo')).toEqual(['You get €65.50 back. The hold on your card is released.']);
  });

  it('the venue cancelled: a card refund or credit', () => {
    const outcome = {
      scope: 'venue' as const,
      lines: [line({ profile_id: 'p1', window: 'venue', action: 'refund_choice', value_cents: 680, refund_cents: 680 })],
      guarantee_cents: 0,
    };
    expect(describeOutcome(outcome, 'Nuevo Campo')).toEqual(['You get €6.80 back, by card refund or as credit at Nuevo Campo.']);
  });

  it('nothing from the server, nothing said', () => {
    expect(describeOutcome(null, 'Nuevo Campo')).toEqual([]);
  });
});

// Retest 14 December, item 4: two bookings cancelled the same way (64,50 €
// on hold, released) showed the refund line on one result screen and not on
// the other. The server stored the same lines for both; the line came only
// from a second read (my_cancellation_outcome) made once after cancelling.
// Now the cancel's own answer (the server's plan, its amounts) gives it at
// once, for the caller only.
describe('the cancel answer’s own amounts', () => {
  const mine = line({
    profile_id: 'me', is_booker: true, window: 'free', action: 'release',
    value_cents: 6450, refund_cents: 6450, paid_cents: 6450, stripe_intent_id: 'pi_me',
  });
  const theirs = line({ profile_id: 'p2', window: 'free', action: 'release', value_cents: 645, refund_cents: 645, paid_cents: 645 });
  function deps(data: unknown, me: string | null = 'me'): jest.Mocked<CancelDeps> {
    return {
      cancel: jest.fn(async () => ({ data, error: null })),
      quote: jest.fn(),
      errorCode: jest.fn(),
      handleNextAction: jest.fn(async () => ({})),
      removeFromCalendar: jest.fn(async () => undefined),
      me,
    } as unknown as jest.Mocked<CancelDeps>;
  }

  it('the caller’s own lines, with the server’s 64,50 €, right after cancelling', async () => {
    const d = deps({ cancelled: true, quote: { scope: 'whole_team', lines: [mine, theirs], guarantee_hold_cents: 0 } });
    const result = await confirmCancellation('b1', { scope: 'whole_team', quote: 'q2' }, d);
    expect(result).toEqual({
      status: 'cancelled',
      notice: 'The booking is cancelled.',
      outcome: { scope: 'whole_team', lines: [mine], guarantee_cents: 0 },
    });
    expect(describeOutcome(result.status === 'cancelled' ? result.outcome ?? null : null, 'E2E Arena')).toEqual([
      'You get €64.50 back. The hold on your card is released.',
    ]);
    await i18n.changeLanguage('el');
    try {
      expect(describeOutcome(result.status === 'cancelled' ? result.outcome ?? null : null, 'E2E Arena')).toEqual([
        `Παίρνεις πίσω 64,50${String.fromCharCode(160)}€. Η κάρτα σου αποδεσμεύεται.`,
      ]);
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('a held guarantee it released: its amount, as the server sends it', async () => {
    const guarantee = line({ profile_id: 'me', share_id: null, guarantee_id: 'g1', action: 'release', stripe_intent_id: 'pi_g' });
    const d = deps({ cancelled: true, quote: { scope: 'whole_team', lines: [guarantee], guarantee_hold_cents: 6000 } });
    const result = await confirmCancellation('b1', { scope: 'whole_team', quote: 'q2' }, d);
    expect(result).toMatchObject({ outcome: { lines: [], guarantee_cents: 6000 } });
  });

  it('nothing of the caller’s, no plan (a booking made before P4a) or no caller: no outcome, the read decides', async () => {
    for (const d of [
      deps({ cancelled: true, quote: { scope: 'whole_team', lines: [theirs], guarantee_hold_cents: 0 } }),
      deps({ cancelled: true, refunded: true }),
      deps({ cancelled: true, quote: { scope: 'whole_team', lines: [mine], guarantee_hold_cents: 0 } }, null),
    ]) {
      const result = await confirmCancellation('b1', { scope: 'whole_team', quote: 'q2' }, d);
      expect(result).toEqual({ status: 'cancelled', notice: 'The booking is cancelled.' });
    }
  });
});

describe('fetchCancellationOutcome', () => {
  beforeEach(() => mockRpc.mockReset());

  it('asks the server for the caller’s own outcome', async () => {
    mockRpc.mockResolvedValue({ data: { scope: 'whole_team', lines: [], guarantee_cents: 6000 }, error: null });
    await expect(fetchCancellationOutcome('b1')).resolves.toEqual({ scope: 'whole_team', lines: [], guarantee_cents: 6000 });
    expect(mockRpc).toHaveBeenCalledWith('my_cancellation_outcome', { p_booking_id: 'b1' });
  });

  it('an error says nothing rather than something wrong', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(fetchCancellationOutcome('b1')).resolves.toBeNull();
  });
});

describe('cancelOptions (spec 13, "Cancellations (Booking v2)")', () => {
  const sideB = (mode: 'pay_all' | 'each_pays_responsible') =>
    v2Fixture({
      captain_of: 'b',
      my_side: 'b',
      sides: [
        { side: 'a', captain: { id: 'u1', name: 'Andreas' }, team: null, payment_mode: 'pay_all', players: 5, state: 'paid' },
        { side: 'b', captain: { id: 'p2', name: 'Bambos' }, team: null, payment_mode: mode, players: 5, state: 'paid' },
      ],
    });

  it('follows can_cancel on a whole pitch', () => {
    expect(cancelOptions(playerDetail())).toEqual({ mySpot: true, wholeTeam: false });
    expect(cancelOptions(bookerDetail({ can_cancel: { my_spot: false, whole_team: true } }))).toEqual({ mySpot: false, wholeTeam: true });
  });

  it("side B's captain who paid for everyone cancels his side, not \"his spot\" (the server refuses it: use_whole_team)", () => {
    const detail = playerDetail({ can_cancel: { my_spot: true, whole_team: false }, v2: sideB('pay_all') });
    expect(cancelOptions(detail)).toEqual({ mySpot: false, wholeTeam: true });
  });

  it("side B's captain paying for myself can leave his spot or cancel his side", () => {
    const detail = playerDetail({ can_cancel: { my_spot: true, whole_team: false }, v2: sideB('each_pays_responsible') });
    expect(cancelOptions(detail)).toEqual({ mySpot: true, wholeTeam: true });
  });

  it('a player on a half pitch who captains no side only has his spot', () => {
    const detail = playerDetail({ v2: v2Fixture({ captain_of: null, my_side: 'b' }) });
    expect(cancelOptions(detail)).toEqual({ mySpot: true, wholeTeam: false });
  });

  it('a booking made before P4a never offers "my spot"', () => {
    const detail = bookerDetail();
    expect(cancelOptions({ ...detail, booking: { ...detail.booking, payment_mode: null } })).toEqual({ mySpot: false, wholeTeam: true });
  });
});

// P1a: the 7 December policy (no credit); a booking keeps the rules it was made with.
describe('P1a: a booking under the 7 December policy', () => {
  const NEW = { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12, no_credit_refunds: true };

  it("the detail takes the booking's own cutoff, fee and policy over today's terms", () => {
    const booking = { ...playerDetail().booking, refund_cutoff_hours: 6, cancel_fee_cents: 100, no_credit_refunds: false };
    expect(bookingTerms(NEW, booking)).toEqual({ fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6, no_credit_refunds: false });
    expect(bookingTerms(NEW, playerDetail().booking)).toEqual(NEW);
  });

  it('the countdown: money back, minus the fee, not credit', () => {
    const detail = cardPlayer({ next_cutoff: { kind: 'refunds_stop', at: at(180) }, cancellation: NEW });
    expect(countdownLabel(detail, now)).toBe('Cancel in the next 3 h and you get your money back, minus €0.50.');
    const base = cardPlayer({ is_booker: true, next_cutoff: { kind: 'refunds_stop', at: at(180) }, cancellation: NEW }, { amount_cents: 6450 });
    const payAll = { ...base, booking: { ...base.booking, payment_mode: 'pay_all' as const } };
    expect(countdownLabel(payAll, now)).toBe('Cancel in the next 3 h and you get your money back, minus €0.50 for each player.');
    const credit = cardPlayer({ next_cutoff: { kind: 'refunds_stop', at: at(180) }, cancellation: NEW }, { amount_cents: 0 });
    expect(countdownLabel(credit, now)).toBe('Cancel in the next 3 h and your credit at Nuevo Campo comes back, minus up to €0.50.');
  });

  const own = (overrides: Parameters<typeof line>[0]) =>
    describeQuote(mySpotQuote({ lines: [line(overrides)] }), 'Nuevo Campo')[1];

  it('window 2, €6.45 by card: €0.50 kept, €5.95 back to the card', () => {
    expect(own({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 645, value_cents: 645, kept_cents: 50, refund_cents: 595 }))
      .toBe('€0.50 is kept. €5.95 goes back to your card.');
  });

  it('window 2, €5.00 credit + €1.45 card: €0.95 to the card, €5.00 back to the credit', () => {
    expect(own({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 145, credit_used_cents: 500, value_cents: 645,
      kept_cents: 50, refund_cents: 95, credit_cents: 500 }))
      .toBe('€0.50 is kept. €0.95 goes back to your card, and €5.00 goes back to your credit at Nuevo Campo.');
  });

  it('window 2, ticked cash: €0.45 card fee + €0.05 from the cash kept, €5.95 handed back in cash', () => {
    expect(own({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 45, value_cents: 45, kept_cents: 45,
      cash_kept_cents: 5, cash_back_cents: 595 }))
      .toBe('€0.50 is kept. Nuevo Campo hands back €5.95 in cash.');
  });

  it('the booker or venue cancelled: all of it back at once, no choice', () => {
    expect(own({ profile_id: 'p2', window: 'other', action: 'refund', paid_cents: 645, value_cents: 645, refund_cents: 645 }))
      .toBe('You get €6.45 back: €6.45 goes back to your card.');
    const quote = wholeTeamQuote({
      lines: [
        line({ profile_id: 'p1', is_booker: true, action: 'keep_and_refund', paid_cents: 645, value_cents: 645, kept_cents: 50, refund_cents: 595 }),
        line({ profile_id: 'p2', window: 'other', action: 'refund', paid_cents: 645, value_cents: 645, refund_cents: 645 }),
      ],
      booker_fee: { profile_id: 'p1', players: 9, amount_cents: 450 },
    });
    const words = describeQuote(quote, 'Nuevo Campo');
    expect(words).toContain('1 other player gets their money back in full.');
    expect(words.join(' ')).not.toMatch(/credit/);
    expect(words).toContain(
      "Cancelling the whole team costs €4.50 (9 players whose payment was taken). It is charged to your card when you confirm. If the charge doesn't go through, the booking is still cancelled.",
    );
  });
});
