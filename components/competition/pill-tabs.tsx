// A row of tab pills that scrolls sideways (Futty Redesign 2, R4b): the
// competition page's Overview | Matches | Standings | … tabs. The same look
// as components/ui SegmentedControl (a surface pill track, the selected tab
// filled), which can't scroll. Each slot is as wide as its own label at the
// current text size and selecting only changes colours, so nothing moves.
// Labels stay on one line and are never cut: the row scrolls instead.
import { Pressable, ScrollView, View } from 'react-native';

import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

export type PillTab<T extends string> = {
  value: T;
  label: string;
  /** What VoiceOver reads when it differs from the label ("Player stats, Premium"). */
  accessibilityLabel?: string;
  icon?: IconSymbolName;
  testID?: string;
};

export type PillTabsProps<T extends string> = {
  tabs: PillTab<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  testID?: string;
};

export function PillTabs<T extends string>({ tabs, value, onChange, accessibilityLabel, testID }: PillTabsProps<T>) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <ScrollView
      testID={testID}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      contentContainerStyle={styles.content}>
      <View style={styles.track}>
        {tabs.map((t) => {
          const selected = t.value === value;
          return (
            <Pressable
              key={t.value}
              testID={t.testID}
              accessibilityRole="tab"
              accessibilityLabel={t.accessibilityLabel ?? t.label}
              accessibilityState={{ selected }}
              hitSlop={SLOP}
              onPress={() => {
                if (!selected) onChange(t.value);
              }}
              style={[styles.tab, selected && styles.selected]}>
              <Text variant="callout" tone="muted" style={selected ? styles.selectedLabel : undefined}>
                {t.label}
              </Text>
              {t.icon ? <IconSymbol name={t.icon} size={ICON.small} color={selected ? colors.onSelected : colors.muted} /> : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** Tabs are chip height; the track's padding and this slop make the hit area 44. */
const SLOP = { top: (MIN_TOUCH - controlSize.chip) / 2, bottom: (MIN_TOUCH - controlSize.chip) / 2 };

const useStyles = makeStyles(({ colors, hairline }) => ({
  content: { paddingHorizontal: space.lg },
  track: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    borderRadius: radius.pill,
    padding: space.xs,
    gap: space.xs,
  },
  tab: {
    flexDirection: 'row',
    gap: space.xs,
    minHeight: controlSize.chip,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.selectedFill },
  selectedLabel: { color: colors.onSelected },
}));
