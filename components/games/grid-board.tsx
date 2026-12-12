// G3: the Grid's 3×3 board. Futty Games v2 (decided by Panos, 30 November
// 2026; Futty Redesign 2, 14): each row a club badge with the club's short
// name under it, each column a nation's round flag with a white ring and its name
// (or a position's circle: GK, DEF, MID, FWD, written out under it); each square a footballer who fits
// both: night, with his flag and name. While playing, an empty square is
// tapped to answer. Once finished, an empty square shows an answer from the
// server, muted. Only the Grid for two passes each square's mark (X on night
// with a green badge, O on light blue with a blue one) and the winning line,
// drawn on green.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { CategoryCircle } from '@/components/games/category-circle';
import { FootballerFlag } from '@/components/games/footballer-flag';
import { MarkBadge } from '@/components/games/mark-badge';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import type { Footballer } from '@/lib/dream-teams';
import { type DuoBoard, type Mark, markText } from '@/lib/games-duo';
import {
  categoryText,
  footballerName,
  gridSquareLabel,
  type GridCategory,
  type GridState,
} from '@/lib/games';
import { makeStyles, useTheme } from '@/lib/theme';

const LABEL = space.xxl * 2 + space.lg;
const CIRCLE = controlSize.circle.md + space.xs;
const CELL_FLAG = space.xxl;
const PLUS = space.xxl + space.sm;
const MARK = space.xl - 2;
const SQUARES = [0, 1, 2] as const;

/**
 * The circle, with the category written out under it: a club's short name,
 * a nation's name, a position in full. Android re-check (Panos, 12
 * December): «ΤΕΡ» alone was unclear and flags had no name. The position
 * circle keeps its short form (no position icons exist); the words wrap
 * between words, never cut.
 */
function Header({ category, testID }: { category: GridCategory; testID: string }) {
  const styles = useStyles();
  return (
    <View style={styles.header} accessible accessibilityLabel={categoryText(category)} testID={testID}>
      <CategoryCircle category={category} size={CIRCLE} testID={testID} />
      <Text variant="caption" style={styles.center} testID={`${testID}-name`}>
        {categoryText(category)}
      </Text>
    </View>
  );
}

type Look = 'night' | 'o' | 'win' | 'muted';

/** The footballer's circle (his flag; nothing without one, PR 341) and name. */
function SquareContent({
  footballer,
  mark,
  look,
  square,
}: {
  footballer: Footballer | null;
  mark: Mark | null;
  look: Look;
  square: number;
}) {
  const styles = useStyles();
  return (
    <>
      {mark ? (
        <View style={styles.mark}>
          <MarkBadge mark={mark} size={MARK} testID={`grid-mark-${square}`} />
        </View>
      ) : null}
      {footballer ? (
        <View style={styles.content}>
          <FootballerFlag footballer={footballer} size={CELL_FLAG} />
          <Text variant="tabLabel" numberOfLines={2} style={[styles.center, styles[look]]} testID={`grid-name-${square}`}>
            {footballerName(footballer)}
          </Text>
        </View>
      ) : null}
    </>
  );
}

export function GridBoard({
  grid,
  playing,
  busy,
  onSquare,
  marks,
  winLine,
}: {
  grid: GridState;
  playing: boolean;
  busy: boolean;
  onSquare: (square: number) => void;
  /** The Grid for two: each square's X or O. */
  marks?: DuoBoard;
  /** The Grid for two: the three squares in a row. */
  winLine?: number[] | null;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  // Squares are as tall as they are wide, and grow with the largest text.
  const [colWidth, setColWidth] = useState(LABEL);

  return (
    <View style={styles.board} testID="grid-board">
      <View style={styles.row}>
        <View style={styles.corner} />
        {SQUARES.map((c) => (
          <View
            key={c}
            style={styles.colLabel}
            onLayout={c === 0 ? (e) => setColWidth(e.nativeEvent.layout.width) : undefined}
          >
            {grid.cols[c] ? <Header category={grid.cols[c]} testID={`grid-col-${c}`} /> : null}
          </View>
        ))}
      </View>
      {SQUARES.map((r) => (
        <View key={r} style={styles.row}>
          <View style={styles.rowLabel}>
            {grid.rows[r] ? <Header category={grid.rows[r]} testID={`grid-row-${r}`} /> : null}
          </View>
          {SQUARES.map((c) => {
            const square = r * 3 + c;
            const cell = grid.cells[square] ?? null;
            const mark = marks?.[square] ?? null;
            const solution = cell ? null : (grid.solutions?.[square] ?? null);
            const open = playing && !cell && !mark && !busy;
            const win = winLine?.includes(square) ?? false;
            const name = cell ? footballerName(cell) : null;
            const base =
              grid.rows[r] && grid.cols[c]
                ? gridSquareLabel(grid.rows[r], grid.cols[c], mark ? `${markText(mark)}, ${name ?? ''}` : name)
                : '';
            return (
              <Pressable
                key={c}
                testID={`grid-square-${square}`}
                accessibilityRole="button"
                accessibilityLabel={solution ? `${base}, ${footballerName(solution)}` : base}
                accessibilityState={{ disabled: !open }}
                disabled={!open}
                onPress={() => onSquare(square)}
                style={({ pressed }) => [
                  styles.square,
                  { minHeight: colWidth },
                  cell || mark ? (mark === 'o' ? styles.oSquare : styles.filled) : null,
                  win && styles.winSquare,
                  pressed && styles.pressed,
                ]}
              >
                {cell || mark ? (
                  <SquareContent
                    footballer={cell}
                    mark={mark}
                    look={win ? 'win' : mark === 'o' ? 'o' : 'night'}
                    square={square}
                  />
                ) : solution ? (
                  <SquareContent footballer={solution} mark={null} look="muted" square={square} />
                ) : playing ? (
                  <View style={styles.plus}>
                    <IconSymbol name="plus" size={space.lg} color={colors.muted} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  board: { gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'stretch' },
  corner: { width: LABEL },
  colLabel: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: space.xs },
  rowLabel: { width: LABEL, justifyContent: 'center', alignItems: 'center' },
  header: { alignItems: 'center', gap: space.xs },
  center: { textAlign: 'center' },
  content: { alignItems: 'center', gap: space.xs },
  square: {
    flex: 1,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xs,
  },
  plus: {
    width: PLUS,
    height: PLUS,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // A daily answer, and X.
  filled: { backgroundColor: colors.night },
  oSquare: { backgroundColor: colors.infoLight },
  mark: { position: 'absolute', top: space.xs, right: space.xs, zIndex: 1 },
  night: { color: colors.onNight },
  o: { color: colors.info },
  muted: { color: colors.muted },
  // The winning line: green, with its words in greenInk (text on green only).
  win: { color: colors.greenInk },
  winSquare: { backgroundColor: colors.green },
  pressed: { opacity: 0.6 },
}));
