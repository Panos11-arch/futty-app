// The venue's cancel quote after a format change to a bigger size (spec 13
// "Moving bookings…", section 4, worked example E; iPhone retest, 14
// December). The server's cancellation plan sends the difference the booker
// paid as its own line (share_id null, move_charge_id set) beside the
// booker's share line, and both are refunded. The sheet showed only the
// share line («€64.50 back to their card»); here the two server lines become
// one for the booker (€64.50 + €41.80 = €106.30), so the words name the whole
// amount. Only the server's amounts are added together; nothing is worked out.
import type { CancellationQuote } from '@/lib/booking-actions';

type Line = CancellationQuote['lines'][number] & {
  move_charge_id?: string | null;
  cash_back_cents?: number;
  cash_kept_cents?: number;
};

/** The amounts of a line that add up when two of the booker's payments are shown as one. */
const SUMMED = [
  'paid_cents',
  'fee_cents',
  'credit_used_cents',
  'value_cents',
  'kept_cents',
  'credit_cents',
  'refund_cents',
  'cash_back_cents',
  'cash_kept_cents',
] as const;

/** A line that gives nothing back: a payment refunded first from the other one keeps 'keep'. */
const QUIET = new Set(['none', 'keep']);

function isMoveCharge(line: Line): boolean {
  return line.share_id === null && !!line.move_charge_id;
}

/** The quote with each format change's difference folded into its booker's
 *  share line. A difference with no share line to join stays as it was. */
export function withMoveCharges(quote: CancellationQuote): CancellationQuote {
  const lines = quote.lines as Line[];
  if (!lines.some(isMoveCharge)) return quote;
  const merged: Line[] = lines.filter((l) => !isMoveCharge(l)).map((l) => ({ ...l }));
  for (const charge of lines.filter(isMoveCharge)) {
    const share = merged.find((l) => l.share_id !== null && l.profile_id === charge.profile_id);
    if (!share) {
      merged.push(charge);
      continue;
    }
    for (const key of SUMMED) {
      const sum = (share[key] ?? 0) + (charge[key] ?? 0);
      if (share[key] !== undefined || sum !== 0) share[key] = sum;
    }
    if (QUIET.has(share.action) && !QUIET.has(charge.action)) share.action = charge.action;
  }
  return { ...quote, lines: merged };
}
