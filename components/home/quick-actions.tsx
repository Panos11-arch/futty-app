// Home's four quick actions. Nothing that loads sits above them, so they never
// move under a finger. "Join an event" opens the events list (S10B).
//
// 9A Futty Night (spec 15 section 0.2.1): a 2×2 grid of feature tiles. Each
// tile is its feature's Soft with a hairline in its Line and the card radius,
// the icon in the feature's colour and the label in ink. Book is pitches,
// Find a match matches, Leagues leagues and Event events. No green: that is
// for the main action only.
//
// N4b-2: a label wraps between words only, so the layout is chosen from the
// widest single word, measured in a hidden copy before anything shows (layout
// lesson 9): two by two while every word fits inside a half-row tile, else one
// pill row each with its feature circle in front (Greek "Πρωταθλήματα" at
// 200%). The order and testIDs never change.
import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { type LayoutChangeEvent, Pressable, View } from 'react-native';

import { TintCircle } from '@/components/home/tint-circle';
import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import type { IconSymbolName } from '@/components/ui/icon-mapping';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { t, useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

/** label is read in the app's language each time it's shown (N4b-2). */
export type QuickAction = { readonly label: string; icon: IconSymbolName; feature: Feature; href: Href; testID: string };

const action = ({ key, ...rest }: Omit<QuickAction, 'label'> & { key: string }): QuickAction => ({
  get label() {
    return t(key);
  },
  ...rest,
});

export const QUICK_ACTIONS: QuickAction[] = [
  // tab-book is kept from before S2 (Maestro: .maestro/subflows/open-tab.yaml).
  // Its Greek is Help's (help.faq.bookA) and the Book screen's title.
  action({ key: 'home.actions.book', icon: 'calendar', feature: 'pitches', href: '/book', testID: 'tab-book' }),
  action({
    key: 'home.actions.findMatch',
    icon: 'soccerball',
    feature: 'matches',
    href: { pathname: '/squads', params: { view: 'players' } },
    testID: 'home-action-find-match',
  }),
  action({ key: 'home.actions.leagues', icon: 'trophy.fill', feature: 'leagues', href: '/leagues', testID: 'home-action-leagues' }),
  action({ key: 'home.actions.event', icon: 'flag.fill', feature: 'events', href: '/events', testID: 'home-action-event' }),
];

export type QuickLayout = 'two' | 'rows';

/** The gap between two tiles, and between two rows of them. */
const GAP = space.sm;

/** A tile's padding on each side: its label has the half-row less this twice. */
export const QUICK_TILE_PADDING = space.md;

/** Two by two while the widest word fits inside a half-row tile, else a row each. */
export function quickLayout(rowWidth: number, widestWord: number): QuickLayout {
  if (widestWord <= (rowWidth - GAP) / 2 - 2 * QUICK_TILE_PADDING) return 'two';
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
  const layout = ready ? quickLayout(rowWidth, Math.max(...toMeasure.map((word) => widths[word]))) : 'two';
  // Half the row each; before the row is measured, two equal ones.
  const column = rowWidth > 0 ? { width: (rowWidth - GAP) / 2 } : styles.half;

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
        {QUICK_ACTIONS.map((quick) => {
          const look = FEATURE_LOOK[quick.feature];
          return layout === 'rows' ? (
            <ListRow
              key={quick.testID}
              variant="pill"
              testID={quick.testID}
              title={quick.label}
              leading={{ circle: <TintCircle icon={quick.icon} tone={quick.feature} /> }}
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
              style={({ pressed }) => [
                styles.tile,
                column,
                { backgroundColor: colors[look.soft], borderColor: colors[look.line] },
                pressed && styles.pressed,
              ]}>
              <View testID="quick-action-tile-icon">
                <IconSymbol name={quick.icon} size={ICON.large} color={colors[look.ink]} />
              </View>
              {/* Every word fits inside the tile (measured above): it wraps between words only. */}
              <Text variant="caption">{quick.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ hairline }) => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  half: { width: '48%' },
  rows: { gap: GAP },
  hidden: { opacity: 0 },
  measure: { position: 'absolute', left: 0, top: 0, opacity: 0, flexDirection: 'row', flexWrap: 'wrap' },
  measureWord: { alignSelf: 'flex-start' },
  tile: {
    alignItems: 'flex-start',
    gap: space.sm,
    minHeight: MIN_TOUCH,
    padding: QUICK_TILE_PADDING,
    borderRadius: radius.card,
    borderWidth: hairline,
  },
  pressed: { opacity: 0.7 },
}));
