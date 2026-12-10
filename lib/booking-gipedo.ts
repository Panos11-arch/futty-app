// Gipedo Pano on the booking screens (P8; spec 13 "Gipedo Pano", spec 15
// section 5). Everything comes from booking_quote and booking_detail: this
// file puts the server's fields into words and sends the captain's two
// actions (pull out, and the no-opponent choice). It never works out an
// amount. Spec 15's words: money is "held" and "taken", never "authorized",
// "captured" or "void".
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import type { GipedoDetail, RosterState } from '@/lib/booking-search';
import { t } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { hoursWords, ruleText } from '@/lib/rules';
import { supabase } from '@/lib/supabase';

/** Checkout: what choosing Gipedo Pano means, with the server's hold. */
export function gipedoModeSentence(holdCents: number): string {
  // Whole sentences, one key each, side by side.
  return [
    t('booking.gipedo.mode', { amount: formatEuros(holdCents) }),
    t('booking.gipedo.settle'),
    ruleText(
      (r) => t('booking.gipedo.takeOn', { hours: hoursWords(r.gipedo_opponent_hours) }),
      t('booking.gipedo.takeOnAny'),
    ),
  ].join(' ');
}

/** Where the game stands. */
export function gipedoStatusLine(g: GipedoDetail): string {
  const them = g.opponent.team?.name ?? t('booking.gipedo.otherTeam');
  if (g.opponent.state === 'held') {
    return t('booking.gipedo.bothHeld', { us: g.team?.name ?? t('bookSearch.posts.yourTeam'), them });
  }
  if (g.opponent.state === 'offered') return t('booking.gipedo.offered', { them });
  return ruleText(
    (r) => t('booking.gipedo.waiting', { hours: hoursWords(r.gipedo_opponent_hours) }),
    t('booking.gipedo.waitingAny'),
  );
}

/** What pulling out does, from the server's pull-out quote (its amount and
 *  its fee per player). A forfeit settles at once (spec 13, decision 17). */
export function pullOutWords(g: GipedoDetail): string[] {
  const pull = g.pull_out;
  if (!pull) return [];
  if (pull.kind === 'free') return [t('booking.gipedo.pullFree')];
  const amount = formatEuros(pull.cents);
  if (pull.kind === 'forfeit') {
    return [
      ruleText(
        (r) => t('booking.gipedo.forfeit', { hours: hoursWords(r.refund_cutoff_hours), amount }),
        t('booking.gipedo.forfeitAny', { amount }),
      ),
    ];
  }
  return [
    pull.fee_per_player_cents === null
      ? t('booking.gipedo.pullTaken', { amount })
      : t('booking.gipedo.pullTakenPer', { amount, per: formatEuros(pull.fee_per_player_cents) }),
    g.my_side === 'a' ? t('booking.gipedo.cancelOther') : t('booking.gipedo.otherKeeps'),
  ];
}

/** No opponent as kickoff nears (app_rules.gipedo_opponent_hours): the booking captain's choice. */
export function choiceWords(g: GipedoDetail): { message: string; playLabel: string; cancelLabel: string } | null {
  if (!g.choice_due || g.play_normal_cents === null) return null;
  return {
    message: [
      t('booking.gipedo.choice'),
      ruleText(
        (r) => t('booking.gipedo.choiceBy', { hours: hoursWords(r.refund_cutoff_hours) }),
        t('booking.gipedo.choiceInTime'),
      ),
    ].join(' '),
    playLabel: t('booking.gipedo.playNormal', { amount: formatEuros(g.play_normal_cents) }),
    cancelLabel: t('booking.cancelFree'),
  };
}

/** What the caller's hold paid, once the server decided. */
export function settlementLine(g: GipedoDetail): string | null {
  const s = g.settlement;
  if (!s) return null;
  const amount = formatEuros(s.capture_cents);
  if (s.status === 'debt') return t('booking.gipedo.debt', { amount });
  if (s.reason === 'won' || s.capture_cents === 0) return t('booking.gipedo.won');
  const taken = s.status === 'due' ? t('booking.gipedo.beingTaken', { amount }) : t('booking.gipedo.wasTaken', { amount });
  return s.reason === 'split' ? t('booking.gipedo.split', { taken }) : taken;
}

/** Roster words that differ in a Gipedo Pano game; null keeps the usual. */
export function rosterWordsForGipedo(state: RosterState): string | null {
  if (state === 'held') return t('booking.roster.held');
  if (state === 'covered') return t('booking.roster.coveredGipedo');
  return null;
}

/** Pulls the caller's team out; resolves to an error message, or null. */
export async function pullOutOfGipedo(bookingId: string): Promise<string | null> {
  const { error } = await supabase.rpc('gipedo_pull_out', { p_booking_id: bookingId });
  return error ? describeBookingErrorMessage(error.message) : null;
}

/** The booking captain's choice with no opponent; an error message, or null. */
export async function chooseNoOpponent(bookingId: string, choice: 'play_normal' | 'cancel'): Promise<string | null> {
  const { error } = await supabase.rpc('gipedo_no_opponent_choice', { p_booking_id: bookingId, p_choice: choice });
  return error ? describeBookingErrorMessage(error.message) : null;
}
