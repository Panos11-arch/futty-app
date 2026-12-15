// Booking v2 checkout (B2; spec 13 "Booking modes (Booking v2)", "How each
// side pays", worked examples 1-5 and 11). Every amount is integer cents
// from the server: booking_quote_v2 for the kinds and ways to pay,
// venue_free_pitches for the pitches, and (decided by Panos for B2) the
// older booking_quote for venue credit, which booking_quote_v2 doesn't
// return yet. This file only picks which of the server's fields to show; it
// never adds, divides or works out a price, fee, hold or total.
import type { PriceLine } from '@/components/ui/price-breakdown';
import type { PaymentMode } from '@/lib/booking-actions';
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import type { BackLines, MomentsData } from '@/lib/cancel-moments';
import { fetchBookingQuote, type CreditSplit, type Slot } from '@/lib/booking-search';
import { t } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { hoursWords, minutesWords, ruleText } from '@/lib/rules';
import { supabase } from '@/lib/supabase';
import type { CancellationTerms } from '@/lib/venue-page';

// ---- Server responses -------------------------------------------------

type Amount = { pitch_cents: number; fee_cents: number; card_cents: number };

/** "Pay for myself": the caller's own share, a player's share and the
 *  guarantee held for unpaid spots (the pitch on a whole pitch, the side's
 *  half on a half pitch). */
type ForMyself = Amount & { player_cents: number; guarantee_cents: number };

/** booking_quote_v2(): both kinds and each way to pay, priced for the caller. */
export type BookingQuoteV2 = {
  venue_id: string;
  day: string;
  start_time: string;
  end_time: string;
  format: string;
  players_per_side: number;
  players: number;
  pitch_cents: number;
  is_premium: boolean;
  kickoff_at: string;
  refunds_stop_at: string;
  non_refundable: boolean;
  whole: {
    pay_all: Amount;
    pay_for_myself: ForMyself;
    cash: { card_cents: number; cash_cents: number; guarantee_cents: number };
  };
  half: {
    /** Half pitches are switched on by Futty on the server. */
    available: boolean;
    side_pitch_cents: number;
    pay_all: Amount;
    pay_for_myself: ForMyself;
    /** B1d: Losers pay's holds. Pay for everyone: the whole pitch with all
     *  the players' fees; pay for myself: twice the share, and spot_cents
     *  the hold per spot (the captain's guarantee covers spots without one). */
    losers_pay: {
      available: boolean;
      pay_all: Amount;
      pay_for_myself: Amount & { spot_cents: number };
    };
  };
  in_debt: boolean;
  cash_allowed: boolean;
  cancellation: CancellationTerms;
  /** P1a: "If you pay now": the three moments for paying now at this venue
   *  (its cutoff), for the caller's own whole-pitch share by card, and what
   *  paying for everyone on the whole pitch would keep and give back. Absent
   *  from a server before P1a. */
  cancellation_moments?: CheckoutMoments;
  /** The demo venue (spec 13 "Demo venue"): Pay at venue only, no money moves. */
  demo?: boolean;
};

/** Window 2's amounts for one way of paying (P1d). */
export type MomentsBack = Pick<MomentsData, 'fee_cents' | 'card_back_cents' | 'credit_back_cents'>;

/** cancellation_moments_if_paid_now(), as booking_quote_v2 returns it. */
export type CheckoutMoments = MomentsData & {
  refund_cutoff_hours: number;
  no_credit_refunds: boolean;
  pay_all_fee_cents: number;
  pay_all_card_back_cents: number;
  /** P1d: a half-pitch share by card. Absent from a server before P1d. */
  half?: MomentsBack;
  /** P1d: the caller's own whole-pitch share paid with their credit there;
   *  null with no credit. Absent from a server before P1d. */
  with_credit?: MomentsBack | null;
};

/** One row of venue_free_pitches(): a free pitch or one of the venue's own
 *  combinations, by its venue name. surface and indoor are null when a
 *  combination's pitches differ. */
export type FreePitch = {
  pitch_ids: string[];
  label: string;
  kind: 'pitch' | 'combination';
  surface: string | null;
  indoor: boolean | null;
  price_cents: number;
};

/** Venue credit on a whole pitch, from booking_quote, as today's checkout:
 *  for each way to pay, what's left to pay by card with it (pay_all.
 *  with_credit and each_pays.mine.with_credit), null when the server gives
 *  no split. */
export type CheckoutCredit = {
  available_cents: number;
  expires_at: string | null;
  with_credit: Record<WayToPay, CreditSplit | null>;
};

export type CheckoutData = { quote: BookingQuoteV2; credit: CheckoutCredit | null };

// ---- The choices ------------------------------------------------------

export type BookingKind = 'whole' | 'half';
export type WayToPay = 'pay_all' | 'pay_for_myself';

export type CheckoutChoiceV2 = {
  kind: BookingKind;
  way: WayToPay | null;
  cash: boolean;
  credit: boolean;
  /** B1d: Losers pay (a half pitch, where the server offers it). */
  losersPay?: boolean;
};

/** Losers pay is a half pitch only, where the server offers it (up to 5 days ahead). */
export function losersPayOffered(quote: BookingQuoteV2, kind: BookingKind): boolean {
  return kind === 'half' && quote.half.available && quote.half.losers_pay.available;
}

/** What book_slot is told. "Just my spot" is gone for Booking v2, and Losers
 *  pay (B1d) isn't offered yet. */
export function modeForWay(way: WayToPay): PaymentMode {
  return way === 'pay_all' ? 'pay_all' : 'each_pays_responsible';
}

/** N4b-4b: read in the app's language each time (getters), so checkout's
 *  KIND_LINES.whole keeps working as it is. */
export const KIND_LINES: Record<BookingKind, string> = {
  get whole() {
    return t('booking.v2.kindWhole');
  },
  get half() {
    return t('booking.v2.kindHalf');
  },
};

export function wayLine(kind: BookingKind, way: WayToPay, losersPay = false): string {
  if (way === 'pay_for_myself') return t('booking.v2.wayMyself');
  // QA 24 November, T1: Losers pay, paying for everyone, holds the whole
  // pitch with all 10 fees until the result (spec 13, example 7a).
  if (losersPay && kind === 'half') return t('booking.v2.wayLosersAll');
  return kind === 'whole' ? t('booking.v2.wayWhole') : t('booking.v2.wayHalf');
}

/** Each way's price on its card: one payment for everyone, or what each
 *  player pays. Bug hunt 15 December, bug 2: the booker carries the leftover
 *  cents (spec 13), so when his own share differs from his players' the card
 *  says both, «7,59 € ανά άτομο · εσύ 7,63 €», each the server's. With cash
 *  his share is the same (pitch part in cash, the fee by card): the line
 *  under the price says how it splits. */
export function wayPriceLabel(quote: BookingQuoteV2, kind: BookingKind, way: WayToPay, losersPay = false): string {
  if (losersPay && kind === 'half') {
    const holds = quote.half.losers_pay;
    return way === 'pay_all'
      ? formatEuros(holds.pay_all.card_cents)
      : t('bookSearch.posts.each', { price: formatEuros(holds.pay_for_myself.spot_cents) });
  }
  const prices = quote[kind];
  if (way === 'pay_all') return formatEuros(prices.pay_all.card_cents);
  const mine = prices.pay_for_myself;
  const each = formatEuros(mine.player_cents);
  return mine.card_cents === mine.player_cents
    ? t('bookSearch.posts.each', { price: each })
    : t('booking.v2.eachAndYou', { each, you: formatEuros(mine.card_cents) });
}

/** The same price in the parts the way-to-pay row shows (re-check 15
 *  December, New 1): «7,59 € ανά άτομο» and «· εσύ 7,63 €», so the row can
 *  wrap between them. Joined with a space they read exactly as the label. */
export function wayPriceParts(quote: BookingQuoteV2, kind: BookingKind, way: WayToPay, losersPay = false): string[] {
  const label = wayPriceLabel(quote, kind, way, losersPay);
  if (losersPay && kind === 'half') return [label];
  const mine = quote[kind].pay_for_myself;
  if (way === 'pay_all' || mine.card_cents === mine.player_cents) return [label];
  return [
    t('bookSearch.posts.each', { price: formatEuros(mine.player_cents) }),
    t('booking.v2.andYou', { you: formatEuros(mine.card_cents) }),
  ];
}

/** Cash is whole pitch only, paying for myself, where the server allows it. */
export function cashOffered(quote: BookingQuoteV2, choice: Pick<CheckoutChoiceV2, 'kind' | 'way'>): boolean {
  return choice.kind === 'whole' && choice.way === 'pay_for_myself' && quote.cash_allowed;
}

/** Credit is offered where the server priced it: on a whole pitch, paying
 *  for everyone or for myself. booking_quote_v2 has no half-pitch split yet. */
export function creditOffered(credit: CheckoutCredit | null, choice: Pick<CheckoutChoiceV2, 'kind' | 'way'>): boolean {
  return choice.kind === 'whole' && choice.way !== null && !!credit && credit.available_cents > 0 && !!credit.with_credit[choice.way];
}

export type CheckoutAmountsV2 = { lines: PriceLine[]; totalCents: number; cashCents: number | null };

/** The server's amounts for the choice, as they are. Credit shows as a minus
 *  line; nothing is summed here. */
export function checkoutAmountsV2(data: CheckoutData, choice: CheckoutChoiceV2): CheckoutAmountsV2 | null {
  const { quote } = data;
  if (!choice.way) return null;
  if (choice.losersPay && choice.kind === 'half') {
    // B1d: held, not taken, until the result (no cash, no credit).
    const hold = choice.way === 'pay_all' ? quote.half.losers_pay.pay_all : quote.half.losers_pay.pay_for_myself;
    return {
      lines: [
        { label: choice.way === 'pay_all' ? t('booking.v2.wholePitch') : t('booking.v2.twicePart'), cents: hold.pitch_cents },
        { label: t('bookSearch.join.serviceFee'), cents: hold.fee_cents },
      ],
      totalCents: hold.card_cents,
      cashCents: null,
    };
  }
  if (choice.way === 'pay_all') {
    const all = quote[choice.kind].pay_all;
    if (choice.credit && creditOffered(data.credit, choice)) {
      const split = data.credit!.with_credit.pay_all!;
      return {
        lines: [
          { label: t('booking.v2.pitch'), cents: all.pitch_cents },
          { label: t('booking.v2.yourCredit'), cents: -split.credit_cents },
          { label: t('bookSearch.join.serviceFee'), cents: split.fee_cents },
        ],
        totalCents: split.card_cents,
        cashCents: null,
      };
    }
    return {
      lines: [
        { label: choice.kind === 'whole' ? t('booking.v2.pitch') : t('booking.v2.teamHalf'), cents: all.pitch_cents },
        { label: t('bookSearch.join.serviceFee'), cents: all.fee_cents },
      ],
      totalCents: all.card_cents,
      cashCents: null,
    };
  }
  const mine = quote[choice.kind].pay_for_myself;
  if (choice.credit && creditOffered(data.credit, choice)) {
    const split = data.credit!.with_credit.pay_for_myself!;
    return {
      lines: [
        { label: t('booking.v2.yourPart'), cents: mine.pitch_cents },
        { label: t('booking.v2.yourCredit'), cents: -split.credit_cents },
        { label: t('bookSearch.join.serviceFee'), cents: split.fee_cents },
      ],
      totalCents: split.card_cents,
      cashCents: null,
    };
  }
  if (choice.cash && choice.kind === 'whole') {
    const cash = quote.whole.cash;
    return {
      lines: [{ label: t('bookSearch.join.serviceFee'), cents: cash.card_cents }],
      totalCents: cash.card_cents,
      cashCents: cash.cash_cents,
    };
  }
  return {
    lines: [
      { label: t('booking.v2.yourPart'), cents: mine.pitch_cents },
      { label: t('bookSearch.join.serviceFee'), cents: mine.fee_cents },
    ],
    totalCents: mine.card_cents,
    cashCents: null,
  };
}

/** The guarantee held for unpaid spots: paying for myself only. */
export function guaranteeCents(
  quote: BookingQuoteV2,
  choice: Pick<CheckoutChoiceV2, 'kind' | 'way' | 'cash' | 'losersPay'>,
): number | null {
  if (choice.way !== 'pay_for_myself') return null;
  // The demo venue holds nothing.
  if (quote.demo) return null;
  // Losers pay: the guarantee is counted 24 hours before kickoff (losersPayLine).
  if (choice.losersPay && choice.kind === 'half') return null;
  if (choice.kind === 'whole' && choice.cash) return quote.whole.cash.guarantee_cents;
  return quote[choice.kind].pay_for_myself.guarantee_cents;
}

/** Spec 13: "We hold €X on your card for unpaid spots, taken 2 hours after
 *  the game." The hours are the collection rule (app_rules). */
export function guaranteeLine(cents: number): string {
  const amount = formatEuros(cents);
  return ruleText(
    (r) => t('booking.v2.guarantee', { amount, hours: hoursWords(r.collection_delay_hours) }),
    t('booking.v2.guaranteeAny', { amount }),
  );
}

/** B1d (spec 13 "Losers pay"): what the hold means, from the server's
 *  amounts. The 24 hours is the opposition lead (app_rules). */
export function losersPayLine(quote: BookingQuoteV2, way: WayToPay | null): string {
  const holds = quote.half.losers_pay;
  // Whole sentences, one key each, side by side.
  const settle = t('booking.v2.losersSettle');
  if (way === 'pay_all') return [t('booking.v2.losersAll', { amount: formatEuros(holds.pay_all.card_cents) }), settle].join(' ');
  if (way === 'pay_for_myself') {
    const spot = formatEuros(holds.pay_for_myself.spot_cents);
    return [
      t('booking.v2.losersEach', { amount: spot }),
      settle,
      ruleText(
        (r) => t('booking.v2.losersSpots', { hours: hoursWords(r.gipedo_opponent_hours), amount: spot }),
        t('booking.v2.losersSpotsAny', { amount: spot }),
      ),
    ].join(' ');
  }
  return [t('booking.v2.losersNone'), settle].join(' ');
}

/** P1b: which of the server's "If you pay now" amounts fit what the player
 *  picked. The server works them out for the whole pitch by card (the
 *  caller's own share, and paying for everyone) and (P1d) for a half-pitch
 *  share and the caller's own share paid with credit. Anything else (paying
 *  for a half's team, Losers pay, whose money is a hold) shows the times and
 *  the fee per player only, never a "back" amount the server didn't give;
 *  cash shows the cash rule. */
export function checkoutMoments(
  m: CheckoutMoments,
  choice: { kind: BookingKind; way: WayToPay | null; cash: boolean; credit: boolean; losersPay: boolean },
  /** The quote's whole.cash: what a cash share pays by card now. */
  cash?: Pick<BookingQuoteV2['whole']['cash'], 'card_cents'>,
): { moments: MomentsData; back: BackLines; feePerPlayer: boolean } {
  const payAll = choice.way === 'pay_all';
  // Bug hunt 15 December, bug 3 (spec 13 example 14): with the pitch in
  // cash, only the card fee is paid now. After the free time that is what's
  // kept, and nothing comes back: never "€0.50, the rest back".
  if (choice.cash) {
    return {
      moments: cash ? { ...m, fee_cents: cash.card_cents, card_back_cents: 0, credit_back_cents: 0 } : m,
      back: 'cash',
      feePerPlayer: false,
    };
  }
  // Bug hunt 1a, bug 33: no way to pay chosen yet, so no amount back: the
  // times only, until the player picks one. Re-check 33: the fee is the
  // per-player one then, and says so («0,50 € ανά άτομο»).
  if (choice.way === null) return { moments: m, back: 'none', feePerPlayer: true };
  if (payAll && choice.kind === 'whole' && !choice.credit && !choice.losersPay) {
    return { moments: { ...m, fee_cents: m.pay_all_fee_cents, card_back_cents: m.pay_all_card_back_cents }, back: 'money', feePerPlayer: false };
  }
  const own = !payAll && !choice.losersPay;
  const back = !own
    ? undefined
    : choice.kind === 'half'
      ? (choice.credit ? undefined : m.half)
      : choice.credit
        ? (m.with_credit ?? undefined)
        : m;
  if (back) {
    return {
      moments: { ...m, fee_cents: back.fee_cents, card_back_cents: back.card_back_cents, credit_back_cents: back.credit_back_cents },
      back: 'money',
      feePerPlayer: false,
    };
  }
  return { moments: m, back: 'none', feePerPlayer: payAll };
}

/** Spec 13's free hour in one line, from the server's numbers: free within
 *  the free minutes of paying, only when booked more than the cutoff before
 *  kickoff. "Rules" shows all three lines (checkoutCancellationLines). Since
 *  P1b only Pay my share shows it, for a booking made before 7 December;
 *  checkout shows the server's moments. */
export function checkoutCancellationLine(terms: CancellationTerms): string {
  // Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
  // section 2: "until kickoff" (0 hours) says so in place of a cutoff time.
  if (terms.refund_cutoff_hours === 0) {
    return t('cancel.untilKickoff.summary', { minutes: minutesWords(terms.free_minutes), fee: formatEuros(terms.fee_cents) });
  }
  return t('booking.v2.freeCancel', { minutes: minutesWords(terms.free_minutes), hours: hoursWords(terms.refund_cutoff_hours) });
}

/** "Outdoor · Artificial grass": what the server knows of the pitch. */
export function pitchDetails(pitch: Pick<FreePitch, 'indoor' | 'surface'>): string {
  const where = pitch.indoor === true ? t('venuePage.indoor') : pitch.indoor === false ? t('venuePage.outdoor') : null;
  return [where, pitch.surface].filter(Boolean).join(' · ');
}

// ---- Server calls -------------------------------------------------------

function fail(message: string): never {
  throw new Error(describeBookingErrorMessage(message));
}

function slotArgs(slot: Slot) {
  return {
    p_venue_id: slot.venueId,
    p_day: slot.day,
    p_start: slot.start,
    p_end: slot.end,
    p_format: slot.format,
    p_players_per_side: slot.playersPerSide,
  };
}

/** The free pitches and combinations for the slot, in the server's order. */
export async function fetchFreePitches(slot: Slot): Promise<FreePitch[]> {
  const { data, error } = await supabase.rpc('venue_free_pitches', slotArgs(slot));
  if (error) fail(error.message);
  return (data ?? []) as FreePitch[];
}

/** booking_quote_v2, with the caller's venue credit from booking_quote. The
 *  credit is extra: if that quote can't be had, credit just isn't offered. */
export async function fetchCheckoutData(slot: Slot): Promise<CheckoutData> {
  const [v2, old] = await Promise.all([
    supabase.rpc('booking_quote_v2', slotArgs(slot)),
    fetchBookingQuote(slot).catch(() => null),
  ]);
  if (v2.error) fail(v2.error.message);
  const credit =
    old && old.credit.available_cents > 0
      ? {
          available_cents: old.credit.available_cents,
          expires_at: old.credit.expires_at,
          with_credit: { pay_all: old.pay_all.with_credit, pay_for_myself: old.each_pays.mine.with_credit },
        }
      : null;
  return { quote: v2.data as BookingQuoteV2, credit };
}
