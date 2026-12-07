// S10B: paying a tournament's entry fee, and withdrawing a team
// (docs/specs/13-payments-bookings.md, "Tournament entry (S10B)").
//
// The app never sends an amount: it names the tournament, and
// create-tournament-payment charges the fee the server reads (all to Futty,
// at once). Whether a player has paid comes from the server's read
// (get_tournament), which follows the verified webhook. Times are Cyprus time.
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { dateFormat } from '@/lib/i18n/format';

const TRY_AGAIN = 'Couldn’t start the payment. Try again.';

// One line each: what happened, then what to do (15 Design, words rules).
const MESSAGES: Record<string, string> = {
  deadline_passed: 'The deadline has passed.',
  already_paid: 'You’ve already paid.',
  not_in_squad: 'You’re not in this squad.',
  player_in_debt: 'You owe money. Pay it from Payments, then try again.',
  no_fee: 'There’s nothing to pay.',
  tournament_not_found: 'This tournament isn’t available.',
  not_captain: 'Only the captain can do this.',
};

export function entryErrorMessage(code: string): string {
  return MESSAGES[code] ?? TRY_AGAIN;
}

export type StartedPayment =
  | { ok: true; clientSecret: string; customerId: string; amountCents: number }
  | { ok: false; message: string };

/** Starts my entry payment for the tournament; the payment sheet takes it from here. */
export async function startEntryPayment(tournamentId: string): Promise<StartedPayment> {
  try {
    const { data, error } = await supabase.functions.invoke('create-tournament-payment', { body: { tournamentId } });
    if (error) {
      const body = await (error as { context?: { json?: () => Promise<{ error?: string }> } }).context?.json?.().catch(() => null);
      return { ok: false, message: entryErrorMessage(body?.error ?? '') };
    }
    if (!data?.clientSecret) return { ok: false, message: TRY_AGAIN };
    return { ok: true, clientSecret: data.clientSecret, customerId: data.customerId, amountCents: data.amountCents };
  } catch {
    return { ok: false, message: TRY_AGAIN };
  }
}

/** The captain withdraws his team before the deadline; the server refunds every paid player. */
export async function withdrawTeam(tournamentId: string, teamId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await supabase.rpc('withdraw_tournament_team', { p_tournament_id: tournamentId, p_team_id: teamId });
  if (error) return { ok: false, message: entryErrorMessage((error as { message: string }).message) };
  return { ok: true };
}

/** "Pay €12.00", from the server's amount. */
export function payLabel(amountCents: number): string {
  return `Pay ${formatEuros(amountCents)}`;
}

export function roleLabel(role: 'starter' | 'sub'): string {
  return role === 'sub' ? 'Sub' : 'Starter';
}

const deadlineFormat = () => dateFormat({
  timeZone: CYPRUS_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "Sat 5 Dec, 18:00": the deadline in Cyprus time. */
export function deadlineText(iso: string): string {
  const p: Record<string, string> = {};
  for (const part of deadlineFormat().formatToParts(new Date(iso))) p[part.type] = part.value;
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}

/** "By Sat 5 Dec, 18:00": the deadline in Cyprus time. */
export function payDeadlineLine(iso: string): string {
  return `By ${deadlineText(iso)}`;
}

// T1 (Panos, 6 December): a captain registers with 1 up to the maximum and
// adds players until the deadline. The first picked are starters up to the
// format's number (min), then subs.

/** "1 starter", "2 starters", "1 sub", "0 subs". */
export function countLabel(n: number, word: 'starter' | 'sub'): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "4 starters, 2 subs". */
export function rolesLine(starters: number, subs: number): string {
  return `${countLabel(starters, 'starter')}, ${countLabel(subs, 'sub')}`;
}

/** Starters are min(squad, format's starters); a sub only once they're full. */
export function squadRolesOk(size: number, subs: number, min: number): boolean {
  return size - subs === Math.min(size, min);
}

/** Under "Squad n/min–max" while starters are missing: "1 of 5 starters. Add
 *  players before Sat 5 Dec, 18:00." With enough starters (or no deadline,
 *  when the full starters are needed to register at all), nothing. */
export function startersShortLine(starters: number, min: number, deadline: string | null | undefined): string | null {
  if (starters >= min || !deadline) return null;
  return `${starters} of ${min} starters. Add players before ${deadlineText(deadline)}.`;
}
