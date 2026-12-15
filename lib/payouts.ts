// The venue dashboard's Payouts screen (P4d; docs/specs/05-product.md
// section 12 item 10, 13 "Payouts"): Stripe Connect onboarding and its
// status, the list of payouts, and what each booking paid. Everything comes
// from the server (venue_payouts_overview, venue_payout_bookings) and the
// connect-onboarding Edge Function; this file only puts it into words. It
// never adds or works out an amount.
import * as WebBrowser from 'expo-web-browser';

import type { Status } from '@/components/ui/status-pill';
import { describeFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { formatDate, tCount } from '@/lib/i18n/format';
import { dayInWords, hhmm } from '@/lib/venue-today';

export type AccountStatus = 'not_started' | 'in_progress' | 'needs_information' | 'ready' | 'disconnected';
export type PayoutStatus = 'pending' | 'sent' | 'reversed';

export type PayoutRow = {
  id: string;
  /** R7b: a payout is for one booking or one credit purchase. */
  booking_id: string | null;
  credit_purchase_id?: string | null;
  label: string;
  amount_cents: number;
  status: PayoutStatus;
  created_at: string;
  sent_at: string | null;
  bookings: number;
  purchases?: number;
  /** Waiting for card payments to clear in Stripe (Futty's available balance). */
  waiting?: boolean;
};

/** C1: why the venue owes back for credit bought there (spec 13, "Refunds
 *  and disputes on bought credit"). */
export type OwedReason =
  | 'credit_purchase_refunded'
  | 'credit_purchase_stripe_fee'
  | 'credit_dispute_lost'
  | 'credit_dispute_fee';

/** C1: an amount the venue owes back, until a payout takes it. */
export type OwedRow = {
  id: string;
  reason: OwedReason;
  amount_cents: number;
  created_at: string;
  credit_purchase_id: string;
  label: string;
};

/** A booking from before Futty payouts started at the venue: never sent.
 *  booking_day ('2026-12-04'), start_time ('20:00:00', Cyprus, as stored)
 *  and venue_name come from #547 on; label (English) is for older apps. */
export type BeforePayoutsRow = {
  booking_id: string;
  label: string;
  venue_cents: number;
  booking_day?: string;
  start_time?: string;
  venue_name?: string;
};

export type PayoutsOverview = {
  account: { status: AccountStatus; venue_live: boolean; requirements_due: number };
  /** When Futty payouts started at the venue; null while they haven't. */
  payouts_from: string | null;
  can_receive: boolean;
  ready_cents: number;
  owed_to_futty_cents: number;
  /** Payouts made but not yet sent; waiting_for_balance_cents of them wait
   *  for card payments to clear in Stripe. */
  sending_cents: number;
  waiting_for_balance_cents: number;
  payouts: PayoutRow[];
  before_payouts: BeforePayoutsRow[];
  /** C1: each amount owed back with its reason (absent before C1). */
  owed?: OwedRow[];
};

export type BookingMoney = {
  booking_id: string;
  label: string;
  status: string;
  ready: boolean;
  /** Created before Futty payouts started at the venue: never sent. */
  before_payouts?: boolean;
  taken_cents: number;
  refunded_cents: number;
  futty_cents: number;
  stripe_fee_cents: number;
  owed_to_futty_cents: number;
  paid_at_venue_cents: number;
  venue_cents: number;
  transferred_cents: number;
  credit_held_cents: number;
  /** F1 (decided 4 December): Futty's fee for the players booked in the app,
   *  taken from the payout once the booking's money is ready (0 and nulls
   *  until then, and on a cancelled booking). venue_cents is already net of it. */
  app_fee_cents?: number;
  app_fee_players?: number | null;
  app_fee_per_player_cents?: number | null;
  /** Only in a payout's detail: what that payout sent for the booking. */
  this_payout_cents?: number;
};

/** R7b: credit a player bought at the venue, in a payout: what they paid,
 *  Stripe's fee (the venue's), and what's left for the venue. */
export type PurchaseMoney = {
  credit_purchase_id: string;
  name: string;
  paid_at: string | null;
  amount_cents: number;
  stripe_fee_cents: number;
  venue_cents: number;
  this_payout_cents: number;
};

export type PayoutDetail = {
  id: string;
  amount_cents: number;
  status: PayoutStatus;
  created_at: string;
  sent_at: string | null;
  bookings: BookingMoney[];
  purchases?: PurchaseMoney[];
};

// ---- Loading ------------------------------------------------------------

export function fetchPayoutsOverview(venueId: string) {
  return supabase.rpc('venue_payouts_overview', { p_venue_id: venueId });
}

export function fetchPayoutDetail(venueId: string, payoutId: string) {
  return supabase.rpc('venue_payout_bookings', { p_venue_id: venueId, p_payout_id: payoutId });
}

/** Where Stripe sends the browser back: connect-return opens this. */
export const STRIPE_RETURN_URL = 'futtyapp://venue-payouts';

export type StripeAction = 'onboard' | 'dashboard';
export type StripeDeps = {
  invoke: (body: { venueId: string; action: StripeAction }) => Promise<{ data: unknown; error: unknown }>;
  openAuthSession: (url: string, returnUrl: string) => Promise<unknown>;
  errorCode: (error: unknown) => Promise<string>;
};

const defaultStripeDeps: StripeDeps = {
  invoke: (body) => supabase.functions.invoke('connect-onboarding', { body }),
  openAuthSession: (url, returnUrl) => WebBrowser.openAuthSessionAsync(url, returnUrl),
  errorCode: describeFunctionError,
};

/** Opens Stripe's onboarding, or the venue's Express dashboard. Resolves to
 *  null once the browser closes (the screen then reloads the server's
 *  state), or the message to show. */
export async function openStripe(
  venueId: string,
  action: StripeAction,
  deps: StripeDeps = defaultStripeDeps,
): Promise<string | null> {
  const { data, error } = await deps.invoke({ venueId, action });
  const url = (data as { url?: unknown } | null)?.url;
  if (error || typeof url !== 'string') {
    return describePayoutError(error ? await deps.errorCode(error) : '');
  }
  await deps.openAuthSession(url, STRIPE_RETURN_URL);
  return null;
}

const PAYOUT_ERROR_KEYS: Record<string, string> = {
  not_venue_staff: 'notStaff',
  venue_not_found: 'venueNotFound',
  not_onboarded: 'notOnboarded',
  payout_not_found: 'payoutNotFound',
  stripe_unavailable: 'stripeUnavailable',
};

export function describePayoutError(code: string): string {
  return t(`venueMoney.payouts.errors.${PAYOUT_ERROR_KEYS[code] ?? 'generic'}`);
}

// ---- The account --------------------------------------------------------

export type AccountWords = {
  title: string;
  body: string;
  /** The button, and what it opens; null for none. */
  action: { label: string; kind: StripeAction } | null;
  tone: 'info' | 'warning' | 'danger';
};

/** The Stripe account's state in plain words, with the one thing to do.
 *  payoutsFrom: when Futty payouts started at the venue (null: not yet). */
const ACCOUNT = (key: string) => t(`venueMoney.payouts.account.${key}`);

export function accountWords(account: PayoutsOverview['account'], payoutsFrom: string | null): AccountWords {
  switch (account.status) {
    case 'not_started':
      return {
        title: ACCOUNT('notStartedTitle'),
        body: ACCOUNT('notStartedBody'),
        action: { label: ACCOUNT('notStartedAction'), kind: 'onboard' },
        tone: 'info',
      };
    case 'in_progress':
      return {
        title: ACCOUNT('inProgressTitle'),
        body: ACCOUNT('inProgressBody'),
        action: { label: ACCOUNT('inProgressAction'), kind: 'onboard' },
        tone: 'warning',
      };
    case 'needs_information':
      return {
        title: ACCOUNT('needsInfoTitle'),
        body: tCount('venueMoney.payouts.account.needsInfoBody', account.requirements_due),
        action: { label: ACCOUNT('needsInfoAction'), kind: 'onboard' },
        tone: 'warning',
      };
    case 'disconnected':
      return {
        title: ACCOUNT('disconnectedTitle'),
        body: ACCOUNT('disconnectedBody'),
        action: null,
        tone: 'danger',
      };
    default:
      return account.venue_live && payoutsFrom
        ? {
            title: ACCOUNT('onTitle'),
            body: ACCOUNT('onBody'),
            action: { label: ACCOUNT('dashboardAction'), kind: 'dashboard' },
            tone: 'info',
          }
        : {
            title: ACCOUNT('notLiveTitle'),
            body: ACCOUNT('notLiveBody'),
            action: { label: ACCOUNT('dashboardAction'), kind: 'dashboard' },
            tone: 'info',
          };
  }
}

/** The money not yet sent, in words: on its way (or waiting for card
 *  payments to clear in Stripe), waiting for setup, or owed to Futty (taken
 *  off the next payout, never charged). */
export function balanceWords(overview: PayoutsOverview): string[] {
  const words: string[] = [];
  const line = (key: string, cents: number) => t(`venueMoney.payouts.balance.${key}`, { amount: formatEuros(cents) });
  if (overview.sending_cents > 0) words.push(line('sending', overview.sending_cents));
  if (overview.waiting_for_balance_cents > 0) words.push(line('waiting', overview.waiting_for_balance_cents));
  if (overview.ready_cents > 0) words.push(line(overview.can_receive ? 'ready' : 'readyNotStarted', overview.ready_cents));
  if (overview.owed_to_futty_cents > 0) words.push(line('owed', overview.owed_to_futty_cents));
  return words;
}

// ---- Payouts and bookings -----------------------------------------------

const PAYOUT_PILL: Record<PayoutStatus, { pill: Status; key: string }> = {
  pending: { pill: 'pending', key: 'beingSent' },
  sent: { pill: 'paid', key: 'sent' },
  reversed: { pill: 'refunded', key: 'reversed' },
};

/** A payout's state; a pending one may be waiting for card payments to
 *  clear in Stripe. */
export function payoutStatus(status: PayoutStatus, waiting = false): { pill: Status; words: string } {
  const { pill, key } = status === 'pending' && waiting ? { pill: 'pending' as Status, key: 'waiting' } : PAYOUT_PILL[status];
  return { pill, words: t(`venueMoney.payouts.status.${key}`) };
}

/** A booking from before Futty payouts started: its money was never sent
 *  through Futty. "Nuevo Campo · Fri 4 Dec · 20:00" in the app's language;
 *  the server's English label only when an older server sends no parts. */
export function beforePayoutsWords(row: BeforePayoutsRow): { title: string; subtitle: string; amount: string } {
  const { booking_day, start_time, venue_name } = row;
  const title =
    booking_day && start_time && venue_name
      ? t('venueMoney.payouts.beforeLine', { venue: venue_name, day: dayInWords(booking_day), time: hhmm(start_time) })
      : row.label;
  return { title, subtitle: t('venueMoney.payouts.beforeSubtitle'), amount: formatEuros(row.venue_cents) };
}

/** "Mon 16 Nov, 12:00", in Cyprus. */
export function cyprusWhen(iso: string): string {
  const date = new Date(iso);
  const day = formatDate(date, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Nicosia' });
  const time = formatDate(date, { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Nicosia' });
  return `${day}, ${time}`;
}

export function payoutRowWords(row: PayoutRow): { title: string; subtitle: string; amount: string } {
  const others = row.bookings - 1;
  return {
    title: row.label,
    subtitle: [
      cyprusWhen(row.sent_at ?? row.created_at),
      others > 0 ? tCount('venueMoney.payouts.earlier', others) : null,
    ].filter(Boolean).join(' · '),
    amount: formatEuros(row.amount_cents),
  };
}

export type MoneyLine = { label: string; amount: string };

/** What one booking paid, line by line, from the server's amounts as they
 *  are. Each part is a plain fact (left out when there's nothing in it);
 *  only the venue's own money, and what has been sent of it, carry a sign
 *  (below zero: the venue owes it, and it comes off the next payout). */
/** "Futty fee · 10 players × €0.05  -€0.50": the server's recorded fee, as it is. */
export function appFeeLine(money: Pick<BookingMoney, 'app_fee_cents' | 'app_fee_players' | 'app_fee_per_player_cents'>): MoneyLine[] {
  const cents = money.app_fee_cents ?? 0;
  if (cents <= 0 || money.app_fee_players == null || money.app_fee_per_player_cents == null) return [];
  const label = t('venueMoney.payouts.appFeeLine', {
    players: tCount('venueMoney.players', money.app_fee_players),
    price: formatEuros(money.app_fee_per_player_cents),
  });
  return [{ label, amount: formatEuros(-cents) }];
}

const LINE = (key: string) => t(`venueMoney.payouts.lines.${key}`);

/** R7b: what one credit purchase paid, from the server's amounts as they are. */
export function purchaseMoneyLines(money: PurchaseMoney): MoneyLine[] {
  return [
    { label: LINE('creditBought'), amount: formatEuros(money.amount_cents) },
    { label: LINE('stripeFee'), amount: formatEuros(-money.stripe_fee_cents) },
    { label: LINE('yourMoney'), amount: formatEuros(money.venue_cents) },
  ];
}

export function bookingMoneyLines(money: BookingMoney): MoneyLine[] {
  const facts: [string, number][] = [
    ['taken', money.taken_cents],
    ['givenBack', money.refunded_cents],
    ['futtyFee', money.futty_cents],
    ['stripeFee', money.stripe_fee_cents],
    ['owedToFutty', money.owed_to_futty_cents],
    ['paidAtVenue', money.paid_at_venue_cents],
    // Credit given on this booking is money you hold for those players;
    // credit spent on it was paid to you when it was given.
    ['creditHeld', money.credit_held_cents],
    ['paidWithCredit', -money.credit_held_cents],
  ];
  return [
    ...facts.filter(([, cents]) => cents > 0).map(([key, cents]) => ({ label: LINE(key), amount: formatEuros(cents) })),
    ...appFeeLine(money),
    { label: LINE('yourMoney'), amount: formatEuros(money.venue_cents) },
    { label: LINE('sentSoFar'), amount: formatEuros(money.transferred_cents) },
  ];
}

// ---- C1: owed back for credit bought at the venue -----------------------

/** An owed amount in words: its reason, who bought the credit and when, and
 *  the amount as it comes off the next payout. The amount is the server's. */
export function owedRowWords(row: OwedRow): { title: string; subtitle: string; amount: string } {
  return {
    title: t(`payouts.owed.${row.reason}`),
    subtitle: `${row.label} · ${cyprusWhen(row.created_at)}`,
    amount: formatEuros(-row.amount_cents),
  };
}
