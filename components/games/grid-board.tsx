// G3: the Grid's 3×3 board. Futty Games v2 (decided by Panos, 30 November
// 2026), SofaScore-style in Futty's colours: each row a club badge with the
// club's short name under it, each column a nation's flag filling its space
// (or a position as a short label: GK, DEF, MID, FWD); each square a
// footballer who fits both, with their flag. While playing, an empty square
// is tapped to answer. Once finished, an empty square shows an answer from
// the server, muted. The Grid for two passes each square's mark (X or O)
// and the winning line, drawn on green.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { FootballerFlag } from '@/components/games/footballer-flag';
import { ClubBadge } from '@/components/ui/club-badge';
import { Flag, FLAG_RECT_RATIO } from '@/components/ui/flag';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import type { Footballer } from '@/lib/dream-teams';
import { markText, type DuoBoard } from '@/lib/games-duo';
import {
  badgeColours,
  categoryShortText,
  categoryText,
  footballerName,
  gridSquareLabel,
  type GridCategory,
  type GridState,
} from '@/lib/games';
import { makeStyles, useTheme } from '@/lib/theme';

const LABEL = space.xxl * 2 + space.lg;
const BADGE = space.xxl;
const CELL_FLAG = space.lg;
const SQUARES = [0, 1, 2] as const;

/** A club: its badge, the short name under it. A nation: its flag filling
 *  the space. A position: a short label. */
function Header({ category, width, testID }: { category: GridCategory; width: number; testID: string }) {
  const styles = useStyles();
  const label = categoryText(category);
  if (category.kind === 'club') {
    return (
      <View style={styles.club} accessible accessibilityLabel={label} testID={testID}>
        <ClubBadge clubId={category.id} name={label} colours={badgeColours(category.colours)} size={BADGE} testID={`${testID}-badge`} />
        <Text variant="caption" numberOfLines={2} style={styles.center}>
          {categoryShortText(category)}
        </Text>
      </View>
    );
  }
  if (category.kind === 'nation') {
    const size = Math.max(space.lg, Math.floor((width - space.xs * 2) / FLAG_RECT_RATIO));
    return (
      <View style={styles.flag} testID={testID}>
        <Flag code={category.code} size={size} shape="rect" accessibilityLabel={label} testID={`${testID}-flag`} />
      </View>
    );
  }
  return (
    <View style={styles.flag} accessible accessibilityLabel={label} testID={testID}>
      <Text variant="headline" style={styles.center}>
        {categoryShortText(category)}
      </Text>
    </View>
  );
}

function SquareContent({ footballer, mark, muted, win }: { footballer: Footballer | null; mark: 'x' | 'o' | null; muted: boolean; win: boolean }) {
  const styles = useStyles();
  if (!footballer && !mark) return null;
  return (
    <View style={styles.content}>
      <View style={styles.markRow}>
        {mark ? (
          <Text variant="title" style={win ? styles.onGreen : undefined} accessible={false}>
            {markText(mark)}
          </Text>
        ) : null}
        {footballer ? <FootballerFlag footballer={footballer} size={CELL_FLAG} /> : null}
      </View>
      {footballer ? (
        <Text
          variant="caption"
          tone={muted ? 'inkMuted' : undefined}
          numberOfLines={mark ? 2 : 3}
          style={[styles.center, win ? styles.onGreen : undefined]}
        >
          {footballerName(footballer)}
        </Text>
      ) : null}
    </View>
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
  // A first guess until the column is measured, so the flags draw at once.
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
            {grid.cols[c] ? <Header category={grid.cols[c]} width={colWidth} testID={`grid-col-${c}`} /> : null}
          </View>
        ))}
      </View>
      {SQUARES.map((r) => (
        <View key={r} style={styles.row}>
          <View style={styles.rowLabel}>
            {grid.rows[r] ? <Header category={grid.rows[r]} width={LABEL} testID={`grid-row-${r}`} /> : null}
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
                  (cell || mark) && styles.filled,
                  win && styles.win,
                  pressed && styles.pressed,
                ]}
              >
                {cell || mark ? (
                  <SquareContent footballer={cell} mark={mark} muted={false} win={win} />
                ) : solution ? (
                  <SquareContent footballer={solution} mark={null} muted win={false} />
                ) : playing ? (
                  <IconSymbol name="plus" size={space.lg} color={colors.muted} />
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
  board: { gap: space.xs },
  row: { flexDirection: 'row', gap: space.xs, alignItems: 'stretch' },
  corner: { width: LABEL },
  colLabel: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: space.xs },
  rowLabel: { width: LABEL, justifyContent: 'center', alignItems: 'center' },
  club: { alignItems: 'center', gap: space.xs },
  flag: { alignItems: 'center', justifyContent: 'center', minHeight: MIN_TOUCH },
  center: { textAlign: 'center' },
  content: { alignItems: 'center', gap: space.xs },
  markRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  square: {
    flex: 1,
    aspectRatio: 1,
    minHeight: MIN_TOUCH,
    borderRadius: radius.chip,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xs,
  },
  filled: { backgroundColor: colors.greenSoft },
  // The winning line: green, with its words in greenInk (text on green only).
  win: { backgroundColor: colors.green, borderColor: colors.green },
  onGreen: { color: colors.greenInk },
  pressed: { opacity: 0.6 },
}));
