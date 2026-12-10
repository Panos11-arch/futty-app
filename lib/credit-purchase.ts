// R7b: adding credit (docs/specs/13-payments-bookings.md, "Credit pays the
// service fee; adding credit", decided by Panos on 2 December).
//
// Everything shown comes from the server: whether Add credit is on, the
// presets and limits, the expiry date, the player's credit and debt
// (credit_purchase_options), the venues that sell credit
// (credit_purchase_venues), and the purchase's status (my_credit_purchase).
// The app sends only the venue and the amount the player chose;
// create-credit-purchase checks both. The credit is issued by the verified
// webhook: the app waits for my_credit_purchase to say paid.
import { useCallback } from 'react';

import { useLoad } from '@/lib/booking-search';
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { t } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { dateFormat } from '@/lib/i18n/format';

export type CreditOptions = {
  enabled: boolean;
  min_cents: number;
  max_cents: number;
  presets: number[];
  /** Cyprus date (YYYY-MM-DD) credit bought today expires. */
  expires_on: string;
  in_debt: boolean;
  owed_cents: number;
  venue: { venue_id: string; venue_name: string; is_demo: boolean; sells_credit: boolean; available_cents: number } | null;
};

export type CreditVenue = { venue_id: string; venue_name: string; city: string | null; available_cents: number };

export type CreditPurchaseStatus = 'started' | 'paid' | 'failed' | 'expired';

export type MyCreditPurchase = {
  purchase_id: string;
  status: CreditPurchaseStatus;
  amount_cents: number;
  venue_id: string;
  venue_name: string;
  credit_expires_at: string | null;
  available_cents: number;
};

export type StartedCreditPurchase = {
  purchaseId: string;
  clientSecret: string;
  customerId: string;
  ephemeralKey: string;
  amountCents: number;
  venueName: string;
};

// N4b-4c: functions, so the words follow the app's language (were constants).
export function loadError(): string {
  return t('payments.credit.loadError');
}
export function startError(): string {
  return t('payments.credit.startError');
}
export function payError(): string {
  return t('payments.credit.payError');
}
/** The webhook hasn't issued the credit yet (the payment went through). */
export function slowCredit(): string {
  return t('payments.credit.slow');
}

/** The refusal for a player who owes anything: the words booking uses
 *  (lib/use-owed.ts debtBlockMessage), with the server's amount. */
export function owedMessage(owedCents: number): string {
  return owedCents > 0 ? t('payments.owed.blocked', { amount: formatEuros(owedCents) }) : t('payments.owed.blockedAny');
}

const START_MESSAGES: Record<string, string> = {
  credit_purchase_disabled: 'payments.credit.errors.credit_purchase_disabled',
  credit_amount_invalid: 'payments.credit.errors.credit_amount_invalid',
  venue_not_found: 'payments.credit.errors.venue_not_found',
  venue_not_selling_credit: 'payments.credit.errors.venue_not_selling_credit',
};

/** What a refusal from create-credit-purchase says; debt has its own line. */
export function startErrorMessage(code: string): string {
  const key = START_MESSAGES[code];
  return key ? t(key) : startError();
}

/** Whole euros as entered ("25", "25.5", "25,50") in cents, or null. */
export function parseEuros(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, part = ''] = clean.split('.');
  return Number(whole) * 100 + Number(part.padEnd(2, '0'));
}

/** Within the server's limits. */
export function amountAllowed(options: Pick<CreditOptions, 'min_cents' | 'max_cents'>, cents: number | null): cents is number {
  return cents !== null && Number.isInteger(cents) && cents >= options.min_cents && cents <= options.max_cents;
}

/** "From €10.00 to €200.00", from the server's limits. */
export function limitsLine(options: Pick<CreditOptions, 'min_cents' | 'max_cents'>): string {
  return t('payments.credit.limits', { min: formatEuros(options.min_cents), max: formatEuros(options.max_cents) });
}

const expiryDate = () => dateFormat({ timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const expiryInstant = () => dateFormat({
  timeZone: CYPRUS_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "Expires 5 Dec 2027": a Cyprus date from the server (YYYY-MM-DD). */
export function expiresLine(day: string): string {
  return t('payments.expires', { date: expiryDate().format(new Date(`${day}T00:00:00Z`)) });
}

/** "Expires 5 Dec 2027": an instant from the server, as a Cyprus day. */
export function expiresAtLine(at: string): string {
  return t('payments.expires', { date: expiryInstant().format(new Date(at)) });
}

export function payLabel(cents: number): string {
  return t('booking.detail.pay', { amount: formatEuros(cents) });
}

export function summaryTitle(cents: number, venueName: string): string {
  return t('payments.credit.summary', { amount: formatEuros(cents), venue: venueName });
}

export function addedTitle(cents: number): string {
  return t('payments.credit.added', { amount: formatEuros(cents) });
}

export async function fetchCreditOptions(venueId: string | null): Promise<CreditOptions> {
  const { data, error } = await supabase.rpc('credit_purchase_options', { p_venue_id: venueId });
  if (error || !data) throw new Error(loadError());
  return data as CreditOptions;
}

/** Add credit's rules for a venue (or none), from the server. Not asked
 *  at all when `active` is false (a signed-out visitor). */
export function useCreditOptions(venueId: string | null, active = true) {
  const load = useCallback(() => fetchCreditOptions(venueId), [venueId]);
  return useLoad(active ? `credit_purchase_options:${venueId ?? 'none'}` : null, load, { keepOnReload: true });
}

/** The venue page's "Your credit here" row: for a signed-in player while
 *  Add credit is on, never at the demo venue. Add credit only where the
 *  venue sells it. Null: no row. */
export function venueCreditRow(options: CreditOptions | null): { availableCents: number; canAdd: boolean } | null {
  if (!options?.enabled || !options.venue || options.venue.is_demo) return null;
  return { availableCents: options.venue.available_cents, canAdd: options.venue.sells_credit };
}

export async function fetchCreditVenues(query: string): Promise<CreditVenue[]> {
  const { data, error } = await supabase.rpc('credit_purchase_venues', { p_query: query.trim() || null });
  if (error || !Array.isArray(data)) throw new Error(loadError());
  return data as CreditVenue[];
}

export type StartResult =
  | ({ ok: true } & StartedCreditPurchase)
  | { ok: false; code: string; message: string };

/** Starts a purchase; PaymentSheet takes it from here. */
export async function startCreditPurchase(venueId: string, amountCents: number): Promise<StartResult> {
  try {
    const { data, error } = await supabase.functions.invoke('create-credit-purchase', { body: { venueId, amountCents } });
    if (error) {
      const body = await (error as { context?: { json?: () => Promise<{ error?: string }> } }).context?.json?.().catch(() => null);
      const code = body?.error ?? '';
      return { ok: false, code, message: startErrorMessage(code) };
    }
    if (!data?.clientSecret || !data.purchaseId) return { ok: false, code: '', message: startError() };
    return { ok: true, ...(data as StartedCreditPurchase) };
  } catch {
    return { ok: false, code: '', message: startError() };
  }
}

export async function fetchMyCreditPurchase(purchaseId: string): Promise<MyCreditPurchase | null> {
  const { data, error } = await supabase.rpc('my_credit_purchase', { p_purchase_id: purchaseId });
  if (error || !data) return null;
  return data as MyCreditPurchase;
}

export type WaitResult = { status: 'paid'; purchase: MyCreditPurchase } | { status: 'timeout' };

/** After PaymentSheet says the payment went through: asks the server until
 *  the webhook has issued the credit (paid). Nothing else is final: money
 *  taken always gets its credit, even on a purchase marked failed (an
 *  earlier try in the same sheet) or expired. Gives up after `attempts`. */
export async function waitForCredit(
  purchaseId: string,
  { attempts = 15, delayMs = 2000, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) } = {},
): Promise<WaitResult> {
  for (let i = 0; i < attempts; i += 1) {
    const purchase = await fetchMyCreditPurchase(purchaseId);
    if (purchase?.status === 'paid') return { status: 'paid', purchase };
    if (i < attempts - 1) await sleep(delayMs);
  }
  return { status: 'timeout' };
}
