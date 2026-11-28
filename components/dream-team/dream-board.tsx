// S21: the dream team on a green top-down pitch, goalkeeper at the top and
// rows by formation (SofaScore's "Create your team", in Futty's colours),
// with the bench below. Editing: tap a spot, or drag a filled spot onto
// another spot (pitch or bench) to swap them.
import { useMemo, useRef, useState } from 'react';
import { Animated, type LayoutChangeEvent, PanResponder, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { radius, space } from '@/constants/futty-theme';
import { BENCH_SLOTS, type DreamFormat, type Lineup, type Position, slotRows } from '@/lib/dream-teams';
import { makeStyles, useTheme } from '@/lib/theme';

import { DreamSlot, SLOT_WIDTH, SPOT_SIZE } from './dream-slot';

/** The pitch is a little taller than wide. */
const PITCH_RATIO = 1.15;
/** The bench strip under the pitch. */
const BENCH_HEIGHT = SPOT_SIZE + space.xxl + space.md;
/** A drag this far, in points, is a drag and not a tap. */
const DRAG_START = 8;

export type Spot = { key: string; position: Position | null; x: number; y: number };

/** Where each spot's centre sits on a board this wide. */
export function boardSpots(format: DreamFormat, formation: string | null, width: number): Spot[] {
  const pitchHeight = width * PITCH_RATIO;
  const rows = slotRows(format, formation);
  const spots: Spot[] = [];
  rows.forEach((row, r) => {
    const y = ((r + 0.5) / rows.length) * pitchHeight;
    row.forEach((slot, i) => spots.push({ key: slot.key, position: slot.position, x: ((i + 0.5) / row.length) * width, y }));
  });
  BENCH_SLOTS.forEach((key, i) =>
    spots.push({ key, position: null, x: ((i + 0.5) / BENCH_SLOTS.length) * width, y: pitchHeight + BENCH_HEIGHT / 2 }),
  );
  return spots;
}

/** The spot a dragged spot lands on: the nearest centre within a spot's
 *  width of where it was let go, other than where it started. */
export function dropTarget(spots: Spot[], from: string, dx: number, dy: number): string | null {
  const start = spots.find((s) => s.key === from);
  if (!start) return null;
  const x = start.x + dx;
  const y = start.y + dy;
  let best: { key: string; d: number } | null = null;
  for (const s of spots) {
    if (s.key === from) continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (d <= SLOT_WIDTH && (!best || d < best.d)) best = { key: s.key, d };
  }
  return best?.key ?? null;
}

export type DreamBoardProps = {
  format: DreamFormat;
  formation: string | null;
  lineup: Lineup;
  onPressSlot?: (slot: string, position: Position | null) => void;
  /** Editing only: two spots trade players. */
  onSwap?: (from: string, to: string) => void;
  /** The read-only view hides an empty bench. */
  showBench?: boolean;
};

export function DreamBoard({ format, formation, lineup, onPressSlot, onSwap, showBench = true }: DreamBoardProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const spots = useMemo(() => boardSpots(format, formation, width), [format, formation, width]);
  const pitchHeight = width * PITCH_RATIO;
  const visible = showBench ? spots : spots.filter((s) => s.position !== null);

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  return (
    <View
      testID="dream-team-board"
      onLayout={onLayout}
      style={[styles.board, { height: width ? pitchHeight + (showBench ? BENCH_HEIGHT : 0) : undefined }]}>
      {width > 0 ? (
        <>
          <Svg width={width} height={pitchHeight} viewBox="0 0 100 115" preserveAspectRatio="none" style={styles.pitch}>
            <Rect x={0} y={0} width={100} height={115} fill={colors.pitch} />
            <Rect x={3} y={3} width={94} height={109} fill="none" stroke={colors.pitchLine} strokeWidth={0.5} />
            <Rect x={25} y={3} width={50} height={18} fill="none" stroke={colors.pitchLine} strokeWidth={0.5} />
            <Rect x={38} y={3} width={24} height={7} fill="none" stroke={colors.pitchLine} strokeWidth={0.5} />
            <Line x1={3} y1={112} x2={97} y2={112} stroke={colors.pitchLine} strokeWidth={0.5} />
            <Circle cx={50} cy={112} r={13} fill="none" stroke={colors.pitchLine} strokeWidth={0.5} />
          </Svg>
          {showBench ? <View style={[styles.bench, { top: pitchHeight, height: BENCH_HEIGHT }]} /> : null}
          {visible.map((spot) => (
            <DraggableSpot
              key={spot.key}
              spot={spot}
              lineup={lineup}
              draggable={Boolean(onSwap && lineup[spot.key])}
              onPress={onPressSlot ? () => onPressSlot(spot.key, spot.position) : undefined}
              onDrop={(dx, dy) => {
                const to = dropTarget(visible, spot.key, dx, dy);
                if (to) onSwap?.(spot.key, to);
              }}
            />
          ))}
        </>
      ) : null}
    </View>
  );
}

function DraggableSpot({
  spot,
  lineup,
  draggable,
  onPress,
  onDrop,
}: {
  spot: Spot;
  lineup: Lineup;
  draggable: boolean;
  onPress?: () => void;
  onDrop: (dx: number, dy: number) => void;
}) {
  const pan = useRef(new Animated.ValueXY()).current;
  const [dragging, setDragging] = useState(false);
  const latest = useRef({ draggable, onDrop });
  latest.current = { draggable, onDrop };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) =>
          latest.current.draggable && Math.hypot(g.dx, g.dy) > DRAG_START,
        onPanResponderGrant: () => setDragging(true),
        onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], { useNativeDriver: false }),
        onPanResponderRelease: (_, g) => {
          setDragging(false);
          pan.setValue({ x: 0, y: 0 });
          latest.current.onDrop(g.dx, g.dy);
        },
        onPanResponderTerminate: () => {
          setDragging(false);
          pan.setValue({ x: 0, y: 0 });
        },
      }),
    [pan],
  );

  return (
    <Animated.View
      {...responder.panHandlers}
      style={[
        spotStyle(spot),
        { transform: pan.getTranslateTransform(), zIndex: dragging ? 1 : 0 },
      ]}>
      <DreamSlot slot={spot.key} position={spot.position} footballer={lineup[spot.key]} onPress={onPress} dragging={dragging} />
    </Animated.View>
  );
}

function spotStyle(spot: Spot) {
  return {
    position: 'absolute' as const,
    left: spot.x - SLOT_WIDTH / 2,
    top: spot.y - Math.max(SPOT_SIZE, MIN_TOUCH) / 2 - space.sm,
  };
}

const useStyles = makeStyles(({ colors }) => ({
  board: { width: '100%', borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.night },
  pitch: { position: 'absolute', top: 0, left: 0 },
  bench: { position: 'absolute', left: 0, right: 0, backgroundColor: colors.night },
}));
