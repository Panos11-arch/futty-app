// The Rankings tab's night hero (images 14, 15 and 27; Futty Redesign 2,
// R4b): one inset night panel with the Team of the Week | Power ranking
// segment (the selected one filled green), the format chips (5-a-side, 6, 7,
// 9, 11; the selected one filled) and the "How it's picked" / "How it works"
// pill. Fixed: each view below scrolls itself.
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/chip';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { TEAM_FORMATS, type TeamFormat } from '@/lib/match/stats-api';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { formatLabel } from '@/lib/match/league-directory';

export type RankingsView = 'totw' | 'power';

/** "5-a-side" for the first chip ("5x5" in Greek), the number alone for the rest (image 14). */
export function formatChipLabel(format: TeamFormat): string {
  return format === TEAM_FORMATS[0] ? formatLabel(format) : format.split('-')[0];
}

export type RankingsHeaderProps = {
  view: RankingsView;
  onChangeView: (view: RankingsView) => void;
  format: TeamFormat;
  onChangeFormat: (format: TeamFormat) => void;
  onPressHow: () => void;
};

export function RankingsHeader({ view, onChangeView, format, onChangeFormat, onPressHow }: RankingsHeaderProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const how = view === 'totw' ? t('stats.rankings.header.howPicked') : t('stats.rankings.header.howWorks');
  return (
    <View style={[styles.outer, { paddingTop: insets.top + space.sm }]}>
      <View testID="rankings-hero" style={styles.bar}>
        <SegmentedControl<RankingsView>
          onDark
          accessibilityLabel={t('stats.rankings.header.label')}
          value={view}
          onChange={onChangeView}
          options={[
            { value: 'totw', label: t('stats.rankings.header.totw'), testID: 'rankings-totw' },
            { value: 'power', label: t('stats.rankings.header.power'), testID: 'rankings-power' },
          ]}
        />
        <View style={styles.row}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipScroll}>
            {TEAM_FORMATS.map((f) => (
              <Chip
                key={f}
                onDark
                label={formatChipLabel(f)}
                selected={f === format}
                onPress={() => onChangeFormat(f)}
                testID={`rankings-format-${f.split('-')[0]}`}
              />
            ))}
          </ScrollView>
          <Pressable
            testID="rankings-how"
            accessibilityRole="button"
            accessibilityLabel={how}
            hitSlop={(MIN_TOUCH - controlSize.chip) / 2}
            onPress={onPressHow}
            style={({ pressed }) => [styles.how, pressed && styles.pressed]}>
            <Text variant="callout" tone="onNight">
              {how}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  outer: { backgroundColor: colors.canvas, paddingHorizontal: space.lg, paddingBottom: space.sm },
  bar: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chipScroll: { flexGrow: 1, flexShrink: 1 },
  chips: { gap: space.sm, alignItems: 'center' },
  how: {
    minHeight: controlSize.chip,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
}));
