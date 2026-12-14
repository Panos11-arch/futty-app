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
// Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
// section 3 (13 December): long-press a booking that hasn't started (app,
// walk-in or phone) and drag it to another half hour or pitch. The slot
// under the finger is asked of the server (booking_move_check) and drawn as
// free or refused, with the reason across the pitch names (over them, so
// nothing below moves); dropping opens the Move sheet. A combination keeps
// its pitches and changes only its time (my call; the Move sheet changes the
// combination). Screen readers use Move on the booking instead.
// Section 4: a drop on a pitch of another format opens the Move sheet too
// (the server picks the format). While a format change waits for the booker
// to pay (booking_format_moves), its booking says «Αναμονή πληρωμής» and
// its target half hours show as held, taking no tap.
import { useRef, useState, type ReactElement } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { EmptyState, Text } from '@/components/ui';
import { tapHaptic } from '@/components/ui/button';
import { hairline, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { dropTarget, heldOn, waitFor, type CheckAnswer, type FormatWait, type MoveTarget } from '@/lib/venue-move';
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
  /** Spec 13 (13 December): a booking dropped on another slot. Without it
   *  (or checkMove) nothing drags. */
  onMoveDrop?: (booking: BoardBooking, target: MoveTarget) => void;
  /** The server's answer for the slot under the finger; null when a newer
   *  question has been asked. */
  checkMove?: (booking: BoardBooking, target: MoveTarget) => Promise<CheckAnswer | null>;
  /** A drag started (true) or ended: the dashboard holds its scroll meanwhile. */
  onDragChange?: (dragging: boolean) => void;
  /** Format changes waiting for the booker to pay (spec 13 section 4). */
  waits?: FormatWait[];
};

/** How long a booking is held before it lifts. */
const LONG_PRESS_MS = 400;

type DragState = {
  booking: BoardBooking;
  originColumn: number;
  originRow: number;
  /** Rows the booking covers on the grid. */
  span: number;
  column: number;
  row: number;
  /** Null where it already is. */
  target: MoveTarget | null;
  /** Null while the server is asked. */
  answer: CheckAnswer | null;
};

type Drag = {
  start: (booking: BoardBooking, column: number, row: number, span: number) => void;
  move: (dx: number, dy: number) => void;
  end: (dropped: boolean) => void;
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

/** Kicked off already (Cyprus time): it can't move. */
function hasStarted(booking: BoardBooking, day: string, clock: CalendarClock): boolean {
  return day < clock.today || (day === clock.today && hhmm(booking.start_time) <= clock.now);
}

export function DayCalendar({ board, clock, onMoveDrop, checkMove, onDragChange, waits = [], ...handlers }: DayCalendarProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const { textScale, maxFontSizeMultiplier } = useTheme();
  const sizes = calendarSizes(fontScale, textScale, maxFontSizeMultiplier);
  const [drag, setDrag] = useState<DragState | null>(null);
  // The gesture's callbacks read the latest drag, not the one they were made with.
  const dragRef = useRef<DragState | null>(null);
  const put = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  const dragging: Drag | null =
    onMoveDrop && checkMove
      ? {
          start(booking, column, row, span) {
            put({ booking, originColumn: column, originRow: row, span, column, row, target: null, answer: null });
            onDragChange?.(true);
            tapHaptic();
          },
          move(dx, dy) {
            const was = dragRef.current;
            if (!was) return;
            const column = clamp(was.originColumn + Math.round(dx / sizes.column), 0, board.pitches.length - 1);
            const row = clamp(was.originRow + Math.round(dy / sizes.row), 0, SLOT_STARTS.length - 1);
            if (column === was.column && row === was.row) return;
            const target = dropTarget(board, was.booking, column, row);
            put({ ...was, column, row, target, answer: null });
            tapHaptic();
            if (!target) return;
            void checkMove(was.booking, target).then((answer) => {
              const now = dragRef.current;
              if (answer && now && now.target === target) put({ ...now, answer });
            });
          },
          end(dropped) {
            const was = dragRef.current;
            if (!was) return;
            put(null);
            onDragChange?.(false);
            if (dropped && was.target) onMoveDrop(was.booking, was.target);
          },
        }
      : null;

  if (board.pitches.length === 0) {
    return <EmptyState icon="sportscourt.fill" message={t('venueToday.calendar.noPitches')} />;
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollEnabled={drag === null}>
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
        {board.pitches.map((pitch, column) => (
          <PitchColumn
            key={pitch.id}
            board={board}
            clock={clock}
            pitch={pitch}
            column={column}
            sizes={sizes}
            drag={dragging}
            waits={waits}
            {...handlers}
          />
        ))}
        {drag ? <DragOverlay drag={drag} board={board} sizes={sizes} /> : null}
      </View>
    </ScrollView>
  );
}

/** While dragging: the slot under the finger, free (green), refused (red) or
 *  being checked (grey), with its time; and over the pitch names, what the
 *  server said. Nothing here takes a touch or changes the layout. */
function DragOverlay({ drag, board, sizes }: { drag: DragState; board: DayBoard; sizes: Sizes }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const pitchIds = drag.target?.pitchIds ?? [board.pitches[drag.column]?.id].filter((id): id is string => !!id);
  const background = !drag.target || !drag.answer ? colors.fill : drag.answer.status === 'ok' ? colors.brandSoft : colors.dangerLight;
  let status: string | null = null;
  if (drag.target && !drag.answer) status = t('venueToday.move.checking');
  else if (drag.answer?.status === 'ok') status = t('venueToday.move.free');
  else if (drag.answer) status = drag.answer.reason;
  const tone = drag.answer?.status === 'refused' ? 'danger' : drag.answer ? 'success' : 'inkMuted';
  return (
    <>
      {pitchIds.map((id) => {
        const column = board.pitches.findIndex((p) => p.id === id);
        if (column < 0) return null;
        return (
          <View
            key={id}
            testID={`drag-ghost-${id}`}
            pointerEvents="none"
            style={[
              styles.ghost,
              {
                backgroundColor: background,
                left: sizes.gutter + column * sizes.column + space.xs,
                width: sizes.column - space.xs * 2,
                top: sizes.row * HEADER_ROWS + drag.row * sizes.row + space.xs / 2,
                height: Math.max(1, drag.span) * sizes.row - space.xs,
              },
            ]}>
            <Text variant="callout" tabular>
              {SLOT_STARTS[drag.row]}
            </Text>
          </View>
        );
      })}
      {status ? (
        <View
          testID="drag-status"
          pointerEvents="none"
          accessibilityLiveRegion="polite"
          style={[styles.status, { left: sizes.gutter, minHeight: sizes.row * HEADER_ROWS, width: board.pitches.length * sizes.column }]}>
          <Text variant="callout" tone={tone}>
            {status}
          </Text>
        </View>
      ) : null}
    </>
  );
}

/** A booking that can be lifted: long-press, then drag. */
function DragHandle({
  booking,
  enabled,
  drag,
  column,
  row,
  span,
  children,
}: {
  booking: BoardBooking;
  enabled: boolean;
  drag: Drag | null;
  column: number;
  row: number;
  span: number;
  children: ReactElement;
}) {
  if (!enabled || !drag) return children;
  const gesture = Gesture.Pan()
    .runOnJS(true)
    .withTestId(`drag-${booking.id}`)
    .activateAfterLongPress(LONG_PRESS_MS)
    .onStart(() => drag.start(booking, column, row, span))
    .onUpdate((e) => drag.move(e.translationX, e.translationY))
    .onEnd(() => drag.end(true))
    .onFinalize(() => drag.end(false));
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}

type Handlers = Omit<DayCalendarProps, 'board' | 'clock' | 'onMoveDrop' | 'checkMove' | 'onDragChange' | 'waits'>;

/** "Walk-in · 18:00–19:00": a booking's first line on the calendar. */
function bookingLine(booking: BoardBooking): string {
  return `${kindLabel(booking)} · ${hhmm(booking.start_time)}–${hhmm(booking.end_time)}`;
}

function PitchColumn({
  board,
  clock,
  pitch,
  column,
  sizes,
  drag,
  waits,
  onOpenBooking,
  ...cellHandlers
}: {
  board: DayBoard;
  clock: CalendarClock;
  pitch: BoardPitch;
  column: number;
  sizes: Sizes;
  drag: Drag | null;
  waits: FormatWait[];
} & Handlers) {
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
            held={heldOn(waits, board, pitch.id, cell.start) !== null}
            height={sizes.row}
            {...cellHandlers}
          />
        ))}
        {bookings.map(({ booking, row, span, flagged, earlier }) => (
          <DragHandle
            key={booking.id}
            booking={booking}
            enabled={!hasStarted(booking, board.day, clock)}
            drag={drag}
            column={column}
            row={row}
            span={span}>
            <Pressable
              testID={`booking-${booking.id}`}
              accessibilityRole="button"
              accessibilityLabel={[
                kindLabel(booking),
                bookingTitle(booking),
                t('venueToday.calendar.timeRangeLabel', { start: hhmm(booking.start_time), end: hhmm(booking.end_time) }),
                bookingSummary(booking),
                flagged ? t('venueToday.calendar.conditionsLabel') : '',
                waitFor(waits, booking.id) ? t('venueToday.move.awaiting') : '',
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
              {waitFor(waits, booking.id) ? (
                <Text variant="caption" tone="warning" numberOfLines={1}>
                  {t('venueToday.move.awaiting')}
                </Text>
              ) : null}
            </Pressable>
          </DragHandle>
        ))}
      </View>
    </View>
  );
}

function Cell({
  pitch,
  cell,
  past,
  held,
  height,
  onAddAt,
  onFlagAt,
  onBlockAt,
}: {
  pitch: BoardPitch;
  cell: CalendarCell;
  past: boolean;
  /** Held for a format change waiting for the booker to pay. */
  held: boolean;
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
  if (held) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={t('venueToday.move.heldLabel', where)}
        style={[style, styles.blocked]}>
        <Text variant="caption" tone="danger">
          {t('venueToday.move.held')}
        </Text>
      </View>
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
  // Dragging: the slot under the finger, and what the server said, over the pitch names.
  ghost: {
    position: 'absolute',
    borderRadius: radius.card,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  status: {
    position: 'absolute',
    top: 0,
    justifyContent: 'center',
    paddingHorizontal: space.sm,
    backgroundColor: colors.surface,
  },
}));
