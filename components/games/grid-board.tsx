// G3: the Grid's 3×3 board. Column names on top, club names down the side;
// each square a footballer who fits both. While playing, an empty square is
// tapped to guess; a filled one shows its footballer. Once finished, an
// empty square shows an answer from the server, muted.
import { Pressable, View } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { categoryText, gridSquareLabel, type GridState } from '@/lib/games';
import { makeStyles, useTheme } from '@/lib/theme';

const LABEL = space.xxl * 2 + space.lg;
const SQUARES = [0, 1, 2] as const;

export function GridBoard({
  grid,
  playing,
  busy,
  onSquare,
}: {
  grid: GridState;
  playing: boolean;
  busy: boolean;
  onSquare: (square: number) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();

  return (
    <View style={styles.board} testID="grid-board">
      <View style={styles.row}>
        <View style={styles.corner} />
        {SQUARES.map((c) => (
          <View key={c} style={styles.colLabel} testID={`grid-col-${c}`}>
            <Text variant="caption" tone="inkMuted" numberOfLines={2} style={styles.center}>
              {grid.cols[c] ? categoryText(grid.cols[c]) : ''}
            </Text>
          </View>
        ))}
      </View>
      {SQUARES.map((r) => (
        <View key={r} style={styles.row}>
          <View style={styles.rowLabel} testID={`grid-row-${r}`}>
            <Text variant="caption" tone="inkMuted" numberOfLines={3}>
              {grid.rows[r] ? categoryText(grid.rows[r]) : ''}
            </Text>
          </View>
          {SQUARES.map((c) => {
            const square = r * 3 + c;
            const cell = grid.cells[square] ?? null;
            const solution = cell ? null : (grid.solutions?.[square] ?? null);
            const open = playing && !cell && !busy;
            const base = grid.rows[r] && grid.cols[c] ? gridSquareLabel(grid.rows[r], grid.cols[c], cell?.name ?? null) : '';
            return (
              <Pressable
                key={c}
                testID={`grid-square-${square}`}
                accessibilityRole="button"
                accessibilityLabel={solution ? `${base}, ${solution.name}` : base}
                accessibilityState={{ disabled: !open }}
                disabled={!open}
                onPress={() => onSquare(square)}
                style={({ pressed }) => [styles.square, cell && styles.filled, pressed && styles.pressed]}
              >
                {cell ? (
                  <Text variant="caption" numberOfLines={3} style={styles.center}>
                    {cell.name}
                  </Text>
                ) : solution ? (
                  <Text variant="caption" tone="inkMuted" numberOfLines={3} style={styles.center}>
                    {solution.name}
                  </Text>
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
  colLabel: { flex: 1, justifyContent: 'flex-end', paddingBottom: space.xs },
  rowLabel: { width: LABEL, justifyContent: 'center' },
  center: { textAlign: 'center' },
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
  pressed: { opacity: 0.6 },
}));
