// A team's power ranking position in each format where it is listed (S15;
// match-record.md decision 1m), on the team page.
// Hidden when the team is listed nowhere. A row opens Rankings → Power
// ranking in that format.
// R4c (Futty Redesign 2): it sits on the team page's night hero, one
// translucent pill per format.
// Android retest (14 December): «5×5 #4 · 980» read like a second team
// level. Each pill now names the ranking in one label, «Δυναμικότητα 5x5:
// #4 · 980 πόντοι» / "Power ranking 5-a-side: #4 · 980 points", spoken the
// same way. It replaces the caption above the pills (my call). The format is
// gameFormatLabel's; the position and points are the server's, as sent.
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { formatPoints } from '@/lib/match/power-ranking-api';
import { useTeamPowerRanking } from '@/lib/match/use-stats';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { makeStyles } from '@/lib/theme';

export function TeamPowerRanking({ teamId }: { teamId: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const ranking = useTeamPowerRanking(teamId);
  if (ranking.status === 'loading') return null;
  if (ranking.status === 'ready' && ranking.rows.length === 0) return null;
  return (
    <View style={styles.section} testID="team-power-ranking">
      {ranking.status === 'error' ? (
        <Banner tone="danger" message={t('stats.teams.power.error')} action={{ label: t('ui.tryAgain'), onPress: ranking.reload }} />
      ) : (
        <View style={styles.pills}>
          {ranking.rows.map((r) => {
            const values = { format: gameFormatLabel(r.format), rank: r.rank };
            const points = Number(formatPoints(r.points));
            return (
              <Pressable
                key={r.format}
                testID={`team-power-ranking-${r.format.split('-')[0]}`}
                accessibilityRole="button"
                accessibilityLabel={tCount('stats.teams.power.spoken', points, values)}
                hitSlop={(MIN_TOUCH - controlSize.chip) / 2}
                onPress={() => router.push({ pathname: '/rankings', params: { view: 'power', format: r.format } })}
                style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
                <Text variant="callout" tone="onNight" tabular style={styles.label}>
                  {tCount('stats.teams.power.pill', points, values)}
                </Text>
              </Pressable>
            );
          })}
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
  /** One label that wraps between words at large text; never cut. */
  label: { flexShrink: 1, textAlign: 'center' },
  pressed: { opacity: 0.7 },
}));
