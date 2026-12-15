// A booking's block on the day calendar (iPhone retest, 14 December, with
// venue-calendar-mockup.png; spec 15 "Venue dashboard"): coloured by kind
// with the theme's soft role colours (app greenSoft, walk-in warningLight,
// phone infoLight) and whole lines only. Line 1 the name (always kept),
// line 2 the time, then the format and the pitches («11:30–12:30 · 5x5 ·
// 2 γήπεδα»), line 3 the status (players or payment) with a small icon; then
// «Αναμονή πληρωμής» and the conditions line when they apply. Each line is
// one line with an ellipsis, except line 2: its time is never cut (Dimitris's
// review of PR 535, the retest's B5). Where line 2 has no room the pitch count
// goes first, then the format; a time that still doesn't fit wraps to two
// lines. When the block is too short the last lines go first, so a line is
// never cut in half. Every count and amount is the server's
// (bookingSummary), only formatted.
// Bug hunt 15 December (venue 1): Android's Inter is wider than the guess,
// so «13:30–14:30 · 5x5» wrapped at «·». The guess now keeps a 5% margin,
// and line 2 carries every way it can be written (options) for the calendar
// to measure on the phone and keep the longest that takes one line.
import type { IconSymbolName, StatusTone, TextTone } from '@/components/ui';
import type { ColorName } from '@/constants/futty-theme';
import { space, typeSpec } from '@/constants/futty-theme';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { formatSize, gameFormatLabel } from '@/lib/i18n/game-format';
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
  /** How many lines it takes (line 2 can wrap); 1 when absent. */
  lines?: number;
  /** Never cut: wraps instead of an ellipsis (line 2's time). */
  wrap?: boolean;
  /** Line 2: every way it can be written, shortest first (the time, then
   *  with the format, then the pitches), for the phone to measure. */
  options?: string[];
};

/** A format on a block: «5x5», «7x7» in every language (English «5-a-side»
 *  is too wide for a pitch column; the sheet and everything else keep it).
 *  A format with no size shows as the app names it. */
export function blockFormat(format: string): string {
  const size = formatSize(format);
  return size ? `${size}x${size}` : gameFormatLabel(format);
}

/** Line 2's parts in the order they are kept: the time, the format, and
 *  «2 γήπεδα» when the booking spans more than one pitch. */
export function detailParts(booking: BoardBooking): string[] {
  const parts = [`${hhmm(booking.start_time)}–${hhmm(booking.end_time)}`];
  if (booking.format) parts.push(blockFormat(booking.format));
  if (booking.pitch_ids.length > 1) parts.push(tCount('venueToday.calendar.pitches', booking.pitch_ids.length));
  return parts;
}

/** «11:30–12:30 · 5x5 · 2 γήπεδα»: every part, with room for all of them. */
export function blockDetail(booking: BoardBooking): string {
  return detailParts(booking).join(' · ');
}

const DIGIT = /\p{Nd}/u;
const NARROW = /[\s:;.,·'’()\-|/]/;
const UPPER = /\p{Lu}/u;

/** What the guess is widened by, for fonts wider than it (Android's Inter). */
const MARGIN = 1.05;

/** A text's width on one line at `fontSize`, estimated on the generous side
 *  (tabular figures are the widest glyphs on the line). */
export function estimateWidth(text: string, fontSize: number): number {
  let em = 0;
  for (const ch of text) em += DIGIT.test(ch) ? 0.62 : NARROW.test(ch) ? 0.3 : UPPER.test(ch) ? 0.72 : 0.6;
  return em * fontSize;
}

/** The width a block's text has in a pitch column of `column` points. */
export function blockTextWidth(column: number): number {
  return column - BLOCK_INSET * 2 - BLOCK_SIDE_PADDING * 2;
}

/** Line 2 for a block whose text is `width` points wide at text `scale`: as
 *  many parts as fit on one line, the time always; and the lines it takes
 *  when even the time alone doesn't fit. */
export function fitDetail(parts: string[], width: number, scale: number, wrapIn: (line: string) => string = (l) => l) {
  const size = typeSpec.caption.size * scale;
  const wide = (text: string) => estimateWidth(text, size) * MARGIN;
  let kept = 1;
  while (kept < parts.length && wide(wrapIn(parts.slice(0, kept + 1).join(' · '))) <= width) kept += 1;
  const text = wrapIn(parts.slice(0, kept).join(' · '));
  return { text, lines: Math.max(1, Math.ceil(wide(text) / Math.max(1, width))) };
}

/** Line 2 every way it can be written, shortest first. */
export function detailOptions(parts: string[], wrapIn: (line: string) => string = (l) => l): string[] {
  return parts.map((_, i) => wrapIn(parts.slice(0, i + 1).join(' · ')));
}

/** Every line the block would show with room for all of them, in the order
 *  they are dropped from the end. */
export function blockLines(
  booking: BoardBooking,
  extras: { earlier?: boolean; awaiting?: boolean; flagged?: boolean } = {},
  room: { width: number; scale: number } = { width: Number.POSITIVE_INFINITY, scale: 1 },
): BlockLine[] {
  const kind = blockKind(booking);
  const wrapIn = (line: string) => (extras.earlier ? t('venueToday.calendar.earlierStart', { line }) : line);
  const parts = detailParts(booking);
  const detail = fitDetail(parts, room.width, room.scale, wrapIn);
  const lines: BlockLine[] = [
    {
      key: 'name',
      text: bookingTitle(booking),
      variant: 'callout',
      tone: 'ink',
    },
    {
      key: 'detail',
      text: detail.text,
      variant: 'caption',
      tone: KIND_LOOK[kind].tone,
      lines: detail.lines,
      wrap: true,
      options: detailOptions(parts, wrapIn),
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
/** The block's inset from its column's sides, and its text's side padding. */
export const BLOCK_INSET = space.xs;
export const BLOCK_SIDE_PADDING = space.md;

/** How many whole lines fit in a block of `height` points with text at
 *  `scale` (the app's slider times the phone's size, as the rows grow). The
 *  name always stays. */
export function linesThatFit(lines: BlockLine[], height: number, scale: number): number {
  let room = height - BLOCK_PADDING * 2;
  let count = 0;
  for (const line of lines) {
    const needs = typeSpec[line.variant].line * scale * (line.lines ?? 1);
    if (count > 0 && needs > room + 0.5) break;
    room -= needs;
    count += 1;
  }
  return Math.max(1, count);
}
