// S21: picking a footballer for a spot. Filtered to the spot's position,
// with "Show all positions" to put anyone anywhere; the bench shows every
// position. Accents and case don't matter ("Valdes" finds Víctor Valdés):
// the server searches. Skeleton while loading, one line and Try again on an
// error, one line when nothing matches. Each row shows the footballer's
// flag beside the name (none without a nationality). Tapping the space
// around the results hides the keyboard and keeps them. Scrolling never
// closes the sheet: only its handle, the X or a tap outside does.
import { useEffect, useRef, useState } from 'react';
import { FlatList, Keyboard, Pressable, View } from 'react-native';

import { CategoryCircle } from '@/components/games/category-circle';
import { FootballerFacts } from '@/components/games/footballer-facts';
import { FootballerFlag } from '@/components/games/footballer-flag';
import { MarkBadge } from '@/components/games/mark-badge';
import { Banner } from '@/components/ui/banner';
import { Chip } from '@/components/ui/chip';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { type Footballer, footballerLine, type Position, searchFootballers } from '@/lib/dream-teams';
import type { GridCategory } from '@/lib/games';
import type { Mark } from '@/lib/games-duo';
import { makeStyles } from '@/lib/theme';
import { keyboardListProps, searchInputProps } from '@/lib/keyboard';

/** Wait this long after typing before searching. */
export const SEARCH_DEBOUNCE_MS = 250;
/** About six rows, so the sheet never covers the whole screen. */
const LIST_HEIGHT = space.xxl * 10;
/** The flag beside each name. */
const FLAG_SIZE = space.xxl;

type Results = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; items: Footballer[] };

export type FootballerSearchSheetProps = {
  visible: boolean;
  /** The spot's position; null on the bench (every position). */
  position: Position | null;
  /** Footballers already in the team, marked in the list. */
  inTeam: string[];
  onPick: (footballer: Footballer) => void;
  onClose: () => void;
  /** G1: "guess" is Guess the player's pick (title "Guess", guesses marked "Guessed"). */
  variant?: 'dream-team' | 'guess';
  /** Grid (Futty Redesign 2, 15): the square's row and column, as circles at the top. */
  categories?: readonly [GridCategory, GridCategory];
  /** Grid for two: whose move it is. */
  mark?: Mark;
  /** G3: the sheet's title instead of the variant's (Grid: "<club> × <nation>"). */
  title?: string;
};

export function FootballerSearchSheet({
  visible,
  position,
  inTeam,
  onPick,
  onClose,
  variant = 'dream-team',
  title: customTitle,
  categories,
  mark,
}: FootballerSearchSheetProps) {
  const guess = variant === 'guess';
  const title = customTitle ?? (guess ? 'Guess' : position ? `Pick a ${position}` : 'Pick a sub');
  const styles = useStyles();
  const [query, setQuery] = useState('');
  const [allPositions, setAllPositions] = useState(false);
  const [results, setResults] = useState<Results>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);
  const filter = allPositions ? null : position;

  // Each opening starts afresh, filtered to the spot.
  useEffect(() => {
    if (visible) {
      setQuery('');
      setAllPositions(false);
    }
  }, [visible, position]);

  useEffect(() => {
    if (!visible) return;
    const id = ++request.current;
    setResults({ status: 'loading' });
    const timer = setTimeout(async () => {
      const result = await searchFootballers(query, filter);
      if (id !== request.current) return;
      setResults(result.error !== null ? { status: 'error', message: result.error } : { status: 'ready', items: result.data ?? [] });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [visible, query, filter, attempt]);

  return (
    <Sheet visible={visible} onClose={onClose} title={title} closeOnSwipe="handle">
      {guess && categories ? (
        // The title names them.
        <View
          style={styles.categories}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          testID="guess-search-categories">
          <CategoryCircle category={categories[0]} size={controlSize.circle.md} testID="guess-search-category-0" />
          <CategoryCircle category={categories[1]} size={controlSize.circle.md} testID="guess-search-category-1" />
          {mark ? <MarkBadge mark={mark} size={space.xl} testID="guess-search-mark" /> : null}
        </View>
      ) : null}
      <TextField
        label="Search"
        {...(guess ? ({ variant: 'search', placeholder: 'Search' } as const) : null)}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        autoCapitalize="none"
        {...searchInputProps}
        testID={guess ? 'guess-search-input' : 'dream-team-search-input'}
        accessibilityLabel="Search players"
      />
      {position ? (
        <View style={styles.toggle}>
          <Chip
            label="Show all positions"
            selected={allPositions}
            onPress={() => setAllPositions((v) => !v)}
            testID="dream-team-search-all-positions"
          />
        </View>
      ) : null}
      <View style={styles.list}>
        {results.status === 'loading' ? (
          <Pressable
            accessible={false}
            accessibilityLabel="Hide keyboard"
            onPress={Keyboard.dismiss}
            style={styles.fill}
            testID={guess ? 'guess-search-skeleton' : 'dream-team-search-skeleton'}>
            <SkeletonText lines={5} />
          </Pressable>
        ) : results.status === 'error' ? (
          <Banner tone="danger" message={results.message} action={{ label: 'Try again', onPress: () => setAttempt((n) => n + 1) }} />
        ) : results.items.length === 0 ? (
          <Pressable accessible={false} accessibilityLabel="Hide keyboard" onPress={Keyboard.dismiss} style={styles.fill}>
            <Text variant="callout" tone="inkMuted" testID={guess ? 'guess-search-empty' : 'dream-team-search-empty'}>
              No players found
            </Text>
          </Pressable>
        ) : (
          <FlatList
            testID={guess ? 'guess-search-list' : 'dream-team-search-list'}
            data={results.items}
            keyExtractor={(f) => f.id}
            {...keyboardListProps}
            initialNumToRender={8}
            renderItem={({ item }) => {
              const line = inTeam.includes(item.id) ? `${footballerLine(item)} · ${guess ? 'Guessed' : 'In team'}` : footballerLine(item);
              return (
                <Pressable
                  testID={guess ? 'guess-search-row' : 'dream-team-search-row'}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}, ${line}`}
                  onPress={() => onPick(item)}
                  style={({ pressed }) => (guess ? [styles.guessRow, pressed && styles.guessPressed] : [styles.row, pressed && styles.pressed])}>
                  <FootballerFlag footballer={item} size={guess ? controlSize.circle.md : FLAG_SIZE} testID="footballer-search-flag" />
                  {guess ? (
                    <>
                      <View style={styles.guessText}>
                        <Text variant="headline" numberOfLines={2}>
                          {item.name}
                        </Text>
                        <FootballerFacts footballer={item} size="sm" extra={inTeam.includes(item.id) ? 'Guessed' : undefined} />
                      </View>
                      {/* The whole row picks: this only looks like a button. */}
                      <View style={styles.pick}>
                        <Text variant="callout">Pick</Text>
                      </View>
                    </>
                  ) : (
                    <View style={styles.rowText}>
                      <Text variant="body">{item.name}</Text>
                      <Text variant="callout" tone="inkMuted">
                        {line}
                      </Text>
                    </View>
                  )}
                </Pressable>
              );
            }}
          />
        )}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  toggle: { flexDirection: 'row' },
  row: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.surface,
  },
  rowText: { flex: 1, gap: space.xs / 2 },
  pressed: { backgroundColor: colors.canvas },
  categories: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  guessRow: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.sm,
    borderRadius: radius.card,
  },
  guessPressed: { backgroundColor: colors.fill },
  guessText: { flex: 1, gap: space.xs },
  pick: {
    minHeight: controlSize.pill.sm,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fill: { flex: 1 },
  // Shrinks when the keyboard leaves less room in the sheet; the list scrolls.
  list: { height: LIST_HEIGHT, flexShrink: 1 },
}));
