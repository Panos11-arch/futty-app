// R6: Payments (docs/specs/13-payments-bookings.md, "Seeing your money
// (Payments)"): the credit overview, the activity list and a booking's
// payments, as the server gives them (my_payments_overview,
// my_payment_activity, my_booking_payments).
//
// Every amount is the server's integer cents, only formatted here: nothing
// is added, split or worked out in the app. A total is the server's
// total_paid_cents; a signed amount is the server's sign.
import { useCallback, useEffect, useRef, useState } from 'react';

import { describeBookingErrorMessage } from '@/lib/booking-errors';
import { useLoad } from '@/lib/booking-search';
import { cyprusWallTime, CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { t } from '@/lib/i18n';
import { formatKickoff, formatMatchDate, formatMatchWhen } from '@/lib/match/format';
import { formatEuros } from '@/lib/money/format';
import { hoursWords, ruleText } from '@/lib/rules';
import { supabase } from '@/lib/supabase';
import { debtBlockMessage, debtReasonLabel, owedToName, type DebtReason, type Owed } from '@/lib/use-owed';
import { dateFormat, tCount } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';

// ---- What the server returns -----------------------------------------------

export type PaymentsOverview = {
  total_credit_cents: number;
  venue_count: number;
  venues: {
    venue_id: string;
    venue_name: string;
    /** Spendable only: credit on hold isn't in it (C1). */
    available_cents: number;
    /** C1: frozen while a card dispute on a purchase is open (0 or absent: none). */
    on_hold_cents?: number;
    /** Null when the venue's only credit is on hold. */
    soonest_expires_at: string | null;
    soonest_expiring_cents: number;
    credits: { credit_id: string; remaining_cents: number; expires_at: string; on_hold?: boolean }[];
  }[];
};

export type ActivityKind =
  | 'share_card'
  | 'cash_card'
  | 'credit_spent'
  | 'credit_returned'
  | 'credit_issued'
  | 'credit_added'
  | 'credit_expired'
  // C1: bought credit taken back; status refunded (a refund) or removed (a lost dispute).
  | 'credit_refunded'
  | 'top_up'
  | 'refund'
  | 'unpaid_spots'
  | 'losers_pay'
  | 'debt'
  | 'other_half'
  | 'cancellation_fee';

export type CreditSource = 'player_cancelled' | 'booking_cancelled' | 'venue_cancelled' | 'format_switch' | 'purchased';

export type ActivityItem = {
  id: string;
  kind: ActivityKind;
  at: string;
  venue_id: string | null;
  venue_name: string | null;
  booking_id: string | null;
  booking_day: string | null;
  start_time: string | null;
  format: string | null;
  /** Signed: negative = the player paid, positive = came back to them. */
  amount_cents: number;
  method: 'card' | 'credit' | 'cash' | null;
  status: string;
  /** Money (or credit) actually moved: false while held, pending or owed. */
  counts: boolean;
  source?: CreditSource;
  joined_players?: number;
  capacity?: number;
  reason?: DebtReason;
  owed_to?: 'venue' | 'futty';
};

export type ActivityFilter = 'all' | 'credit' | 'card' | 'owed';

/** N4b-4c: each label is read when shown, in the app's language. */
export const ACTIVITY_FILTERS: { key: ActivityFilter; readonly label: string }[] = [
  {
    key: 'all',
    get label() {
      return t('payments.activity.filters.all');
    },
  },
  {
    key: 'credit',
    get label() {
      return t('payments.activity.filters.credit');
    },
  },
  {
    key: 'card',
    get label() {
      return t('payments.activity.filters.card');
    },
  },
  {
    key: 'owed',
    get label() {
      return t('payments.activity.filters.owed');
    },
  },
];

export type BookingPaymentLine = {
  kind:
    | 'share'
    | 'cash_card'
    | 'unpaid_spots'
    | 'losers_pay'
    | 'top_up'
    | 'other_half'
    | 'cancellation_fee'
    | 'debt'
    | 'refund'
    | 'credit_issued'
    | 'credit_returned';
  /** Always positive; `sign` says which way it went. */
  amount_cents: number;
  method: 'card' | 'credit' | 'cash' | null;
  status: string;
  at: string;
  joined_players: number | null;
  capacity: number | null;
  reason: DebtReason | null;
  counts_in_total: boolean;
  /** 1 = the player paid it, -1 = it came back to them. */
  sign: 1 | -1;
};

export type BookingPayments = {
  booking_id: string;
  venue_id: string;
  venue_name: string;
  booking_day: string;
  start_time: string;
  format: string;
  lines: BookingPaymentLine[];
  total_paid_cents: number;
  /** Only held on the caller's card, not taken yet (pay_r6_payments_held). */
  held_cents: number;
  short_game: boolean;
};

// ---- Loading ---------------------------------------------------------------

export const ACTIVITY_PAGE_SIZE = 30;

export async function fetchPaymentsOverview(): Promise<PaymentsOverview> {
  const { data, error } = await supabase.rpc('my_payments_overview');
  if (error) throw new Error(describeBookingErrorMessage(error.message));
  return data as PaymentsOverview;
}

/** One page of the activity, strictly older than `before` (the last item of
 *  the page before). */
export async function fetchActivity(
  filter: ActivityFilter,
  before: Pick<ActivityItem, 'at' | 'id'> | null = null,
): Promise<ActivityItem[]> {
  const { data, error } = await supabase.rpc('my_payment_activity', {
    p_filter: filter,
    p_before_at: before?.at ?? null,
    p_before_id: before?.id ?? null,
    p_limit: ACTIVITY_PAGE_SIZE,
  });
  if (error) throw new Error(describeBookingErrorMessage(error.message));
  return (data ?? []) as ActivityItem[];
}

export async function fetchBookingPayments(bookingId: string): Promise<BookingPayments> {
  const { data, error } = await supabase.rpc('my_booking_payments', { p_booking_id: bookingId });
  if (error) throw new Error(error.message === 'not_found' ? notFoundMessage() : describeBookingErrorMessage(error.message));
  return data as BookingPayments;
}

/** The words for a booking the player has no payments on (or not theirs).
 *  N4b-4c: a function (was the constant NOT_FOUND), booking-errors' words. */
export function notFoundMessage(): string {
  return t('booking.errors.booking_not_found');
}

export function usePaymentsOverview() {
  return useLoad('my_payments_overview', fetchPaymentsOverview, { keepOnReload: true });
}

export function useBookingPayments(bookingId: string | null) {
  const load = useCallback(() => fetchBookingPayments(bookingId!), [bookingId]);
  return useLoad(bookingId ? `my_booking_payments:${bookingId}` : null, load, { keepOnReload: true });
}

export type ActivityState = {
  status: 'loading' | 'ready' | 'error';
  items: ActivityItem[];
  /** A full page came back: there may be more. */
  more: boolean;
  loadingMore: boolean;
  /** Loading the next page failed; the rows stay. */
  moreFailed: boolean;
};

const START: ActivityState = { status: 'loading', items: [], more: false, loadingMore: false, moreFailed: false };

/** The activity for one filter: the first page from the server, the next
 *  ones on reaching the end. A new filter loads again from the start, from
 *  the server; an answer for an older filter or load is dropped. */
export function useActivity(filter: ActivityFilter) {
  const [state, setState] = useState<ActivityState>(START);
  const request = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const reload = useCallback(
    async ({ keep = false }: { keep?: boolean } = {}) => {
      const mine = ++request.current;
      if (!keep) setState(START);
      try {
        const items = await fetchActivity(filter);
        if (request.current !== mine) return;
        setState({ status: 'ready', items, more: items.length === ACTIVITY_PAGE_SIZE, loadingMore: false, moreFailed: false });
      } catch {
        if (request.current !== mine) return;
        // A refresh that fails keeps the rows it had.
        setState((s) => (keep && s.status === 'ready' ? s : { ...START, status: 'error' }));
      }
    },
    [filter],
  );

  useEffect(() => {
    void reload();
    return () => {
      request.current += 1;
    };
  }, [reload]);

  const loadMore = useCallback(async () => {
    const s = stateRef.current;
    if (s.status !== 'ready' || !s.more || s.loadingMore || s.items.length === 0) return;
    const mine = request.current;
    setState({ ...s, loadingMore: true, moreFailed: false });
    try {
      const next = await fetchActivity(filter, s.items[s.items.length - 1]);
      if (request.current !== mine) return;
      setState((cur) => ({
        ...cur,
        items: [...cur.items, ...next.filter((n) => !cur.items.some((i) => i.id === n.id))],
        more: next.length === ACTIVITY_PAGE_SIZE,
        loadingMore: false,
      }));
    } catch {
      if (request.current !== mine) return;
      setState((cur) => ({ ...cur, loadingMore: false, moreFailed: true }));
    }
  }, [filter]);

  return { state, reload, loadMore };
}

// ---- Words -----------------------------------------------------------------

/** "6 euros 80", "54 euros", "80 cents", for VoiceOver and TalkBack. A
 *  negative amount starts "minus". Integer cents only. N4b-4c (my call,
 *  approved by Dimitris on 10 December): Greek says «6 ευρώ και 80 λεπτά»,
 *  «54 ευρώ», «1 λεπτό», «μείον …». */
export function spokenEuros(cents: number): string {
  if (!Number.isInteger(cents)) throw new Error('spokenEuros takes integer cents');
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  const words =
    euros === 0 ? tCount('payments.spoken.cents', rest)
    : rest === 0 ? tCount('payments.spoken.euros', euros)
    : tCount('payments.spoken.eurosAndCents', rest, { euros: tCount('payments.spoken.euros', euros) });
  return cents < 0 ? t('payments.spoken.minus', { amount: words }) : words;
}

/** "2 venues", "1 venue". */
export function venueCountLabel(count: number): string {
  return tCount('payments.venues', count);
}

const expiryDay = () => dateFormat({
  timeZone: CYPRUS_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** A venue's credit line: "Expires 14 Mar 2027" when all of it shares the
 *  soonest expiry, otherwise "€5.00 expires 14 Mar 2027" (the server's
 *  soonest_expiring_cents); C1: "All on hold" when none can be spent. */
export function creditExpiryLine(venue: Pick<PaymentsOverview['venues'][number],
  'available_cents' | 'soonest_expires_at' | 'soonest_expiring_cents'>): string {
  // C1: only credit on hold at the venue: nothing spendable to expire.
  if (!venue.soonest_expires_at) return t('payments.allOnHold');
  const day = expiryDay().format(new Date(venue.soonest_expires_at));
  return venue.soonest_expiring_cents === venue.available_cents
    ? t('payments.expires', { date: day })
    : t('payments.expiresAmount', { amount: formatEuros(venue.soonest_expiring_cents), date: day });
}

function cyprusDay(iso: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CYPRUS_TIME_ZONE }).format(new Date(iso));
}

/** When a movement happened, Cyprus time: "Today 17:40", else "Mon 30 Nov". */
export function activityWhen(at: string, now: Date = new Date()): string {
  // N4b-0: "Today" from the words files ("Σήμερα" on a Greek phone).
  return cyprusDay(at) === cyprusDay(now) ? `${t('dates.today')} ${formatKickoff(at)}` : formatMatchDate(at);
}

/** "E2E Arena · Today 17:40"; a debt to Futty is Futty's. */
export function activitySubtitle(item: ActivityItem, now: Date = new Date()): string {
  const where = item.venue_name ?? (item.kind === 'debt' && item.owed_to === 'futty' ? 'Futty' : null);
  const when = activityWhen(item.at, now);
  return where ? t('payments.activity.where', { where, when }) : when;
}

/** A pending top-up waits for the collection: "Charged 2 hours after the
 *  match", the hours from app_rules (collection_delay_hours). */
export function chargedAfterMatch(): string {
  return ruleText(
    (r) => t('payments.activity.chargedAfter', { hours: hoursWords(r.collection_delay_hours) }),
    t('payments.activity.chargedAfterAny'),
  );
}

// N4b-4c: keys in lib/i18n's words files.
const CREDIT_ISSUED: Record<CreditSource, string> = {
  player_cancelled: 'payments.activity.issued.cancelled',
  booking_cancelled: 'payments.activity.issued.cancelled',
  venue_cancelled: 'payments.activity.issued.venueCancelled',
  // Decided by Panos, 3 December.
  format_switch: 'payments.activity.issued.formatSwitch',
  // R7b: listed as credit_added, never as credit_issued.
  purchased: 'payments.activity.creditAdded',
};

export function activityTitle(item: ActivityItem): string {
  switch (item.kind) {
    case 'share_card':
      return t('bookSearch.join.yourShare');
    case 'cash_card':
      return t('payments.activity.cashByCard');
    case 'credit_spent':
      return t('payments.activity.paidWithCredit');
    case 'credit_returned':
      return t('payments.activity.creditReturned');
    case 'credit_issued':
      return t(CREDIT_ISSUED[item.source ?? 'player_cancelled']);
    case 'credit_added':
      // R7b: credit the player bought at the venue.
      return t('payments.activity.creditAdded');
    case 'credit_expired':
      return t('payments.activity.creditExpired');
    case 'credit_refunded':
      // C1: bought credit taken back by a refund, or removed by a lost dispute.
      return item.status === 'removed' ? t('payments.creditRemoved') : t('payments.creditRefunded');
    case 'top_up':
      return t('payments.activity.topUp');
    case 'refund':
      return t('payments.activity.refund');
    case 'unpaid_spots':
      return t('payments.activity.unpaidSpots');
    case 'losers_pay':
      return t('payments.activity.losersPay');
    case 'debt':
      return debtReasonLabel(item.reason ?? 'unpaid_share');
    case 'other_half':
      return t('payments.activity.otherHalf');
    case 'cancellation_fee':
      return debtReasonLabel('cancellation_fee');
  }
}

/** A debt staff marked settled: the player paid the venue in person (spec
 *  13, "A debt settled at the venue"). */
function paidAtVenue(): string {
  return t('payments.activity.paidAtVenue');
}

export type PillTone = 'neutral' | 'info' | 'warning' | 'positive';

/** "{joined} of {capacity} played", from the server's numbers. */
export function playedLabel(joined: number | null | undefined, capacity: number | null | undefined): string | null {
  return joined != null && capacity != null ? t('payments.activity.played', { joined, capacity }) : null;
}

export function activityPill(item: ActivityItem): { label: string; tone: PillTone } {
  switch (item.kind) {
    case 'share_card':
      return item.status === 'held'
        ? { label: t('payments.activity.heldOnCard'), tone: 'neutral' }
        : { label: t('payments.cards.card'), tone: 'neutral' };
    case 'credit_spent':
    case 'credit_returned':
    case 'credit_issued':
    case 'credit_added':
    case 'credit_expired':
    case 'credit_refunded':
      // N4b-0: the pill on C1's credit_refunded line, shared by every credit kind.
      return { label: t('payments.creditPill'), tone: 'info' };
    case 'top_up':
      return item.status === 'pending'
        ? { label: chargedAfterMatch(), tone: 'warning' }
        : { label: playedLabel(item.joined_players, item.capacity) ?? t('payments.cards.card'), tone: 'warning' };
    case 'debt':
      return item.status === 'owed'
        ? { label: t('payments.activity.owed'), tone: 'warning' }
        : item.status === 'paid_at_venue'
          ? { label: paidAtVenue(), tone: 'neutral' }
          : { label: t('ui.status.paid'), tone: 'neutral' };
    default:
      return { label: t('payments.cards.card'), tone: 'neutral' };
  }
}

export type CircleLook = { tone: 'positive' | 'neutral' | 'danger' | 'warning'; icon: 'plus' | 'minus' | 'card' | 'back' | 'alert' };

export function activityCircle(item: ActivityItem): CircleLook {
  switch (item.kind) {
    case 'credit_returned':
      return { tone: 'positive', icon: 'plus' };
    case 'credit_issued':
      // Given back on a cancellation: a back arrow. A switch adds credit.
      return item.source === 'format_switch' ? { tone: 'positive', icon: 'plus' } : { tone: 'positive', icon: 'back' };
    case 'credit_added':
      return { tone: 'positive', icon: 'plus' };
    case 'credit_spent':
    case 'credit_expired':
    case 'credit_refunded':
      return { tone: 'neutral', icon: 'minus' };
    case 'top_up':
      return { tone: 'danger', icon: 'card' };
    case 'debt':
      // Once paid (by card, or at the venue) it looks like any other payment.
      return item.status === 'owed'
        ? { tone: 'warning', icon: 'alert' }
        : { tone: 'neutral', icon: item.method === 'card' ? 'card' : 'minus' };
    default:
      return { tone: 'neutral', icon: 'card' };
  }
}

/** The amount as shown: signed (+€4.80, -€6.80) once money moved; without a
 *  sign while it's only held, pending or owed. */
export function activityAmount(item: Pick<ActivityItem, 'amount_cents' | 'counts'>): string {
  if (!item.counts) return formatEuros(Math.abs(item.amount_cents));
  return item.amount_cents > 0 ? `+${formatEuros(item.amount_cents)}` : formatEuros(item.amount_cents);
}

/** What a screen reader says for a row. */
export function activityAccessibilityLabel(item: ActivityItem, now: Date = new Date()): string {
  const amount = item.counts
    ? item.amount_cents > 0 ? t('payments.spoken.plus', { amount: spokenEuros(item.amount_cents) }) : spokenEuros(item.amount_cents)
    : spokenEuros(Math.abs(item.amount_cents));
  return t('payments.activity.rowLabel', {
    title: activityTitle(item),
    subtitle: activitySubtitle(item, now),
    pill: activityPill(item).label,
    amount,
  });
}

/** Who Payments' owed banner names, picked from my_owed's own fields as
 *  Home's owed banner picks it (components/home/owed-banner.tsx): the one
 *  venue (or Futty) every debt is owed to, else none; without a debt, the
 *  venue of the payment the sentence is about. */
export function owedBannerVenue(owed: Owed): string | undefined {
  if (debtBlockMessage(owed)) {
    const names = new Set(owed.debts.map(owedToName));
    if (names.size !== 1) return undefined;
    return [...names][0];
  }
  return owed.payments[0]?.venue_name;
}

// ---- A booking's payments --------------------------------------------------

/** "Mon 30 Nov · 16:00", Cyprus time. */
export function bookingWhen(p: Pick<BookingPayments, 'booking_day' | 'start_time'>): string {
  return formatMatchWhen(cyprusWallTime(p.booking_day, p.start_time.slice(0, 5)).toISOString());
}

const CAME_BACK: Partial<Record<BookingPaymentLine['kind'], string>> = {
  refund: 'payments.activity.refund',
  credit_issued: 'payments.receipt.backAsCredit',
  credit_returned: 'payments.activity.creditReturned',
};

export function lineTitle(line: BookingPaymentLine): string {
  const back = CAME_BACK[line.kind];
  if (back) return t(back);
  switch (line.kind) {
    case 'share':
      return line.method === 'cash' ? t('payments.receipt.cashAtVenue') : t('bookSearch.join.yourShare');
    case 'cash_card':
      return t('payments.activity.cashByCard');
    case 'unpaid_spots':
      return t('payments.activity.unpaidSpots');
    case 'losers_pay':
      return t('payments.activity.losersPay');
    case 'top_up': {
      const played = playedLabel(line.joined_players, line.capacity);
      return played ? t('payments.receipt.topUpPlayed', { played }) : t('payments.activity.topUp');
    }
    case 'other_half':
      return t('payments.activity.otherHalf');
    case 'cancellation_fee':
      return debtReasonLabel('cancellation_fee');
    case 'debt':
      return debtReasonLabel(line.reason ?? 'unpaid_share');
    default:
      return t('payments.receipt.payment');
  }
}

const METHOD: Record<'card' | 'credit' | 'cash', string> = {
  card: 'payments.cards.card',
  credit: 'payments.creditPill',
  cash: 'payments.receipt.cashAtVenue',
};

/** The grey pill under a line: the method and day ("Card · Mon 30 Nov"),
 *  "Held on card" while held, the warning pill for a pending top-up. */
export function linePill(line: BookingPaymentLine): { label: string; tone: PillTone } | null {
  if (line.kind === 'top_up' && line.status === 'pending') return { label: chargedAfterMatch(), tone: 'warning' };
  if (line.kind === 'share' && line.status === 'held') return { label: t('payments.activity.heldOnCard'), tone: 'neutral' };
  if (line.kind === 'debt') {
    if (line.status === 'owed') return { label: t('payments.activity.owed'), tone: 'warning' };
    if (line.status === 'paid_at_venue') return { label: paidAtVenue(), tone: 'neutral' };
  }
  if (line.kind === 'top_up') return null;
  return line.method
    ? { label: t('payments.receipt.methodDay', { method: t(METHOD[line.method]), day: formatMatchDate(line.at) }), tone: 'neutral' }
    : null;
}

/** "€6.80", or "-€3.80" for what came back. */
export function lineAmount(line: Pick<BookingPaymentLine, 'amount_cents' | 'sign'>): string {
  return line.sign === -1 ? formatEuros(-line.amount_cents) : formatEuros(line.amount_cents);
}

/** "€6.80 held": the booking page's row when nothing is taken yet. */
export function heldLabel(cents: number): string {
  return t('payments.receipt.held', { amount: formatEuros(cents) });
}

/** "6 euros 80 held", for VoiceOver and TalkBack. */
export function spokenHeld(cents: number): string {
  return t('payments.receipt.held', { amount: spokenEuros(cents) });
}

/** "€6.80 held on your card", under Total paid. */
export function heldOnCardLabel(cents: number): string {
  return t('payments.receipt.heldOnCard', { amount: formatEuros(cents) });
}

/** Spec 13's own sentence for a short game, word for word (N4b-4c: a
 *  function, was the constant SHORT_GAME_SENTENCE). */
export function shortGameSentence(): string {
  return t('payments.receipt.shortGame');
}

/** The plain-text receipt shared from "Your payments": the server's values
 *  only, each line with its amount, then Total paid. */
export function receiptText(p: BookingPayments): string {
  const lines = p.lines.map((line) => {
    const pill = linePill(line);
    const note =
      pill && line.kind !== 'share' && line.kind !== 'cash_card' && (line.kind === 'debt' || !line.counts_in_total)
        ? pill.label
        : null;
    const how =
      line.kind === 'share' && line.method
        ? line.status === 'held'
          ? t('payments.activity.heldOnCard')
          : t(METHOD[line.method])
        : null;
    const title = lineTitle(line);
    const amount = lineAmount(line);
    // A share has a how, other lines at most a note: never both.
    const extra = how ?? note;
    return extra ? t('payments.receipt.lineWith', { title, note: extra, amount }) : t('payments.receipt.line', { title, amount });
  });
  return [
    t('payments.receipt.title'),
    p.venue_name,
    bookingWhen(p),
    gameFormatLabel(p.format),
    '',
    ...lines,
    t('payments.receipt.totalPaid', { amount: formatEuros(p.total_paid_cents) }),
    ...(p.held_cents > 0 ? [heldOnCardLabel(p.held_cents)] : []),
  ].join('\n');
}

/** C1: "€40.00 on hold", the pill of a venue with credit frozen by a card
 *  dispute; null when none is. The amount is the server's. */
export function onHoldLabel(venue: Pick<PaymentsOverview['venues'][number], 'on_hold_cents'>): string | null {
  return venue.on_hold_cents ? t('payments.onHold', { amount: formatEuros(venue.on_hold_cents) }) : null;
}
