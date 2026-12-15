import {
  checkoutMoments,
  checkoutAmountsV2,
  guaranteeCents,
  guaranteeLine,
  KIND_LINES,
  losersPayLine,
  losersPayOffered,
  checkoutCancellationLine,
  creditOffered,
  modeForWay,
  pitchDetails,
  wayLine,
  wayPriceLabel,
  wayPriceParts,
} from './booking-v2';
import { checkoutDataFixture, premiumQuoteV2Fixture, quoteV2Fixture } from './booking-v2.fixtures';
import { describeBookingErrorMessage } from './booking-errors';
import { primeRules } from './rules.fixtures';
import { i18n } from '@/lib/i18n';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

beforeEach(() => primeRules());

const whole = { kind: 'whole' as const, cash: false, credit: false };
const half = { kind: 'half' as const, cash: false, credit: false };

describe('Booking v2 checkout amounts (spec 13 worked examples, €40 5-a-side)', () => {
  it('example 1: whole pitch, pay for everyone: €40.00 + 10 × €0.45 = €44.50 in one payment', () => {
    const a = checkoutAmountsV2(checkoutDataFixture(), { ...whole, way: 'pay_all' });
    expect(a).toEqual({
      lines: [
        { label: 'Pitch', cents: 4000 },
        { label: 'Service fee', cents: 450 },
      ],
      totalCents: 4450,
      cashCents: null,
    });
  });

  it('example 2: whole pitch, pay for myself: €4.45 each, €40.00 held for unpaid spots', () => {
    const data = checkoutDataFixture();
    const choice = { ...whole, way: 'pay_for_myself' as const };
    expect(checkoutAmountsV2(data, choice)?.totalCents).toBe(445);
    expect(wayPriceLabel(data.quote, 'whole', 'pay_for_myself')).toBe('€4.45 each');
    expect(guaranteeCents(data.quote, choice)).toBe(4000);
    expect(guaranteeLine(4000)).toBe('We hold €40.00 on your card for unpaid spots, taken 2 hours after the game.');
  });

  it('example 3: cash, whole pitch only: €0.45 now, €4.00 at the venue, the €40.00 guarantee', () => {
    const data = checkoutDataFixture();
    const choice = { ...whole, way: 'pay_for_myself' as const, cash: true };
    expect(checkoutAmountsV2(data, choice)).toEqual({
      lines: [{ label: 'Service fee', cents: 45 }],
      totalCents: 45,
      cashCents: 400,
    });
    expect(guaranteeCents(data.quote, choice)).toBe(4000);
  });

  it('example 4: half pitch, pay for everyone: €20.00 + 5 × €0.45 = €22.25', () => {
    const a = checkoutAmountsV2(checkoutDataFixture(), { ...half, way: 'pay_all' });
    expect(a).toEqual({
      lines: [
        { label: "Your team's half", cents: 2000 },
        { label: 'Service fee', cents: 225 },
      ],
      totalCents: 2225,
      cashCents: null,
    });
    expect(wayPriceLabel(quoteV2Fixture(), 'half', 'pay_all')).toBe('€22.25');
  });

  it('example 5: half pitch, pay for myself: €4.45 each, his side’s half (€20.00) held', () => {
    const data = checkoutDataFixture();
    const choice = { ...half, way: 'pay_for_myself' as const };
    expect(checkoutAmountsV2(data, choice)?.totalCents).toBe(445);
    expect(guaranteeCents(data.quote, choice)).toBe(2000);
    expect(guaranteeLine(2000)).toBe('We hold €20.00 on your card for unpaid spots, taken 2 hours after the game.');
  });

  it('cash is never priced on a half pitch', () => {
    const a = checkoutAmountsV2(checkoutDataFixture(), { ...half, way: 'pay_for_myself', cash: true });
    expect(a?.cashCents).toBeNull();
    expect(a?.totalCents).toBe(445);
  });

  it('example 11: a Premium booker pays €4.00 for myself and €44.05 for everyone', () => {
    const data = checkoutDataFixture(premiumQuoteV2Fixture());
    expect(checkoutAmountsV2(data, { ...whole, way: 'pay_for_myself' })).toEqual({
      lines: [
        { label: 'Your part of the pitch', cents: 400 },
        { label: 'Service fee', cents: 0 },
      ],
      totalCents: 400,
      cashCents: null,
    });
    expect(checkoutAmountsV2(data, { ...whole, way: 'pay_all' })?.totalCents).toBe(4405);
    expect(wayPriceLabel(data.quote, 'whole', 'pay_all')).toBe('€44.05');
  });

  describe('credit: booking_quote’s split, on a whole pitch, as today', () => {
    const data = checkoutDataFixture(quoteV2Fixture(), {
      available_cents: 3000,
      expires_at: '2027-11-01T10:00:00Z',
      with_credit: {
        pay_all: { credit_cents: 3000, fee_cents: 450, card_cents: 1450 },
        // R7a: credit pays the share and its €0.45 fee (€4.00 + €0.45).
        pay_for_myself: { credit_cents: 445, fee_cents: 45, card_cents: 0 },
      },
    });

    it('paying for everyone: the pitch, the credit as a minus line, the fee, and the card part', () => {
      expect(checkoutAmountsV2(data, { ...whole, way: 'pay_all', credit: true })).toEqual({
        lines: [
          { label: 'Pitch', cents: 4000 },
          { label: 'Your credit', cents: -3000 },
          { label: 'Service fee', cents: 450 },
        ],
        totalCents: 1450,
        cashCents: null,
      });
    });

    it('paying for myself: credit pays the share and its fee (spec 13 "Credit pays the service fee")', () => {
      expect(checkoutAmountsV2(data, { ...whole, way: 'pay_for_myself', credit: true })).toEqual({
        lines: [
          { label: 'Your part of the pitch', cents: 400 },
          { label: 'Your credit', cents: -445 },
          { label: 'Service fee', cents: 45 },
        ],
        totalCents: 0,
        cashCents: null,
      });
    });

    it('a shortfall: the server’s split as it is, the card paying at least €0.50', () => {
      const short = checkoutDataFixture(quoteV2Fixture(), {
        ...data.credit!,
        available_cents: 420,
        with_credit: { ...data.credit!.with_credit, pay_for_myself: { credit_cents: 395, fee_cents: 45, card_cents: 50 } },
      });
      expect(checkoutAmountsV2(short, { ...whole, way: 'pay_for_myself', credit: true })).toEqual({
        lines: [
          { label: 'Your part of the pitch', cents: 400 },
          { label: 'Your credit', cents: -395 },
          { label: 'Service fee', cents: 45 },
        ],
        totalCents: 50,
        cashCents: null,
      });
    });

    it('never on a half pitch, and never when the server sent no split for that way', () => {
      expect(checkoutAmountsV2(data, { ...half, way: 'pay_all', credit: true })?.totalCents).toBe(2225);
      expect(checkoutAmountsV2(data, { ...half, way: 'pay_for_myself', credit: true })?.totalCents).toBe(445);
      const noSplit = checkoutDataFixture(quoteV2Fixture(), {
        ...data.credit!,
        with_credit: { pay_all: null, pay_for_myself: data.credit!.with_credit.pay_for_myself },
      });
      expect(creditOffered(noSplit.credit, { kind: 'whole', way: 'pay_all' })).toBe(false);
      expect(creditOffered(noSplit.credit, { kind: 'whole', way: 'pay_for_myself' })).toBe(true);
    });
  });

  it('no way to pay chosen: nothing to show', () => {
    expect(checkoutAmountsV2(checkoutDataFixture(), { ...whole, way: null })).toBeNull();
  });

  it('only pay for myself has a guarantee', () => {
    expect(guaranteeCents(quoteV2Fixture(), { ...whole, way: 'pay_all' })).toBeNull();
  });

  it('book_slot gets "pay_all" or "each_pays_responsible"; never "just my spot" or Losers pay', () => {
    expect(modeForWay('pay_all')).toBe('pay_all');
    expect(modeForWay('pay_for_myself')).toBe('each_pays_responsible');
  });
});

describe('Booking v2 checkout words (spec 15 Words rules)', () => {
  it('one line for each kind and each way to pay', () => {
    expect(KIND_LINES).toEqual({ whole: 'You bring both teams.', half: 'Opponents pay half.' });
    expect(wayLine('whole', 'pay_all')).toBe('You pay the whole pitch now.');
    expect(wayLine('half', 'pay_all')).toBe("You pay your team's half now.");
    expect(wayLine('whole', 'pay_for_myself')).toBe('You pay your share. You cover unpaid spots.');
    expect(wayLine('half', 'pay_for_myself')).toBe('You pay your share. You cover unpaid spots.');
    // QA 24 November, T1: on Losers pay, paying for everyone holds the whole
    // pitch with all 10 fees (example 7a), not the team's half.
    expect(wayLine('half', 'pay_all', true)).toBe('The whole pitch is held until the result.');
    expect(wayLine('whole', 'pay_all', true)).toBe('You pay the whole pitch now.');
  });

  it('a pitch in one line: indoor or outdoor, then its surface', () => {
    expect(pitchDetails({ indoor: false, surface: 'Artificial grass' })).toBe('Outdoor · Artificial grass');
    expect(pitchDetails({ indoor: true, surface: null })).toBe('Indoor');
    // A combination of indoor and outdoor pitches, or of mixed surfaces, says neither.
    expect(pitchDetails({ indoor: null, surface: null })).toBe('');
  });

  it('the cancellation line: spec 13’s free hour, with the server’s numbers', () => {
    expect(checkoutCancellationLine({ fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 })).toBe(
      "Free to cancel for 1 hour after paying, if it's more than 6 hours before kickoff.",
    );
    expect(checkoutCancellationLine({ fee_cents: 100, free_minutes: 90, refund_cutoff_hours: 8 })).toBe(
      "Free to cancel for 90 minutes after paying, if it's more than 8 hours before kickoff.",
    );
  });

  it('13 December: a venue on "until kickoff" says the fee per person until kickoff, not a cutoff time', () => {
    expect(checkoutCancellationLine({ fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 0, no_credit_refunds: true })).toBe(
      'Free to cancel for 1 hour after paying, then €0.50 per person until kickoff.',
    );
  });

  it('a pitch taken just now names it, as spec 13 says', () => {
    expect(describeBookingErrorMessage('pitch_not_free', 'Pitch 2')).toBe('Pitch 2 is no longer free. Pick another.');
    expect(describeBookingErrorMessage('pitch_not_free')).toBe('That pitch is no longer free. Pick another.');
  });

  it('the Booking v2 refusals in words', () => {
    expect(describeBookingErrorMessage('just_my_spot_removed')).toBe('Choose Pay for everyone or Pay for myself.');
    expect(describeBookingErrorMessage('cash_whole_pitch_only')).toBe('Cash is for a whole pitch only.');
    expect(describeBookingErrorMessage('half_pitch_not_available')).toBe("Half pitches aren't available yet. Book the whole pitch.");
    expect(describeBookingErrorMessage('invalid_pitch_choice')).toBe("That pitch can't be booked for this game. Pick another.");
  });
});

// B1d (spec 13 "Losers pay"): the server's holds, as they are.
describe('Losers pay at checkout', () => {
  const half = { kind: 'half' as const, cash: false, credit: false, losersPay: true };

  it('offered on a half pitch only, where the server offers it', () => {
    const q = quoteV2Fixture();
    expect(losersPayOffered(q, 'half')).toBe(true);
    expect(losersPayOffered(q, 'whole')).toBe(false);
    expect(losersPayOffered({ ...q, half: { ...q.half, losers_pay: { ...q.half.losers_pay, available: false } } }, 'half')).toBe(false);
  });

  it('7a: paying for everyone holds €44.50; 8a: paying for myself holds €8.90', () => {
    expect(checkoutAmountsV2(checkoutDataFixture(), { ...half, way: 'pay_all' })).toEqual({
      lines: [
        { label: 'Whole pitch', cents: 4000 },
        { label: 'Service fee', cents: 450 },
      ],
      totalCents: 4450,
      cashCents: null,
    });
    expect(checkoutAmountsV2(checkoutDataFixture(), { ...half, way: 'pay_for_myself' })?.totalCents).toBe(890);
    expect(wayPriceLabel(quoteV2Fixture(), 'half', 'pay_all', true)).toBe('€44.50');
    expect(wayPriceLabel(quoteV2Fixture(), 'half', 'pay_for_myself', true)).toBe('€8.90 each');
  });

  it('no "unpaid spots" guarantee line: the guarantee is counted 24 hours before kickoff', () => {
    expect(guaranteeCents(quoteV2Fixture(), { ...half, way: 'pay_for_myself' })).toBeNull();
    expect(losersPayLine(quoteV2Fixture(), 'pay_for_myself')).toBe(
      "Each player's card is held for €8.90 until the result. If your team loses, it's taken; if you win, it's released; " +
        "a draw or a dispute takes half. 24 hours before kickoff, we hold €8.90 on your card for each of your team's spots still without a hold.",
    );
    expect(losersPayLine(quoteV2Fixture(), 'pay_all')).toBe(
      "We hold €44.50 on your card until the result. If your team loses, it's taken; if you win, it's released; a draw or a dispute takes half.",
    );
  });
});

// P1b: "If you pay now" uses only the amounts the server worked out.
describe('checkoutMoments', () => {
  const m = quoteV2Fixture().cancellation_moments!;
  const base = { kind: 'whole' as const, way: 'pay_for_myself' as const, cash: false, credit: false, losersPay: false };

  it('the whole pitch, own share by card: the server’s own amounts', () => {
    expect(checkoutMoments(m, base)).toEqual({ moments: m, back: 'money', feePerPlayer: false });
  });

  it('the whole pitch, paying for everyone: the pay_all amounts (worked example 10’s €0.50 a player)', () => {
    const { moments, back } = checkoutMoments(m, { ...base, way: 'pay_all' });
    expect(moments.fee_cents).toBe(500);
    expect(moments.card_back_cents).toBe(3950);
    expect(back).toBe('money');
  });

  // Bug hunt 1a, bug 33: refunds only once a way to pay is chosen.
  it('no way to pay chosen yet: the times only, no amount back', () => {
    // Re-check 33: before a way to pay is chosen the fee is labelled per player.
    expect(checkoutMoments(m, { ...base, way: null })).toEqual({ moments: m, back: 'none', feePerPlayer: true });
    expect(checkoutMoments(m, { ...base, kind: 'half', way: null })).toEqual({ moments: m, back: 'none', feePerPlayer: true });
  });

  it('cash: the cash rule', () => {
    expect(checkoutMoments(m, { ...base, cash: true }).back).toBe('cash');
  });

  // P1d (Panos, 8 December): window 2's amounts for a half-pitch share and
  // for a share paid with credit too.
  it('a half-pitch share by card: the server’s half amounts', () => {
    expect(checkoutMoments(m, { ...base, kind: 'half' })).toEqual({
      moments: { ...m, fee_cents: 50, card_back_cents: 395, credit_back_cents: 0 },
      back: 'money',
      feePerPlayer: false,
    });
  });

  it('a share paid with credit: €0.95 to the card + €5.00 to the credit', () => {
    const withCredit = { ...m, with_credit: { fee_cents: 50, card_back_cents: 95, credit_back_cents: 500 } };
    expect(checkoutMoments(withCredit, { ...base, credit: true })).toEqual({
      moments: { ...withCredit, fee_cents: 50, card_back_cents: 95, credit_back_cents: 500 },
      back: 'money',
      feePerPlayer: false,
    });
  });

  it('Losers pay: the times and the fee per player only', () => {
    expect(checkoutMoments(m, { ...base, kind: 'half', losersPay: true })).toEqual({ moments: m, back: 'none', feePerPlayer: false });
    expect(checkoutMoments(m, { ...base, kind: 'half', way: 'pay_all', losersPay: true })).toEqual({ moments: m, back: 'none', feePerPlayer: true });
  });

  it('no amount the server didn’t give: paying for the half’s team, credit without its split, an older server', () => {
    expect(checkoutMoments(m, { ...base, kind: 'half', way: 'pay_all' })).toEqual({ moments: m, back: 'none', feePerPlayer: true });
    expect(checkoutMoments(m, { ...base, credit: true }).back).toBe('none');
    expect(checkoutMoments(m, { ...base, way: 'pay_all', credit: true }).back).toBe('none');
    const older = { ...m, half: undefined, with_credit: undefined };
    expect(checkoutMoments(older, { ...base, kind: 'half' }).back).toBe('none');
  });
});

// Bug hunt 15 December, bug 2 (spec 13: the booker carries the leftover
// cents): a €100.00 7-a-side for 14 players is 13 × €7.14 and the booker
// €7.18 (+ €0.45 each); a half (€50.00 for 7) has the booker on €7.16. The
// card says each player's price and the booker's own, both the server's.
describe('bug hunt 15 December, bug 2: each player’s price and the booker’s own', () => {
  const sevens = quoteV2Fixture({
    format: '7-a-side',
    players_per_side: 7,
    players: 14,
    pitch_cents: 10000,
    whole: {
      pay_all: { pitch_cents: 10000, fee_cents: 630, card_cents: 10630 },
      pay_for_myself: { card_cents: 763, pitch_cents: 718, fee_cents: 45, player_cents: 759, guarantee_cents: 10000 },
      cash: { card_cents: 45, cash_cents: 718, guarantee_cents: 10000 },
    },
    half: {
      ...quoteV2Fixture().half,
      side_pitch_cents: 5000,
      pay_all: { pitch_cents: 5000, fee_cents: 315, card_cents: 5315 },
      pay_for_myself: { card_cents: 761, pitch_cents: 716, fee_cents: 45, player_cents: 759, guarantee_cents: 5000 },
    },
  });

  it('whole pitch: €7.59 each, you €7.63', () => {
    expect(wayPriceLabel(sevens, 'whole', 'pay_for_myself')).toBe('€7.59 each · you €7.63');
    expect(checkoutAmountsV2(checkoutDataFixture(sevens), { ...whole, way: 'pay_for_myself' })?.totalCents).toBe(763);
  });

  it('half pitch: €7.59 each, you €7.61', () => {
    expect(wayPriceLabel(sevens, 'half', 'pay_for_myself')).toBe('€7.59 each · you €7.61');
  });

  it('with cash: the same €7.63 for the booker (€0.45 by card now, €7.18 in cash)', () => {
    expect(wayPriceLabel(sevens, 'whole', 'pay_for_myself')).toBe('€7.59 each · you €7.63');
    expect(checkoutAmountsV2(checkoutDataFixture(sevens), { ...whole, way: 'pay_for_myself', cash: true })).toMatchObject({
      totalCents: 45,
      cashCents: 718,
    });
  });

  it('in Greek: «7,59 € ανά άτομο · εσύ 7,63 €»', async () => {
    await i18n.changeLanguage('el');
    try {
      expect(wayPriceLabel(sevens, 'whole', 'pay_for_myself')).toBe('7,59\u00a0€ ανά άτομο · εσύ 7,63\u00a0€');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('no leftover cents: one price, as before', () => {
    expect(wayPriceLabel(quoteV2Fixture(), 'whole', 'pay_for_myself')).toBe('€4.45 each');
  });

  it('a Premium booker pays less than his players: both, from the server', () => {
    expect(wayPriceLabel(premiumQuoteV2Fixture(), 'whole', 'pay_for_myself')).toBe('€4.45 each · you €4.00');
  });
});

// Bug hunt 15 December, bug 3 (spec 13 "Venue cancellation policy", example
// 14): paying the pitch in cash, only the €0.45 card fee is paid now. After
// the free hour it is kept and nothing comes back, never "€0.50, the rest
// back".
describe('bug hunt 15 December, bug 3: a cash share’s cancel', () => {
  const m = quoteV2Fixture().cancellation_moments!;
  const base = { kind: 'whole' as const, way: 'pay_for_myself' as const, cash: true, credit: false, losersPay: false };

  it('the fee is what was paid by card (€0.45), nothing back', () => {
    expect(checkoutMoments(m, base, quoteV2Fixture().whole.cash)).toEqual({
      moments: { ...m, fee_cents: 45, card_back_cents: 0, credit_back_cents: 0 },
      back: 'cash',
      feePerPlayer: false,
    });
  });

  it('a Premium booker paying cash has paid nothing by card: nothing kept', () => {
    expect(checkoutMoments(m, base, premiumQuoteV2Fixture().whole.cash).moments.fee_cents).toBe(0);
  });
});

// Re-check 15 December, New 1: «7,59 € ανά άτομο · εσύ 7,63 €» is long, so
// the row shows it in parts that wrap between them («· εσύ …» may go to a
// line of its own). Together the parts say exactly what the label says.
describe('re-check 15 December, New 1: the way-to-pay price in parts', () => {
  const sevens = quoteV2Fixture({
    whole: {
      pay_all: { pitch_cents: 10000, fee_cents: 630, card_cents: 10630 },
      pay_for_myself: { card_cents: 763, pitch_cents: 718, fee_cents: 45, player_cents: 759, guarantee_cents: 10000 },
      cash: { card_cents: 45, cash_cents: 718, guarantee_cents: 10000 },
    },
    half: {
      ...quoteV2Fixture().half,
      side_pitch_cents: 5000,
      pay_all: { pitch_cents: 5000, fee_cents: 315, card_cents: 5315 },
      pay_for_myself: { card_cents: 761, pitch_cents: 716, fee_cents: 45, player_cents: 759, guarantee_cents: 5000 },
    },
  });

  it('whole pitch: «€7.59 each» then «· you €7.63»', () => {
    expect(wayPriceParts(sevens, 'whole', 'pay_for_myself')).toEqual(['€7.59 each', '· you €7.63']);
  });

  it('half pitch: «€7.59 each» then «· you €7.61»', () => {
    expect(wayPriceParts(sevens, 'half', 'pay_for_myself')).toEqual(['€7.59 each', '· you €7.61']);
  });

  it('in Greek: «7,59 € ανά άτομο» then «· εσύ 7,63 €»', async () => {
    await i18n.changeLanguage('el');
    try {
      expect(wayPriceParts(sevens, 'whole', 'pay_for_myself')).toEqual(['7,59\u00a0€ ανά άτομο', '· εσύ 7,63\u00a0€']);
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('one price: one part', () => {
    expect(wayPriceParts(quoteV2Fixture(), 'whole', 'pay_for_myself')).toEqual(['€4.45 each']);
    expect(wayPriceParts(sevens, 'whole', 'pay_all')).toEqual(['€106.30']);
    expect(wayPriceParts(quoteV2Fixture(), 'half', 'pay_for_myself', true)).toEqual(['€8.90 each']);
  });

  it.each(['en', 'el'])('%s: the parts read exactly as the label', async (lang) => {
    await i18n.changeLanguage(lang);
    try {
      for (const quote of [sevens, quoteV2Fixture(), premiumQuoteV2Fixture()]) {
        for (const kind of ['whole', 'half'] as const) {
          for (const way of ['pay_all', 'pay_for_myself'] as const) {
            for (const losersPay of [false, true]) {
              expect(wayPriceParts(quote, kind, way, losersPay).join(' ')).toBe(wayPriceLabel(quote, kind, way, losersPay));
            }
          }
        }
      }
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
