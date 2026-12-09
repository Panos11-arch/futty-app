// A team's power ranking position in each format where it is listed (S15;
// match-record.md decision 1m), on the team page: "5-a-side · #3 · 1012".
// Hidden when the team is listed nowhere. A row opens Rankings → Power
// ranking in that format.
// R4c (Futty Redesign 2): it sits on the team page's night hero, one
// translucent pill per format.
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { formatPoints } from '@/lib/match/power-ranking-api';
import { useTeamPowerRanking } from '@/lib/match/use-stats';
import { useTranslation } from '@/lib/i18n';
import { formatLabel } from '@/lib/match/league-directory';
import { makeStyles } from '@/lib/theme';

export function TeamPowerRanking({ teamId }: { teamId: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const ranking = useTeamPowerRanking(teamId);
  if (ranking.status === 'loading') return null;
  if (ranking.status === 'ready' && ranking.rows.length === 0) return null;
  return (
    <View style={styles.section} testID="team-power-ranking">
      <Text variant="caption" tone="onNightMuted">
        {t('stats.teams.power.title')}
      </Text>
      {ranking.status === 'error' ? (
        <Banner tone="danger" message={t('stats.teams.power.error')} action={{ label: t('match.tryAgain'), onPress: ranking.reload }} />
      ) : (
        <View style={styles.pills}>
          {ranking.rows.map((r) => (
            <Pressable
              key={r.format}
              testID={`team-power-ranking-${r.format.split('-')[0]}`}
              accessibilityRole="button"
              accessibilityLabel={t('stats.teams.power.spoken', { format: formatLabel(r.format), rank: r.rank, points: formatPoints(r.points) })}
              hitSlop={(MIN_TOUCH - controlSize.chip) / 2}
              onPress={() => router.push({ pathname: '/rankings', params: { view: 'power', format: r.format } })}
              style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
              <Text variant="callout" tone="onNightMuted">
                {formatLabel(r.format)}
              </Text>
              <Text variant="callout" tone="onNight" tabular>
                {`#${r.rank} · ${formatPoints(r.points)}`}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.xs, alignItems: 'center', alignSelf: 'stretch' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
  pill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    // With wrap on, the line sits at the top unless it is centred too
    // (Panos's phone check, 4 December: space under the text).
    alignItems: 'center',
    alignContent: 'center',
    justifyContent: 'center',
    gap: space.xs,
    minHeight: controlSize.chip,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
  },
  pressed: { opacity: 0.7 },
}));
