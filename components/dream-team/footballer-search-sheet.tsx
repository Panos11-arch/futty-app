// S21: picking a footballer for a spot. Filtered to the spot's position,
// with "Show all positions" to put anyone anywhere; the bench shows every
// position. Accents and case don't matter ("Valdes" finds Víctor Valdés):
// the server searches. Skeleton while loading, one line and Try again on an
// error, one line when nothing matches. Each row shows the footballer's
// flag beside the name (none without a nationality). Tapping the space
// around the results hides the keyboard and keeps them. Scrolling never
// closes the sheet: only its handle, the X or a tap outside does.
//
// Android bug hunt 12 Dec (bug 19): in the games (variant "guess": Guess the
// player, Career path and Grid) each row is the name only, with a plain
// initials circle: the flag, position and years gave the clues away. The
// games' search focuses itself, so typing goes into it at once. Names wrap,
// never cut. The Dream Team keeps its flags and facts.
//
// Same-name footballers (12 December): the games search their own list, one
// row per name (search_guess_footballers); the server accepts the name if
// any footballer of that name is right. A name already guessed or placed
// through any footballer of that name is marked Guessed (takenNames).
import { useEffect, useRef, useState } from 'react';
import { FlatList, Keyboard, Pressable, View } from 'react-native';

import { CategoryCircle } from '@/components/games/category-circle';
import { FootballerFacts } from '@/components/games/footballer-facts';
import { FootballerFlag } from '@/components/games/footballer-flag';
import { MarkBadge } from '@/components/games/mark-badge';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Chip } from '@/components/ui/chip';
import { DISABLED_OPACITY, MIN_TOUCH } from '@/components/ui/foundation';
import { Sheet } from '@/components/ui/sheet';
import { StatusPill } from '@/components/ui/status-pill';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { controlSize, radius, space } from '@/constants/futty-theme';
import {
  type Footballer,
  footballerLine,
  type Position,
  positionName,
  searchFootballers,
  searchGuessFootballers,
} from '@/lib/dream-teams';
import { footballerNameKey, type GridCategory } from '@/lib/games';
import type { Mark } from '@/lib/games-duo';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { keyboardListProps, searchInputProps } from '@/lib/keyboard';

/** Wait this long after typing before searching. */
export const SEARCH_DEBOUNCE_MS = 250;
/** About six rows, so the sheet never covers the whole screen. */
const LIST_HEIGHT = space.xxl * 10;

type Results = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; items: Footballer[] };

export type FootballerSearchSheetProps = {
  visible: boolean;
  /** The spot's position; null on the bench (every position). */
  position: Position | null;
  /** Footballers already in the team, marked in the list. */
  inTeam: string[];
  /** The games: names already guessed or placed, marked whichever footballer of that name. */
  takenNames?: string[];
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
  takenNames,
  onPick,
  onClose,
  variant = 'dream-team',
  title: customTitle,
  categories,
  mark,
}: FootballerSearchSheetProps) {
  const { t } = useTranslation();
  const guess = variant === 'guess';
  const title =
    customTitle ??
    (guess ? t('games.guess') : position ? t('games.dream.pickPosition', { position: positionName(position) }) : t('games.dream.pickSub'));
  const styles = useStyles();
  const taken = guess ? t('games.dream.guessed') : t('games.dream.inTeam');
  const [query, setQuery] = useState('');
  const [allPositions, setAllPositions] = useState(false);
  const [results, setResults] = useState<Results>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);
  const filter = allPositions ? null : position;
  const takenKeys = new Set(guess ? (takenNames ?? []).map(footballerNameKey) : []);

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
      const result = guess ? await searchGuessFootballers(query) : await searchFootballers(query, filter);
      if (id !== request.current) return;
      setResults(result.error !== null ? { status: 'error', message: result.error } : { status: 'ready', items: result.data ?? [] });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [visible, query, filter, attempt, guess]);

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
        label={t('ui.icons.search')}
        // R4c: the Dream Team's search is the same search pill as the games'.
        variant="search"
        placeholder={t('ui.icons.search')}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        autoCapitalize="none"
        {...searchInputProps}
        autoFocus={guess}
        testID={guess ? 'guess-search-input' : 'dream-team-search-input'}
        accessibilityLabel={t('games.dream.searchPlayers')}
      />
      {position ? (
        <View style={styles.toggle}>
          <Chip
            label={t('games.dream.showAll')}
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
            accessibilityLabel={t('games.dream.hideKeyboard')}
            onPress={Keyboard.dismiss}
            style={styles.fill}
            testID={guess ? 'guess-search-skeleton' : 'dream-team-search-skeleton'}>
            <SkeletonText lines={5} />
          </Pressable>
        ) : results.status === 'error' ? (
          <Banner tone="danger" message={results.message} action={{ label: t('ui.tryAgain'), onPress: () => setAttempt((n) => n + 1) }} />
        ) : results.items.length === 0 ? (
          <Pressable accessible={false} accessibilityLabel={t('games.dream.hideKeyboard')} onPress={Keyboard.dismiss} style={styles.fill}>
            <Text variant="callout" tone="inkMuted" testID={guess ? 'guess-search-empty' : 'dream-team-search-empty'}>
              {t('games.dream.noPlayers')}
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
              const marked = inTeam.includes(item.id) || takenKeys.has(footballerNameKey(item.name));
              const line = marked ? `${footballerLine(item)} · ${taken}` : footballerLine(item);
              // The games read the name alone (and Guessed), never the clues.
              const spoken = guess ? (marked ? `${item.name}, ${taken}` : item.name) : `${item.name}, ${line}`;
              // Android re-check (12 December): a name tagged Guessed can't be
              // picked again; its Pick pill reads as off. The Dream Team keeps its rows.
              const off = guess && marked;
              return (
                <Pressable
                  testID={guess ? 'guess-search-row' : 'dream-team-search-row'}
                  accessibilityRole="button"
                  accessibilityLabel={spoken}
                  accessibilityState={{ disabled: off }}
                  disabled={off}
                  onPress={() => onPick(item)}
                  style={({ pressed }) => [styles.guessRow, pressed && styles.guessPressed]}>
                  {/* R4c: the Dream Team's rows look like the games' (R4a): the flag circle, the name, facts as pills and a Pick pill. */}
                  {guess ? (
                    <View testID="guess-search-initials">
                      <Avatar name={item.name} size={controlSize.circle.md} />
                    </View>
                  ) : (
                    <FootballerFlag footballer={item} size={controlSize.circle.md} testID="footballer-search-flag" />
                  )}
                  <View style={styles.guessText}>
                    <Text variant="headline">{item.name}</Text>
                    {guess ? (
                      marked ? <StatusPill label={taken} tone="danger" size="sm" testID="footballer-fact" /> : null
                    ) : (
                      <FootballerFacts footballer={item} size="sm" extra={marked ? taken : undefined} />
                    )}
                  </View>
                  {/* The whole row picks: this only looks like a button. */}
                  <View
                    style={[styles.pick, off && styles.pickOff]}
                    accessibilityState={{ disabled: off }}
                    testID={guess ? 'guess-search-pick' : 'dream-team-search-pick'}>
                    <Text variant="callout">{t('games.dream.pick')}</Text>
                  </View>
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
  pickOff: { opacity: DISABLED_OPACITY },
  fill: { flex: 1 },
  // Shrinks when the keyboard leaves less room in the sheet; the list scrolls.
  list: { height: LIST_HEIGHT, flexShrink: 1 },
}));
