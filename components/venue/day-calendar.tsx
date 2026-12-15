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
// Android retest, 14 December (B6 at 200%): the times stay put and only the
// pitch columns scroll sideways, each at least its 100% width and never
// wider than what shows, so one whole pitch always fits. While dragging, a
// finger held at the left or right edge turns one pitch that way, so a
// booking reaches a pitch scrolled off screen. The pitch under the finger
// is the one the finger is over, wherever the columns are scrolled to.
// iPhone retest, 14 December (venue-calendar-mockup.png): each block takes
// its kind's soft colour (app greenSoft, walk-in warningLight, phone
// infoLight; a legend row of three chips over the grid) and shows whole
// lines only (components/venue/calendar-block.ts). Line 2's time is never
// cut. Bug hunt 15 December (venue 1): the phone measures every way of
// writing line 2 first (hidden copies, the block's text width); line 2 is
// the longest that takes one line, else the time with as many lines as it
// takes, and the block plans its lines with that, so no line below is cut
// in half. Line 2 holds its place unseen until measured, so it never jumps.
// Bug hunt 15 December (venue 5): on Android the pan's translation starts
// only when the booking lifts, after the hold, so what the finger moved
// during the hold was lost and a drop landed a half hour late at 100%. The
// drag now reads where the finger is (its place in the block when it
// touched and when it lifted, then on the screen): the block keeps where it
// was grabbed, and lands where its top is. The ghost takes the booking's
// own colour (a refused slot the danger colour) and shows its name.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type TextLayoutEventData,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { EmptyState, IconSymbol, StatusPill, Text, useToneColour } from '@/components/ui';
import { tapHaptic } from '@/components/ui/button';
import {
  BLOCK_GAP,
  BLOCK_INSET,
  BLOCK_PADDING,
  BLOCK_SIDE_PADDING,
  blockKind,
  blockLines,
  blockTextWidth,
  KIND_LOOK,
  LEGEND,
  linesThatFit,
  type BlockLine,
} from '@/components/venue/calendar-block';
import { hairline, radius, space, typeSpec } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { dropRow, dropTarget, heldOn, waitFor, type CheckAnswer, type FormatWait, type MoveTarget } from '@/lib/venue-move';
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
  type PlacedBooking,
} from '@/lib/venue-today';

/** A half hour at the default text size: a 44-point touch target. */
const ROW = 44;
const COLUMN = 148;
const GUTTER = 52;

/** Row height, column and gutter widths for the text size, so large text
 *  makes rows taller instead of clipping. `appScale` is the app's own
 *  multiplier (the slider); the phone's is capped as Text caps it.
 *  `visible`: the width the pitch columns get on screen. A column is never
 *  wider than that (one whole pitch always fits) and never narrower than at
 *  100% (retest 14 December). */
export function calendarSizes(fontScale: number, appScale = 1, maxPhone = Number.POSITIVE_INFINITY, visible = Number.POSITIVE_INFINITY) {
  const scale = Math.max(1, appScale * Math.min(Math.max(1, fontScale), maxPhone));
  const column = Math.max(COLUMN, Math.min(Math.ceil(COLUMN * scale), Math.floor(visible)));
  return { row: Math.ceil(ROW * scale), column, gutter: Math.ceil(GUTTER * scale), scale };
}

/** While dragging: how close to the left or right edge of what shows the
 *  finger turns one pitch, and how long it is held there first (my call). */
const EDGE = 44;
const EDGE_MS = 600;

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

/** Where the finger is: in the booking (x, y) and on the screen. */
export type FingerAt = { x: number; y: number; absoluteX: number; absoluteY: number };

type DragState = {
  booking: BoardBooking;
  originColumn: number;
  originRow: number;
  /** Where the finger was when the booking lifted, from the left of what shows. */
  fingerX: number;
  /** The finger's place on the screen when the booking lifted. */
  liftX: number;
  liftY: number;
  /** How far down the finger moved during the hold, before the lift. */
  heldY: number;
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
  /** at: the finger when the booking lifts; touched: where it went down in
   *  the booking (null when not known: then it didn't move during the hold). */
  start: (booking: BoardBooking, column: number, row: number, span: number, at: FingerAt, touched: { y: number } | null) => void;
  /** The finger's place on the screen. */
  move: (absoluteX: number, absoluteY: number) => void;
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
  const { fontScale, width } = useWindowDimensions();
  const { textScale, maxFontSizeMultiplier } = useTheme();
  // What shows of the pitch columns; until laid out, the window less the times.
  const [visible, setVisible] = useState<number | null>(null);
  const gutter = calendarSizes(fontScale, textScale, maxFontSizeMultiplier).gutter;
  const shown = visible ?? Math.max(0, width - gutter);
  const sizes = calendarSizes(fontScale, textScale, maxFontSizeMultiplier, shown);
  const maxScroll = Math.max(0, board.pitches.length * sizes.column - shown);
  const [drag, setDrag] = useState<DragState | null>(null);
  // The gesture's callbacks read the latest drag, not the one they were made with.
  const dragRef = useRef<DragState | null>(null);
  const put = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };
  const scroller = useRef<ScrollView>(null);
  const scrollX = useRef(0);
  // The finger's last place on the screen; the edge timer while it is held
  // at an edge; the latest drag handlers, for that timer.
  const last = useRef({ x: 0, y: 0 });
  const edgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<Drag | null>(null);
  const stopEdge = () => {
    if (edgeTimer.current) clearTimeout(edgeTimer.current);
    edgeTimer.current = null;
  };
  useEffect(() => stopEdge, []);

  const dragging: Drag | null =
    onMoveDrop && checkMove
      ? {
          start(booking, column, row, span, at, touched) {
            last.current = { x: at.absoluteX, y: at.absoluteY };
            const fingerX = column * sizes.column + space.xs + at.x - scrollX.current;
            const heldY = touched ? at.y - touched.y : 0;
            put({
              booking,
              originColumn: column,
              originRow: row,
              fingerX,
              liftX: at.absoluteX,
              liftY: at.absoluteY,
              heldY,
              span,
              column,
              row,
              target: null,
              answer: null,
            });
            onDragChange?.(true);
            tapHaptic();
          },
          move(absoluteX, absoluteY) {
            last.current = { x: absoluteX, y: absoluteY };
            const was = dragRef.current;
            if (!was) return;
            // The finger, from the left of what shows; the pitch it is over.
            // The page doesn't scroll while dragging, so the screen is the grid.
            const finger = was.fingerX + absoluteX - was.liftX;
            const column = clamp(Math.floor((finger + scrollX.current) / sizes.column), 0, board.pitches.length - 1);
            const row = dropRow(was.originRow, sizes.row, was.heldY + absoluteY - was.liftY, SLOT_STARTS.length - 1);
            // Held at an edge with more pitches that way: turn one pitch.
            const step = finger > shown - EDGE && scrollX.current < maxScroll ? 1 : finger < EDGE && scrollX.current > 0 ? -1 : 0;
            if (step === 0) stopEdge();
            else if (!edgeTimer.current) {
              edgeTimer.current = setTimeout(() => {
                edgeTimer.current = null;
                if (!dragRef.current) return;
                const x = clamp(scrollX.current + step * sizes.column, 0, maxScroll);
                scrollX.current = x;
                scroller.current?.scrollTo?.({ x, animated: false });
                latest.current?.move(last.current.x, last.current.y);
              }, EDGE_MS);
            }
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
            stopEdge();
            const was = dragRef.current;
            if (!was) return;
            put(null);
            onDragChange?.(false);
            if (dropped && was.target) onMoveDrop(was.booking, was.target);
          },
        }
      : null;
  latest.current = dragging;

  if (board.pitches.length === 0) {
    return <EmptyState icon="sportscourt.fill" message={t('venueToday.calendar.noPitches')} />;
  }
  return (
    <View style={styles.calendar}>
      <View testID="calendar-legend" accessible accessibilityLabel={t('venueToday.calendar.legendLabel')} style={styles.legend}>
        {LEGEND.map(({ kind, label }) => (
          <StatusPill key={kind} testID={`legend-${kind}`} size="sm" tone={KIND_LOOK[kind].chip} label={label()} />
        ))}
      </View>
      <View style={styles.grid}>
        <View testID="calendar-times" style={{ width: sizes.gutter }}>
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
        <ScrollView
          ref={scroller}
          testID="calendar-scroll"
          horizontal
          style={styles.pitches}
          showsHorizontalScrollIndicator={false}
          scrollEnabled={drag === null}
          snapToInterval={sizes.column}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={(e) => {
            scrollX.current = e.nativeEvent.contentOffset.x;
          }}
          onLayout={(e: LayoutChangeEvent) => setVisible(e.nativeEvent.layout.width)}>
          <View style={styles.grid}>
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
            {drag ? <DragGhosts drag={drag} board={board} sizes={sizes} /> : null}
          </View>
        </ScrollView>
        {drag ? <DragStatus drag={drag} sizes={sizes} /> : null}
      </View>
    </View>
  );
}

/** While dragging, over the pitch names that show (wherever the columns are
 *  scrolled to): what the server said about the slot under the finger.
 *  Nothing here takes a touch or changes the layout. */
function DragStatus({ drag, sizes }: { drag: DragState; sizes: Sizes }) {
  const styles = useStyles();
  const { t } = useTranslation();
  let status: string | null = null;
  if (drag.target && !drag.answer) status = t('venueToday.move.checking');
  else if (drag.answer?.status === 'ok') status = t('venueToday.move.free');
  else if (drag.answer) status = drag.answer.reason;
  const tone = drag.answer?.status === 'refused' ? 'danger' : drag.answer ? 'success' : 'inkMuted';
  if (!status) return null;
  return (
    <View
      testID="drag-status"
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.status, { left: sizes.gutter, minHeight: sizes.row * HEADER_ROWS }]}>
      <Text variant="callout" tone={tone}>
        {status}
      </Text>
    </View>
  );
}

/** While dragging: the booking where it would land, on its own colour (a
 *  walk-in yellow, a phone booking blue, an app booking green; bug hunt 15
 *  December), or the danger colour where the server refused it; its name
 *  and the time it would start. Nothing here takes a touch. */
function DragGhosts({ drag, board, sizes }: { drag: DragState; board: DayBoard; sizes: Sizes }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const pitchIds = drag.target?.pitchIds ?? [board.pitches[drag.column]?.id].filter((id): id is string => !!id);
  const refused = drag.target !== null && drag.answer?.status === 'refused';
  const background = refused ? colors.dangerLight : colors[KIND_LOOK[blockKind(drag.booking)].fill];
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
                left: column * sizes.column + space.xs,
                width: sizes.column - space.xs * 2,
                top: sizes.row * HEADER_ROWS + drag.row * sizes.row + space.xs / 2,
                height: Math.max(1, drag.span) * sizes.row - space.xs,
              },
            ]}>
            <Text variant="callout" numberOfLines={1}>
              {bookingTitle(drag.booking)}
            </Text>
            <Text variant="caption" tone={KIND_LOOK[blockKind(drag.booking)].tone} tabular>
              {SLOT_STARTS[drag.row]}
            </Text>
          </View>
        );
      })}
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
  // Where the finger went down in the booking, before the hold ends.
  const touched = useRef<{ y: number } | null>(null);
  if (!enabled || !drag) return children;
  const gesture = Gesture.Pan()
    .runOnJS(true)
    .withTestId(`drag-${booking.id}`)
    .activateAfterLongPress(LONG_PRESS_MS)
    .onBegin((e) => {
      touched.current = { y: e.y };
    })
    .onStart((e) => drag.start(booking, column, row, span, e, touched.current))
    .onUpdate((e) => drag.move(e.absoluteX, e.absoluteY))
    .onEnd(() => drag.end(true))
    .onFinalize(() => drag.end(false));
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}

type Handlers = Omit<DayCalendarProps, 'board' | 'clock' | 'onMoveDrop' | 'checkMove' | 'onDragChange' | 'waits'>;

/** One whole line of a block: one line with an ellipsis, never wrapped
 *  (line 2 wraps instead). `unseen`: holds its place, not yet shown. */
function BlockText({ line, unseen = false }: { line: BlockLine; unseen?: boolean }) {
  const styles = useStyles();
  const ink = useToneColour(line.tone);
  const text = (
    <Text
      testID={`block-line-${line.key}`}
      variant={line.variant}
      tone={line.tone}
      numberOfLines={line.wrap ? undefined : 1}
      tabular={line.key !== 'name'}
      style={[styles.lineText, unseen && styles.unseen]}>
      {line.text}
    </Text>
  );
  if (!line.icon) return text;
  return (
    <View style={styles.iconLine}>
      <IconSymbol name={line.icon} size={typeSpec.caption.size} color={ink} />
      {text}
    </View>
  );
}

/** Line 2 as the phone measured it: the longest way that takes one line,
 *  else the shortest (the time) with the lines it takes. Null until every
 *  way is measured. */
export function measuredDetail(options: string[], measured: Record<string, number>): { text: string; lines: number } | null {
  if (options.length === 0 || options.some((o) => measured[o] === undefined)) return null;
  const one = [...options].reverse().find((o) => measured[o] === 1);
  return one ? { text: one, lines: 1 } : { text: options[0], lines: measured[options[0]] };
}

/** A block's lines: as many whole ones as fit its height, line 2 as the
 *  phone measured it, dropping the last lines first. */
function BlockBody({ lines, height, scale, measured }: { lines: BlockLine[]; height: number; scale: number; measured: Record<string, number> }) {
  const options = lines.find((line) => line.key === 'detail')?.options ?? [];
  const chosen = measuredDetail(options, measured);
  const planned = lines.map((line) => (line.key === 'detail' && chosen ? { ...line, ...chosen } : line));
  const fit = linesThatFit(planned, height, scale);
  return (
    <>
      {planned.slice(0, fit).map((line) => (
        <BlockText key={line.key} line={line} unseen={line.key === 'detail' && options.length > 0 && !chosen} />
      ))}
    </>
  );
}

/** Line 2's hidden copies, each way to write it, laid out at the block's
 *  text width beside the block (never inside it: never read out, never
 *  touched, never part of its text). */
function DetailMeasure({ line, top, onMeasured }: { line: BlockLine; top: number; onMeasured: (text: string, lines: number) => void }) {
  const styles = useStyles();
  return (
    <View
      testID="line-measure"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.measure, { top }]}>
      {(line.options ?? []).map((option, i) => (
        <Text
          key={option}
          testID={`line-measure-${i}`}
          variant={line.variant}
          tabular
          onTextLayout={(e: NativeSyntheticEvent<TextLayoutEventData>) => onMeasured(option, e.nativeEvent.lines.length)}
          style={styles.measureText}>
          {option}
        </Text>
      ))}
    </View>
  );
}

/** One booking on its pitch: its block, and line 2's hidden copies. */
function BookingBlock({
  placed,
  lines,
  sizes,
  label,
  draggable,
  drag,
  column,
  onPress,
}: {
  placed: PlacedBooking;
  lines: BlockLine[];
  sizes: Sizes;
  label: string;
  draggable: boolean;
  drag: Drag | null;
  column: number;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [measured, setMeasured] = useState<Record<string, number>>({});
  const { booking, row, span } = placed;
  const height = span * sizes.row - BLOCK_GAP;
  const top = row * sizes.row + BLOCK_GAP / 2;
  const detail = lines.find((line) => line.key === 'detail');
  return (
    <>
      <DragHandle booking={booking} enabled={draggable} drag={drag} column={column} row={row} span={span}>
        <Pressable
          testID={`booking-${booking.id}`}
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onPress}
          style={({ pressed }) => [
            styles.booking,
            { top, height, backgroundColor: colors[KIND_LOOK[blockKind(booking)].fill] },
            pressed && styles.pressed,
          ]}>
          {/* Retest 14 December: whole lines only; the last ones go first. */}
          <BlockBody lines={lines} height={height} scale={sizes.scale} measured={measured} />
        </Pressable>
      </DragHandle>
      {detail?.options ? (
        <DetailMeasure
          line={detail}
          top={top}
          onMeasured={(text, count) => setMeasured((was) => (was[text] === count ? was : { ...was, [text]: count }))}
        />
      ) : null}
    </>
  );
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
    <View testID={`pitch-column-${pitch.id}`} style={[styles.column, { width: sizes.column }]}>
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
        {bookings.map((placed) => {
          const { booking, flagged, earlier } = placed;
          const lines = blockLines(
            booking,
            { earlier, flagged, awaiting: !!waitFor(waits, booking.id) },
            { width: blockTextWidth(sizes.column), scale: sizes.scale },
          );
          return (
            <BookingBlock
              // A new width or text size measures line 2 again.
              key={`${booking.id}-${sizes.column}-${sizes.scale}`}
              placed={placed}
              lines={lines}
              sizes={sizes}
              draggable={!hasStarted(booking, board.day, clock)}
              drag={drag}
              column={column}
              onPress={() => onOpenBooking(booking)}
              label={[
                  kindLabel(booking),
                  bookingTitle(booking),
                  t('venueToday.calendar.timeRangeLabel', { start: hhmm(booking.start_time), end: hhmm(booking.end_time) }),
                  bookingSummary(booking),
                  flagged ? t('venueToday.calendar.conditionsLabel') : '',
                  waitFor(waits, booking.id) ? t('venueToday.move.awaiting') : '',
                ]
                  .filter(Boolean)
                  .join(', ')}
            />
          );
        })}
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
  calendar: { gap: space.sm },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.sm },
  grid: { flexDirection: 'row' },
  pitches: { flex: 1 },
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
  // A booking: a rounded block on its kind's soft colour (set per block).
  booking: {
    position: 'absolute',
    left: BLOCK_INSET,
    right: BLOCK_INSET,
    borderRadius: radius.card,
    paddingHorizontal: BLOCK_SIDE_PADDING,
    paddingVertical: BLOCK_PADDING,
    overflow: 'hidden',
  },
  lineText: { flexShrink: 1 },
  unseen: { opacity: 0 },
  // Line 2's hidden copies: at the block's text width, never seen.
  measure: { position: 'absolute', left: BLOCK_INSET + BLOCK_SIDE_PADDING, right: BLOCK_INSET + BLOCK_SIDE_PADDING, opacity: 0 },
  measureText: { position: 'absolute', top: 0, left: 0, right: 0 },
  iconLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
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
    right: 0,
    justifyContent: 'center',
    paddingHorizontal: space.sm,
    backgroundColor: colors.surface,
  },
}));
