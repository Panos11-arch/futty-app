// The venue's cancellation policy and the cash it hands back (P1b; spec 13
// "Venue cancellation policy", decided by Panos, 7 December). The server
// keeps the policy (venues.refund_cutoff_hours, its choices and default in
// app_rules) and works out every amount; this file only calls it and puts
// its answers into words.
import { momentLabel } from '@/lib/cancel-moments';
import { cyprusWallTime } from '@/lib/calendar/cyprus-time';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import type { CancellationTerms } from '@/lib/venue-page';

/** cancellation_terms(p_venue_id): the venue's own cutoff, today's fee and
 *  free minutes, and the cutoffs it may choose. */
export type VenueCancellationTerms = CancellationTerms & { refund_cutoff_choices: number[] };

export type Loaded<T> = { data: T } | { error: string };

/** The server's refusals, in words. */
export function describeCancellationPolicyError(code: string): string {
  switch (code) {
    case 'not_venue_staff':
    case 'not_authenticated':
      return t('cancel.venue.notStaff');
    case 'invalid_refund_cutoff':
      return t('cancel.venue.invalid');
    case 'already_handed_back':
      return t('cancel.cash.already');
    default:
      return t('cancel.venue.saveFailed');
  }
}

/** A cutoff choice's name: "Until kickoff" for 0 hours (spec 13, "Moving
 *  bookings, refunds until kickoff and phone numbers", section 2), otherwise
 *  "12 hours". */
export function cutoffLabel(hours: number): string {
  return hours === 0 ? t('cancel.venue.untilKickoff') : tCount('cancel.hours', hours);
}

/** The dashboard row's line: "Refunds stop 12 hours before kickoff", or
 *  "Refunds until kickoff". */
export function cutoffRowSubtitle(hours: number): string {
  return hours === 0 ? t('cancel.venue.rowSubtitleUntilKickoff') : t('cancel.venue.rowSubtitle', { hours: tCount('cancel.hours', hours) });
}

/** The line after Save: "Saved. New bookings use 12 hours." */
export function cutoffSavedLine(hours: number): string {
  return hours === 0 ? t('cancel.venue.savedUntilKickoff') : t('cancel.venue.saved', { hours: tCount('cancel.hours', hours) });
}

export async function fetchVenueCancellationTerms(venueId: string): Promise<Loaded<VenueCancellationTerms>> {
  const { data, error } = await supabase.rpc('cancellation_terms', { p_venue_id: venueId });
  if (error || !data) return { error: t('cancel.venue.loadFailed') };
  const terms = data as CancellationTerms;
  return { data: { ...terms, refund_cutoff_choices: terms.refund_cutoff_choices ?? [] } };
}

/** set_venue_refund_cutoff: only bookings made after it use the new cutoff.
 *  Null once saved, or the refusal in words. */
export async function saveVenueCutoff(venueId: string, hours: number): Promise<string | null> {
  const { error } = await supabase.rpc('set_venue_refund_cutoff', { p_venue_id: venueId, p_hours: hours });
  return error ? describeCancellationPolicyError(error.message) : null;
}

// ---- Cash to hand back ------------------------------------------------------

/** One row of venue_cash_to_hand_back: a ticked cash player owed cash back. */
export type CashHandBack = {
  id: string;
  booking_id: string;
  share_id: string;
  profile_id: string;
  player_name: string;
  amount_cents: number;
  /** cancelled: they cancelled in window 2; format_switch: 5 v 5 → 6 v 6;
   *  late_filled: their late-cancelled spot was filled; goodwill: the venue
   *  refunded them (P1d, Panos, 8 and 9 December). */
  reason: 'cancelled' | 'format_switch' | 'late_filled' | 'goodwill';
  created_at: string;
  booking_day: string;
  start_time: string;
};

export async function fetchCashToHandBack(venueId: string): Promise<Loaded<CashHandBack[]>> {
  const { data, error } = await supabase.rpc('venue_cash_to_hand_back', { p_venue_id: venueId });
  if (error || !Array.isArray(data)) return { error: t('cancel.cash.loadFailed') };
  return { data: data as CashHandBack[] };
}

/** Staff tick it as handed back. Null once done, or the refusal in words. */
export async function markCashHandedBack(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('mark_cash_handed_back', { p_hand_back_id: id });
  if (!error) return null;
  return error.message === 'already_handed_back' ? t('cancel.cash.already') : t('cancel.cash.failed');
}

const WHY_KEYS: Record<CashHandBack['reason'], string> = {
  cancelled: 'cancel.cash.whyCancelled',
  format_switch: 'cancel.cash.whySwitch',
  late_filled: 'cancel.cash.whyLateFilled',
  goodwill: 'cancel.cash.whyGoodwill',
};

/** A row's words: the player's name, "Hand back €5.95 in cash", and why,
 *  with the game's day and time in Cyprus. */
export function cashHandBackWords(row: CashHandBack, now: Date): { title: string; amount: string; why: string } {
  const when = momentLabel(cyprusWallTime(row.booking_day, row.start_time).toISOString(), now);
  return {
    title: row.player_name,
    amount: t('cancel.cash.handBack', { amount: formatEuros(row.amount_cents) }),
    why: t(WHY_KEYS[row.reason] ?? WHY_KEYS.cancelled, { when }),
  };
}
