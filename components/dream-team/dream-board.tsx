// S21: the dream team on a top-down pitch, goalkeeper at the top and rows
// by formation (SofaScore's "Create your team"), with the bench below.
// Step "Pitches like SofaScore": the same night pitch with thin lines and
// the same PlayerDisc as the Team of the Week, sized for the format.
// Editing: tap a spot, or drag a filled spot onto another spot (pitch or
// bench) to swap them. Each spot redraws only when its own player, place or
// position changes, so switching formation moves the filled spots and never
// draws a flag again. Phone test, 11 December: each line of players in its
// own band of grass and the markings drawn between the bands (pitch-layout),
// so no circle sits on a line. A long name keeps to its share of its line
// (pitch-layout slotName): the surname, then whole words on two lines.
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Animated, type LayoutChangeEvent, PanResponder, View } from 'react-native';

import { useTextScale } from '@/components/games/use-text-scale';
import { PitchLines } from '@/components/match/pitch-lines';
import { playerDiscSize } from '@/components/ui/player-disc';
import { hairline, radius, space } from '@/constants/futty-theme';
import { BENCH_SLOTS, type DreamFormat, type Footballer, type Lineup, type Position, slotRows } from '@/lib/dream-teams';
import { makeStyles } from '@/lib/theme';

import { DreamSlot, SLOT_WIDTH, slotWidth } from './dream-slot';
import { pitchLayout, slotName } from './pitch-layout';

/** A drag this far, in points, is a drag and not a tap. */
const DRAG_START = 8;

/** The bench strip under the pitch: a disc and its name, with room around. */
function benchHeight(format: DreamFormat): number {
  return playerDiscSize(format) + space.xxl + space.md;
}

export type Spot = {
  key: string;
  position: Position | null;
  x: number;
  y: number;
  /** In a crowded line only: how wide its name may be. Every other spot
   *  (and the bench) keeps today's name, shrunk to fit its spot. */
  nameWidth?: number;
};

/** Where each spot's centre sits on a board this wide, at this text size. */
export function boardSpots(format: DreamFormat, formation: string | null, width: number, textScale = 1): Spot[] {
  const layout = pitchLayout(format, formation, width, textScale);
  const pitchHeight = layout.height;
  const rows = slotRows(format, formation);
  const spots: Spot[] = [];
  rows.forEach((row, r) => {
    const { y, xs, nameWidth } = layout.rows[r];
    const crowded = nameWidth < slotWidth(format);
    row.forEach((slot, i) =>
      spots.push({ key: slot.key, position: slot.position, x: xs[i], y, ...(crowded ? { nameWidth } : {}) }),
    );
  });
  BENCH_SLOTS.forEach((key, i) =>
    spots.push({ key, position: null, x: ((i + 0.5) / BENCH_SLOTS.length) * width, y: pitchHeight + benchHeight(format) / 2 }),
  );
  return spots;
}

/** The spot a dragged spot lands on: the nearest centre within a spot's
 *  width of where it was let go, other than where it started. */
export function dropTarget(spots: Spot[], from: string, dx: number, dy: number): string | null {
  const start = spots.find((spot) => spot.key === from);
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

export const DreamBoard = memo(function DreamBoard({ format, formation, lineup, onPressSlot, onSwap, showBench = true }: DreamBoardProps) {
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const { scale } = useTextScale();
  const layout = useMemo(() => pitchLayout(format, formation, width, scale), [format, formation, width, scale]);
  const spots = useMemo(() => boardSpots(format, formation, width, scale), [format, formation, width, scale]);
  const pitchHeight = layout.height;
  const visible = useMemo(() => (showBench ? spots : spots.filter((spot) => spot.position !== null)), [spots, showBench]);

  // The spots' callbacks stay the same function, so a spot redraws only when its own props change.
  const latest = useRef({ visible, onPressSlot, onSwap });
  latest.current = { visible, onPressSlot, onSwap };
  const press = useCallback((slot: string, position: Position | null) => latest.current.onPressSlot?.(slot, position), []);
  const drop = useCallback((slot: string, dx: number, dy: number) => {
    const to = dropTarget(latest.current.visible, slot, dx, dy);
    if (to) latest.current.onSwap?.(slot, to);
  }, []);

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  return (
    <View
      testID="dream-team-board"
      onLayout={onLayout}
      style={[styles.board, { height: width ? pitchHeight + (showBench ? benchHeight(format) : 0) : undefined }]}>
      {width > 0 ? (
        <>
          <View style={[styles.pitch, { width, height: pitchHeight }]}>
            <PitchLines markings={layout.markings} />
          </View>
          {showBench ? <View style={[styles.bench, { top: pitchHeight, height: benchHeight(format) }]} /> : null}
          {visible.map((spot) => (
            <DraggableSpot
              key={spot.key}
              slot={spot.key}
              position={spot.position}
              x={spot.x}
              y={spot.y}
              format={format}
              height={layout.spotHeight}
              footballer={lineup[spot.key]}
              nameWidth={spot.nameWidth}
              nameLines={layout.nameLines}
              textScale={scale}
              draggable={Boolean(onSwap && lineup[spot.key])}
              onPress={onPressSlot ? press : undefined}
              onDrop={drop}
            />
          ))}
        </>
      ) : null}
    </View>
  );
});

const DraggableSpot = memo(function DraggableSpot({
  slot,
  position,
  x,
  y,
  format,
  height,
  footballer,
  nameWidth,
  nameLines,
  textScale,
  draggable,
  onPress,
  onDrop,
}: {
  slot: string;
  position: Position | null;
  x: number;
  y: number;
  format: DreamFormat;
  /** The spot's height: its centre is at y. */
  height: number;
  footballer: Footballer | undefined;
  nameWidth: number | undefined;
  nameLines: number;
  textScale: number;
  draggable: boolean;
  onPress?: (slot: string, position: Position | null) => void;
  onDrop: (slot: string, dx: number, dy: number) => void;
}) {
  const pan = useRef(new Animated.ValueXY()).current;
  const [dragging, setDragging] = useState(false);
  const name = footballer?.name;
  const label = useMemo(
    () => (name !== undefined && nameWidth !== undefined ? slotName(name, nameWidth, nameLines, textScale) : undefined),
    [name, nameWidth, nameLines, textScale],
  );
  const latest = useRef({ slot, draggable, onDrop });
  latest.current = { slot, draggable, onDrop };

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
          latest.current.onDrop(latest.current.slot, g.dx, g.dy);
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
        spotStyle(x, y, format, height),
        { transform: pan.getTranslateTransform(), zIndex: dragging ? 1 : 0 },
      ]}>
      <DreamSlot
        slot={slot}
        position={position}
        footballer={footballer}
        format={format}
        onPress={onPress}
        dragging={dragging}
        label={label}
        nameWidth={nameWidth}
      />
    </Animated.View>
  );
});

function spotStyle(x: number, y: number, format: DreamFormat, height: number) {
  return {
    position: 'absolute' as const,
    left: x - slotWidth(format) / 2,
    top: y - height / 2,
  };
}

const useStyles = makeStyles(({ colors }) => ({
  board: { width: '100%', borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.night },
  pitch: { position: 'absolute', top: 0, left: 0 },
  // The bench sits under the pitch, below a thin line.
  bench: { position: 'absolute', left: 0, right: 0, borderTopWidth: hairline, borderTopColor: colors.onNightMuted },
}));
