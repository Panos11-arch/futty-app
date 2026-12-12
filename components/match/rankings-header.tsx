// The Rankings tab's night hero (images 14, 15 and 27; Futty Redesign 2,
// R4b): one inset night panel with the Team of the Week | Power ranking
// segment (the selected one filled green), the format chips (5-a-side, 6, 7,
// 9, 11; the selected one filled) and the "How it's picked" / "How it works"
// pill. Fixed: each view below scrolls itself.
//
// Android bug hunt 12 Dec (bug 17): every chip reads alike through the shared
// format helper (5x5, 6x6, 7x7, 9x9 in Greek), and the "how" pill has its own
// line under the chips, so it never covers one; the chips get the full width
// and wrap (Android re-check, 12 December).
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/chip';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { TEAM_FORMATS, type TeamFormat } from '@/lib/match/stats-api';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { gameFormatLabel } from '@/lib/i18n/game-format';

export type RankingsView = 'totw' | 'power';

/** Every chip in the same words: "5-a-side" … "11-a-side" («5x5» … «11x11» in Greek). */
export function formatChipLabel(format: TeamFormat): string {
  return gameFormatLabel(format);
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
        {/* Android re-check (12 December): «11×11» was cut at the card's edge.
            The chips wrap onto a second line, so each is whole (my call). */}
        <View testID="rankings-format-chips" style={styles.chips}>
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
        </View>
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
  );
}

const useStyles = makeStyles(({ colors }) => ({
  outer: { backgroundColor: colors.canvas, paddingHorizontal: space.lg, paddingBottom: space.sm },
  bar: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', flexShrink: 0 },
  how: {
    alignSelf: 'flex-start',
    minHeight: controlSize.chip,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
}));
