// Home's four quick actions (Futty Redesign 2, 04 Home): 62-point round buttons
// with a label under each. Nothing that loads sits above them, so they never
// move under a finger. "Join an event" opens the events list (S10B).
//
// N4b-2 (look change, needs Panos's OK): a label wraps between words only, so
// the layout is chosen from the widest single word, measured in a hidden copy
// before anything shows (layout lesson 9): four across while every word fits a
// quarter of the row (always, in English at 100%), two by two while it fits
// half, else one pill row each with its circle in front. Greek "Πρωταθλήματα"
// and English "Leagues" at 200% broke mid-word in four columns. The order and
// testIDs never change.
import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { type LayoutChangeEvent, Pressable, View } from 'react-native';

import { TintCircle } from '@/components/home/tint-circle';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import type { IconSymbolName } from '@/components/ui/icon-mapping';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { t, useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

/** label is read in the app's language each time it's shown (N4b-2). */
export type QuickAction = { readonly label: string; icon: IconSymbolName; href: Href; testID: string };

const action = ({ key, ...rest }: Omit<QuickAction, 'label'> & { key: string }): QuickAction => ({
  get label() {
    return t(key);
  },
  ...rest,
});

export const QUICK_ACTIONS: QuickAction[] = [
  // tab-book is kept from before S2 (Maestro: .maestro/subflows/open-tab.yaml).
  // Its Greek is Help's (help.faq.bookA) and the Book screen's title.
  action({ key: 'home.actions.book', icon: 'calendar', href: '/book', testID: 'tab-book' }),
  action({
    key: 'home.actions.findMatch',
    icon: 'soccerball',
    href: { pathname: '/squads', params: { view: 'players' } },
    testID: 'home-action-find-match',
  }),
  action({ key: 'home.actions.leagues', icon: 'trophy.fill', href: '/leagues', testID: 'home-action-leagues' }),
  action({ key: 'home.actions.event', icon: 'flag.fill', href: '/events', testID: 'home-action-event' }),
];

export type QuickLayout = 'four' | 'two' | 'rows';

/** The gap between two actions, and between two rows of them. */
const GAP = space.sm;

/** Four across while the widest word fits a quarter of the row, two by two
 *  while it fits half, else a row each. */
export function quickLayout(rowWidth: number, widestWord: number): QuickLayout {
  if (widestWord <= (rowWidth - 3 * GAP) / 4) return 'four';
  if (widestWord <= (rowWidth - GAP) / 2) return 'two';
  return 'rows';
}

/** Each label's words, once: what the hidden copy measures. */
const words = (labels: string[]) => [...new Set(labels.flatMap((label) => label.split(/\s+/)))];

function open(quick: QuickAction) {
  haptic.tap();
  router.push(quick.href);
}

export function QuickActions() {
  const styles = useStyles();
  const { colors } = useTheme();
  // Re-renders the labels when the language changes.
  useTranslation();
  const labels = QUICK_ACTIONS.map((quick) => quick.label);
  const toMeasure = words(labels);
  // What the hidden copy measured, for these words (a new language or text
  // size measures again).
  const measureKey = toMeasure.join('|');
  const [rowWidth, setRowWidth] = useState(0);
  const [measured, setMeasured] = useState<{ key: string; widths: Record<string, number> }>({ key: measureKey, widths: {} });
  const widths = measured.key === measureKey ? measured.widths : {};
  const ready = rowWidth > 0 && toMeasure.every((word) => word in widths);
  const layout = ready ? quickLayout(rowWidth, Math.max(...toMeasure.map((word) => widths[word]))) : 'four';
  // The columns the choice was made for; before the row is measured, four equal ones.
  const column = rowWidth > 0 ? { width: (rowWidth - (layout === 'two' ? 1 : 3) * GAP) / (layout === 'two' ? 2 : 4) } : styles.flex;

  const onWord = (word: string) => (e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    setMeasured((current) => {
      const base = current.key === measureKey ? current.widths : {};
      return base[word] === width ? current : { key: measureKey, widths: { ...base, [word]: width } };
    });
  };

  return (
    <View testID="quick-actions" onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
      {/* The hidden copy: each word at its own width, never seen or read. */}
      <View
        key={measureKey}
        testID="quick-actions-measure"
        style={styles.measure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {toMeasure.map((word) => (
          <View key={word} style={styles.measureWord}>
            <Text variant="caption" onLayout={onWord(word)}>
              {word}
            </Text>
          </View>
        ))}
      </View>
      {/* Shown only once the layout is chosen, so nothing moves after. */}
      <View testID={`quick-actions-${layout}`} style={[layout === 'rows' ? styles.rows : styles.grid, !ready && styles.hidden]}>
        {QUICK_ACTIONS.map((quick) =>
          layout === 'rows' ? (
            <ListRow
              key={quick.testID}
              variant="pill"
              testID={quick.testID}
              title={quick.label}
              leading={{ circle: <TintCircle icon={quick.icon} tone="night" /> }}
              chevron
              onPress={() => open(quick)}
            />
          ) : (
            <Pressable
              key={quick.testID}
              testID={quick.testID}
              accessibilityRole="button"
              accessibilityLabel={quick.label}
              onPress={() => open(quick)}
              style={({ pressed }) => [styles.action, column, pressed && styles.pressed]}
            >
              <View testID="quick-action-circle" style={styles.circle}>
                <IconSymbol name={quick.icon} size={ICON.large} color={colors.green} />
              </View>
              {/* Every word fits its column (measured above): it wraps between words only. */}
              <Text variant="caption" style={styles.label}>
                {quick.label}
              </Text>
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: space.lg },
  flex: { flex: 1 },
  rows: { gap: GAP },
  hidden: { opacity: 0 },
  measure: { position: 'absolute', left: 0, top: 0, opacity: 0, flexDirection: 'row', flexWrap: 'wrap' },
  measureWord: { alignSelf: 'flex-start' },
  action: { alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH },
  pressed: { opacity: 0.7 },
  circle: {
    width: controlSize.circle.quick,
    height: controlSize.circle.quick,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { textAlign: 'center' },
}));
