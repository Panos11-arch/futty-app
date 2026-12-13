// Bug hunt 11–12 December, bug 13: Tina opened from a venue knows that
// venue's cancellation and refund rules. They come from the server's
// cancellation_terms(p_venue_id), the same terms checkout shows, in the
// same words as the app's cancel.rules lines (lib/venue-page.ts
// cancellationLines). Nothing here is a new rule.
import type { Db } from '../_shared/db.ts';
import { euros, hours, minutes } from '../_shared/rules.ts';

export type CancellationTerms = {
  fee_cents: number;
  free_minutes: number;
  refund_cutoff_hours: number;
  no_credit_refunds?: boolean;
};

function isTerms(value: unknown): value is CancellationTerms {
  const t = value as Partial<CancellationTerms> | null;
  return !!t && Number.isInteger(t.fee_cents) && Number.isInteger(t.free_minutes) && Number.isInteger(t.refund_cutoff_hours);
}

/** The system block for a chat opened from this venue's page. */
export function venueRulesBlock(name: string, terms: CancellationTerms): string {
  const free = minutes(terms.free_minutes);
  const cutoff = hours(terms.refund_cutoff_hours);
  const fee = euros(terms.fee_cents);
  // Re-check N5 (12 December): the fee is per player. A player paying their
  // own spot pays it once; a booker who paid for everyone pays it for every
  // player covered, so on a whole 5-a-side pitch it is ten times the fee.
  // 13 December (spec 13, "Moving bookings, refunds until kickoff ...",
  // section 2): 0 is "until kickoff", the same words as the app's
  // cancel.untilKickoff lines.
  if (terms.refund_cutoff_hours === 0) {
    return `The player opened this chat from the venue page of ${name}. ${name}'s cancellation and refund rules, from the server, as its checkout shows them:
- Cancel within ${free} of paying and get everything back.
- After that, ${fee} per player is kept and the rest goes back to your card, until kickoff. Credit you paid with goes back to your credit.
- Once the game has started, there are no refunds.
The ${fee} cancellation fee is per player: paying for your own spot, it is ${fee}; a booker who paid for everyone pays ${fee} for each player covered. Never quote ${fee} as the fee for a whole booking paid for everyone.
When the player asks about cancelling or refunds at ${name}, answer with these rules. A booking keeps the rules that applied when it was made.`;
  }
  const kept = terms.no_credit_refunds === false
    ? `After that, ${fee} per player is kept and the rest becomes credit at this venue, until ${cutoff} before kickoff.`
    : `After that, ${fee} per player is kept and the rest goes back to your card, until ${cutoff} before kickoff. Credit you paid with goes back to your credit.`;
  return `The player opened this chat from the venue page of ${name}. ${name}'s cancellation and refund rules, from the server, as its checkout shows them:
- Cancel within ${free} of paying and get everything back, if you booked more than ${cutoff} before kickoff.
- ${kept}
- Less than ${cutoff} before kickoff, there are no refunds.
The ${fee} cancellation fee is per player: paying for your own spot, it is ${fee}; a booker who paid for everyone pays ${fee} for each player covered. Never quote ${fee} as the fee for a whole booking paid for everyone.
When the player asks about cancelling or refunds at ${name}, answer with these rules. A booking keeps the rules that applied when it was made.`;
}

/** The block for this venue, or null when its name or terms can't be read (Tina then answers in general). */
export async function venueRules(
  userDb: Db,
  venueName: (id: string) => Promise<string | null>,
  venueId: string,
): Promise<string | null> {
  try {
    const [name, terms] = await Promise.all([
      venueName(venueId),
      userDb.rpc('cancellation_terms', { p_venue_id: venueId }),
    ]);
    if (!name || terms.error || !isTerms(terms.data)) return null;
    return venueRulesBlock(name, terms.data);
  } catch {
    return null;
  }
}
