// A booking's block on the day calendar (iPhone retest, 14 December, with
// venue-calendar-mockup.png; spec 15 "Venue dashboard"): coloured by kind
// with the theme's soft role colours (app greenSoft, walk-in warningLight,
// phone infoLight) and whole lines only. Line 1 the name (always kept),
// line 2 the format and time («5x5 · 11:30–12:30», «· 2 γήπεδα» over two
// pitches), line 3 the status (players or payment) with a small icon; then
// «Αναμονή πληρωμής» and the conditions line when they apply. Each line is
// one line with an ellipsis; when the block is too short the last lines go
// first, so a line is never cut in half. Every count and amount is the
// server's (bookingSummary), only formatted.
import type { IconSymbolName, StatusTone, TextTone } from '@/components/ui';
import type { ColorName } from '@/constants/futty-theme';
import { space, typeSpec } from '@/constants/futty-theme';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { bookingSummary, bookingTitle, hhmm, type BoardBooking } from '@/lib/venue-today';

export type BlockKind = 'app' | 'walk_in' | 'phone' | 'other';

export function blockKind(booking: Pick<BoardBooking, 'kind' | 'source'>): BlockKind {
  if (booking.kind === 'app') return 'app';
  if (booking.kind === 'counter') return booking.source === 'phone' ? 'phone' : 'walk_in';
  return 'other';
}

/** Each kind's soft fill, its ink, and its legend chip's tone. */
export const KIND_LOOK: Record<BlockKind, { fill: ColorName; tone: TextTone; chip: StatusTone }> = {
  app: { fill: 'greenSoft', tone: 'success', chip: 'positive' },
  walk_in: { fill: 'warningLight', tone: 'warning', chip: 'warning' },
  phone: { fill: 'infoLight', tone: 'info', chip: 'info' },
  other: { fill: 'fill', tone: 'inkMuted', chip: 'neutral' },
};

/** The legend row over the grid: the three kinds a venue's bookings come in. */
export const LEGEND: { kind: BlockKind; label: () => string }[] = [
  { kind: 'app', label: () => t('venueToday.kinds.app') },
  { kind: 'walk_in', label: () => t('venueToday.kinds.walkIn') },
  { kind: 'phone', label: () => t('venueToday.kinds.phone') },
];

export type BlockLine = {
  key: 'name' | 'detail' | 'status' | 'awaiting' | 'conditions';
  text: string;
  variant: 'callout' | 'caption';
  tone: TextTone;
  icon?: IconSymbolName;
};

/** «5x5 · 11:30–12:30», with «· 2 γήπεδα» when it spans more than one. */
export function blockDetail(booking: BoardBooking): string {
  const parts: string[] = [];
  if (booking.format) parts.push(gameFormatLabel(booking.format));
  parts.push(`${hhmm(booking.start_time)}–${hhmm(booking.end_time)}`);
  if (booking.pitch_ids.length > 1) parts.push(tCount('venueToday.calendar.pitches', booking.pitch_ids.length));
  return parts.join(' · ');
}

/** Every line the block would show with room for all of them, in the order
 *  they are dropped from the end. */
export function blockLines(
  booking: BoardBooking,
  extras: { earlier?: boolean; awaiting?: boolean; flagged?: boolean } = {},
): BlockLine[] {
  const kind = blockKind(booking);
  const detail = blockDetail(booking);
  const lines: BlockLine[] = [
    {
      key: 'name',
      text: bookingTitle(booking),
      variant: 'callout',
      tone: 'ink',
    },
    {
      key: 'detail',
      text: extras.earlier ? t('venueToday.calendar.earlierStart', { line: detail }) : detail,
      variant: 'caption',
      tone: KIND_LOOK[kind].tone,
    },
  ];
  const summary = bookingSummary(booking);
  if (summary) {
    lines.push({
      key: 'status',
      text: summary,
      variant: 'caption',
      tone: 'inkMuted',
      icon: kind === 'app' ? 'person.2.fill' : 'creditcard.fill',
    });
  }
  if (extras.awaiting)
    lines.push({
      key: 'awaiting',
      text: t('venueToday.move.awaiting'),
      variant: 'caption',
      tone: 'warning',
    });
  if (extras.flagged) {
    lines.push({
      key: 'conditions',
      text: t('venueToday.marks.conditions'),
      variant: 'caption',
      tone: 'warning',
    });
  }
  return lines;
}

/** The block's padding above and below its lines. */
export const BLOCK_PADDING = space.xs;
/** The gap between blocks, taken off each block's height. */
export const BLOCK_GAP = space.xs;

/** How many whole lines fit in a block of `height` points with text at
 *  `scale` (the app's slider times the phone's size, as the rows grow). The
 *  name always stays. */
export function linesThatFit(lines: BlockLine[], height: number, scale: number): number {
  let room = height - BLOCK_PADDING * 2;
  let count = 0;
  for (const line of lines) {
    const needs = typeSpec[line.variant].line * scale;
    if (count > 0 && needs > room + 0.5) break;
    room -= needs;
    count += 1;
  }
  return Math.max(1, count);
}
