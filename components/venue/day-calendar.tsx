// The venue dashboard's day calendar per pitch (spec 05 section 12, item 1;
// spec 15 "Venue dashboard"): one column per pitch, one row per half hour,
// with every booking, walk-in, block and condition flag from
// venue_day_board. Tap a booking to open it; tap a free slot to add a
// walk-in or phone booking there; tap a flagged slot to flag from that pitch
// and half hour; tap a blocked slot to remove that block. A slot that has
// passed (Cyprus time), or that no game could start in and end by midnight,
// takes no tap. Rows grow with the text size (the phone's and the app's
// slider). Amounts are the server's, only formatted. R5b (Futty Redesign 2):
// bookings are rounded pill blocks on the info light colour, blocked slots
// the danger light colour, flagged ones the warning light colour; a pitch's
// name wraps in its header instead of being cut.
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';

import { EmptyState, Text } from '@/components/ui';
import { hairline, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import {
  bookingSummary,
  bookingTitle,
  canStartGame,
  hhmm,
  kindLabel,
  pitchColumn,
  slotIsPast,
  SLOT_STARTS,
  type BoardBlock,
  type BoardBooking,
  type BoardPitch,
  type CalendarCell,
  type DayBoard,
} from '@/lib/venue-today';

/** A half hour at the default text size: a 44-point touch target. */
const ROW = 44;
const COLUMN = 148;
const GUTTER = 52;

/** Row height, column and gutter widths for the text size, so large text
 *  makes rows taller instead of clipping. `appScale` is the app's own
 *  multiplier (the slider); the phone's is capped as Text caps it. */
export function calendarSizes(fontScale: number, appScale = 1, maxPhone = Number.POSITIVE_INFINITY) {
  const scale = Math.max(1, appScale * Math.min(Math.max(1, fontScale), maxPhone));
  return { row: Math.ceil(ROW * scale), column: Math.ceil(COLUMN * scale), gutter: Math.ceil(GUTTER * scale) };
}

/** The pitch names' header: two rows high, so a long name wraps whole. */
const HEADER_ROWS = 2;

type Sizes = ReturnType<typeof calendarSizes>;

/** Today's date and the time now, both in Cyprus. */
export type CalendarClock = { today: string; now: string };

export type DayCalendarProps = {
  board: DayBoard;
  clock: CalendarClock;
  onOpenBooking: (booking: BoardBooking) => void;
  onAddAt: (pitch: BoardPitch, start: string) => void;
  /** A flagged free slot: open Flag for that pitch and half hour. */
  onFlagAt: (pitch: BoardPitch, start: string) => void;
  /** A blocked slot: offer to remove that block. */
  onBlockAt: (block: BoardBlock) => void;
};

export function DayCalendar({ board, clock, ...handlers }: DayCalendarProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const { textScale, maxFontSizeMultiplier } = useTheme();
  const sizes = calendarSizes(fontScale, textScale, maxFontSizeMultiplier);
  if (board.pitches.length === 0) {
    return <EmptyState icon="sportscourt.fill" message={t('venueToday.calendar.noPitches')} />;
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={styles.grid}>
        <View style={{ width: sizes.gutter }}>
          <View style={[styles.header, { height: sizes.row * HEADER_ROWS }]} />
          {SLOT_STARTS.map((start) => (
            <View key={start} style={{ height: sizes.row }}>
              {start.endsWith(':00') ? (
                <Text variant="caption" tone="inkMuted" tabular>
                  {start}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
        {board.pitches.map((pitch) => (
          <PitchColumn key={pitch.id} board={board} clock={clock} pitch={pitch} sizes={sizes} {...handlers} />
        ))}
      </View>
    </ScrollView>
  );
}

type Handlers = Omit<DayCalendarProps, 'board' | 'clock'>;

/** "Walk-in · 18:00–19:00": a booking's first line on the calendar. */
function bookingLine(booking: BoardBooking): string {
  return `${kindLabel(booking)} · ${hhmm(booking.start_time)}–${hhmm(booking.end_time)}`;
}

function PitchColumn({
  board,
  clock,
  pitch,
  sizes,
  onOpenBooking,
  ...cellHandlers
}: { board: DayBoard; clock: CalendarClock; pitch: BoardPitch; sizes: Sizes } & Handlers) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { bookings, cells } = pitchColumn(board, pitch.id);
  return (
    <View style={[styles.column, { width: sizes.column }]}>
      <View testID={`pitch-header-${pitch.id}`} style={[styles.header, { height: sizes.row * HEADER_ROWS }]}>
        <Text variant="callout">{pitch.name}</Text>
        {!pitch.is_open ? (
          <Text variant="caption" tone="inkMuted">
            {t('venueToday.calendar.closed')}
          </Text>
        ) : null}
      </View>
      <View>
        {cells.map((cell) => (
          <Cell
            key={cell.start}
            pitch={pitch}
            cell={cell}
            past={slotIsPast(cell.start, board.day, clock.today, clock.now)}
            height={sizes.row}
            {...cellHandlers}
          />
        ))}
        {bookings.map(({ booking, row, span, flagged, earlier }) => (
          <Pressable
            key={booking.id}
            testID={`booking-${booking.id}`}
            accessibilityRole="button"
            accessibilityLabel={[
              kindLabel(booking),
              bookingTitle(booking),
              t('venueToday.calendar.timeRangeLabel', { start: hhmm(booking.start_time), end: hhmm(booking.end_time) }),
              bookingSummary(booking),
              flagged ? t('venueToday.calendar.conditionsLabel') : '',
            ]
              .filter(Boolean)
              .join(', ')}
            onPress={() => onOpenBooking(booking)}
            style={({ pressed }) => [
              styles.booking,
              { top: row * sizes.row + space.xs / 2, height: span * sizes.row - space.xs },
              pressed && styles.pressed,
            ]}>
            <Text variant="caption" tone="inkMuted" numberOfLines={1}>
              {earlier
                ? t('venueToday.calendar.earlierStart', { line: bookingLine(booking) })
                : bookingLine(booking)}
            </Text>
            <Text variant="callout" numberOfLines={1}>
              {bookingTitle(booking)}
            </Text>
            {bookingSummary(booking) ? (
              <Text variant="caption" tone="inkMuted" tabular numberOfLines={span > 1 ? 2 : 1}>
                {bookingSummary(booking)}
              </Text>
            ) : null}
            {flagged ? (
              <Text variant="caption" tone="warning" numberOfLines={1}>
                {t('venueToday.marks.conditions')}
              </Text>
            ) : null}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Cell({
  pitch,
  cell,
  past,
  height,
  onAddAt,
  onFlagAt,
  onBlockAt,
}: {
  pitch: BoardPitch;
  cell: CalendarCell;
  past: boolean;
  height: number;
} & Omit<Handlers, 'onOpenBooking'>) {
  const styles = useStyles();
  const { t } = useTranslation();
  const testID = `cell-${pitch.id}-${cell.start}`;
  const style = [styles.cell, { height }];
  if (!cell.free) return <View testID={testID} style={style} />;
  const where = { pitch: pitch.name, time: cell.start };
  if (past) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={t('venueToday.calendar.pastLabel', where)}
        style={[style, styles.past, cell.blocked && styles.blocked]}
      />
    );
  }
  if (cell.blocked) {
    const block = cell.blocked;
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={t(
          cell.flagged ? 'venueToday.calendar.blockedFlaggedLabel' : 'venueToday.calendar.blockedLabel',
          where,
        )}
        onPress={() => onBlockAt(block)}
        style={({ pressed }) => [style, styles.blocked, pressed && styles.cellPressed]}>
        <Text variant="caption" tone="danger">
          {t('venueToday.calendar.blocked')}
        </Text>
      </Pressable>
    );
  }
  if (!pitch.is_open) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={t(
          cell.flagged ? 'venueToday.calendar.closedFlaggedLabel' : 'venueToday.calendar.closedLabel',
          where,
        )}
        style={[style, styles.past]}
      />
    );
  }
  if (!canStartGame(cell.start)) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={t('venueToday.calendar.tooLateLabel', where)}
        style={style}
      />
    );
  }
  if (cell.flagged) {
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={t('venueToday.calendar.freeFlaggedLabel', where)}
        onPress={() => onFlagAt(pitch, cell.start)}
        style={({ pressed }) => [style, styles.flagged, pressed && styles.cellPressed]}>
        <Text variant="caption" tone="warning">
          {t('venueToday.calendar.flagged')}
        </Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={t('venueToday.calendar.freeLabel', where)}
      onPress={() => onAddAt(pitch, cell.start)}
      style={({ pressed }) => [style, pressed && styles.cellPressed]}
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  grid: { flexDirection: 'row' },
  header: { justifyContent: 'center', paddingHorizontal: space.sm },
  column: { borderLeftWidth: hairline, borderLeftColor: colors.border },
  cell: {
    borderTopWidth: hairline,
    borderTopColor: colors.border,
    paddingHorizontal: space.sm,
    justifyContent: 'center',
  },
  cellPressed: { backgroundColor: colors.brandSoft },
  past: { backgroundColor: colors.fill },
  blocked: { backgroundColor: colors.dangerLight },
  flagged: { backgroundColor: colors.warningLight },
  // A booking: a rounded pill block on the info light colour.
  booking: {
    position: 'absolute',
    left: space.xs,
    right: space.xs,
    backgroundColor: colors.infoLight,
    borderRadius: radius.card,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.8 },
}));
