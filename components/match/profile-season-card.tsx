// S8 Profile tab, "This season" (image 19): the format picker ("All
// formats") and my_profile_season's numbers as rings (Futty Redesign 2, 06
// Profile), in image 19's order. Friendly games count here: these are the
// player's own stats. Every label is the same readable size: a long one
// ("Avg rating") wraps, never shrinks.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { ICON, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { StatRing, type StatRingTone } from '@/components/ui/stat-ring';
import { Text, useToneColour } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { formatLabel } from '@/lib/match/league-directory';
import { seasonTiles, type ProfileSeason } from '@/lib/match/profile-summary-api';
import type { Loadable } from '@/lib/match/use-match-result';
import { makeStyles } from '@/lib/theme';

export type ProfileSeasonCardProps = {
  state: Loadable<{ season: ProfileSeason }>;
  format: string | null;
  /** Every format the player has played this season, kept while a filter is on. */
  formats: string[];
  onFormat: (format: string | null) => void;
  onRetry: () => void;
};

/** 06 Profile: wins green, man of the match gold, Team of the Week blue; "–" is no data yet. */
const TONES: Record<string, StatRingTone> = {
  games: 'info',
  goals: 'green',
  assists: 'info',
  rating: 'warning',
  wins: 'green',
  motm: 'warning',
  totw: 'info',
  showedUp: 'green',
};

function ringTone(key: string, value: string): StatRingTone {
  return value === '–' ? 'neutral' : (TONES[key] ?? 'neutral');
}

export function ProfileSeasonCard({ state, format, formats, onFormat, onRetry }: ProfileSeasonCardProps) {
  const styles = useStyles();
  const [picking, setPicking] = useState(false);
  const chevron = useToneColour('inkMuted');
  const { t } = useTranslation();
  const allFormats = t('stats.profile.season.allFormats');
  const shown = format ? formatLabel(format) : allFormats;

  const choose = (next: string | null) => {
    setPicking(false);
    if (next !== format) onFormat(next);
  };

  return (
    <View style={styles.card} testID="profile-season">
      <View style={styles.header}>
        <Text variant="headline" accessibilityRole="header">
          {t('friends.sheet.thisSeason')}
        </Text>
        {formats.length > 0 ? (
          <Pressable
            testID="profile-season-format"
            accessibilityRole="button"
            accessibilityLabel={t('stats.profile.season.changeFormatLabel', { format: shown })}
            hitSlop={slopTo44(controlSize.chip)}
            onPress={() => setPicking(true)}
            style={({ pressed }) => [styles.picker, pressed && styles.pressed]}>
            <Text variant="callout">
              {shown}
            </Text>
            <IconSymbol name="chevron.down" size={ICON.small} color={chevron} />
          </Pressable>
        ) : null}
      </View>

      {state.status === 'loading' ? (
        <View style={styles.grid} testID="profile-season-skeleton">
          {Array.from({ length: 8 }, (_, i) => (
            <View key={i} style={styles.cell}>
              <SkeletonBlock width={RING} height={RING} rounded="pill" />
              <SkeletonText lines={1} variant="caption" />
            </View>
          ))}
        </View>
      ) : state.status === 'error' ? (
        <Banner tone="danger" message={t('stats.profile.season.loadFailed')} action={{ label: t('stats.profile.tryAgain'), onPress: onRetry }} />
      ) : (
        <View style={styles.grid}>
          {seasonTiles(state.season).map((t) => (
            <View key={t.key} testID="profile-season-cell" style={styles.cell}>
              <StatRing
                label={t.label}
                value={t.value}
                tone={ringTone(t.key, t.value)}
                testID={`profile-season-tile-${t.key}`}
              />
            </View>
          ))}
        </View>
      )}

      <Sheet visible={picking} onClose={() => setPicking(false)} title={t('leagues.events.format')}>
        {[null, ...formats].map((f) => (
          <ListRow
            key={f ?? 'all'}
            testID={`profile-season-format-${f ?? 'all'}`}
            title={f ? formatLabel(f) : allFormats}
            accessibilityRole="radio"
            accessibilityState={{ selected: f === format }}
            trailing={f === format ? <IconSymbol name="checkmark" size={ICON.small} color={chevron} /> : undefined}
            onPress={() => choose(f)}
          />
        ))}
      </Sheet>
    </View>
  );
}

/** StatRing's own size, for the skeleton. */
const RING = 64;

const useStyles = makeStyles(({ colors, hairline }) => ({
  card: { gap: space.md },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: controlSize.chip,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  // Four equal columns, straight on the canvas (06 Profile).
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg },
  cell: { width: '25%', alignItems: 'center', gap: space.xs },
  pressed: { opacity: 0.8 },
}));
