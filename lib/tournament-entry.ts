// S10B: paying a tournament's entry fee, and withdrawing a team
// (docs/specs/13-payments-bookings.md, "Tournament entry (S10B)").
//
// The app never sends an amount: it names the tournament, and
// create-tournament-payment charges the fee the server reads (all to Futty,
// at once). Whether a player has paid comes from the server's read
// (get_tournament), which follows the verified webhook. Times are Cyprus time.
import { eventTimeZone, withEventTimeLabel } from '@/lib/calendar/event-time';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { dateFormat, formatDate, tCount } from '@/lib/i18n/format';

const tryAgain = () => t('leagues.entry.startFailed');

// One line each: what happened, then what to do (15 Design, words rules).
// N4b-5b: the words are in the words files (leagues.errors.entry.<code>).
export const ENTRY_ERROR_CODES = [
  'deadline_passed',
  'already_paid',
  'not_in_squad',
  'player_in_debt',
  'no_fee',
  'tournament_not_found',
  'not_captain',
];

export function entryErrorMessage(code: string): string {
  return ENTRY_ERROR_CODES.includes(code) ? t(`leagues.errors.entry.${code}`) : tryAgain();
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
    if (!data?.clientSecret) return { ok: false, message: tryAgain() };
    return { ok: true, clientSecret: data.clientSecret, customerId: data.customerId, amountCents: data.amountCents };
  } catch {
    return { ok: false, message: tryAgain() };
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
  return t('leagues.entry.pay', { amount: formatEuros(amountCents) });
}

/** "Starter" or "Sub" in full («Αναπληρωματικός/ή»): what VoiceOver reads. */
export function roleLabel(role: 'starter' | 'sub'): string {
  return t(role === 'sub' ? 'leagues.register.sub' : 'leagues.register.starter');
}

/** The same in a tight chip or pill: Greek «Αναπλ.» (glossary short form,
 *  Anghelo, 9 December); English "Sub" as before. */
export function roleChipLabel(role: 'starter' | 'sub'): string {
  return t(role === 'sub' ? 'leagues.register.subShort' : 'leagues.register.starter');
}

// The weekday comes from the shared helper (12 December), as every screen's.
const deadlineFormat = (efek: boolean) => dateFormat({
  timeZone: eventTimeZone(efek),
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "Sat 5 Dec, 18:00": the deadline in Cyprus time. Android bug hunt 12 Dec
 *  (bug 11): an EFEK tournament's in UK time, "Sat 5 Dec, 16:00 UK time".
 *  Only the words change: the deadline is the server's instant. */
export function deadlineText(iso: string, efek = false): string {
  const p: Record<string, string> = {};
  for (const part of deadlineFormat(efek).formatToParts(new Date(iso))) p[part.type] = part.value;
  const weekday = formatDate(new Date(iso), { timeZone: eventTimeZone(efek), weekday: 'short' });
  return withEventTimeLabel(`${weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`, efek);
}

/** "By Sat 5 Dec, 18:00": the deadline in Cyprus time (UK time for EFEK). */
export function payDeadlineLine(iso: string, efek = false): string {
  return t('leagues.entry.by', { deadline: deadlineText(iso, efek) });
}

// T1 (Panos, 6 December): a captain registers with 1 up to the maximum and
// adds players until the deadline. The first picked are starters up to the
// format's number (min), then subs.

/** "1 starter", "2 starters", "1 sub", "0 subs". */
export function countLabel(n: number, word: 'starter' | 'sub'): string {
  return tCount(word === 'sub' ? 'leagues.entry.subs' : 'leagues.entry.starters', n);
}

/** "4 starters, 2 subs". */
export function rolesLine(starters: number, subs: number): string {
  return t('leagues.entry.roles', { starters: countLabel(starters, 'starter'), subs: countLabel(subs, 'sub') });
}

/** Starters are min(squad, format's starters); a sub only once they're full. */
export function squadRolesOk(size: number, subs: number, min: number): boolean {
  return size - subs === Math.min(size, min);
}

/** Under "Squad n/min–max" while starters are missing: "1 of 5 starters. Add
 *  players before Sat 5 Dec, 18:00." With enough starters (or no deadline,
 *  when the full starters are needed to register at all), nothing. */
export function startersShortLine(starters: number, min: number, deadline: string | null | undefined, efek = false): string | null {
  if (starters >= min || !deadline) return null;
  return t('leagues.entry.startersShort', { starters, min, deadline: deadlineText(deadline, efek) });
}
