import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { SkeletonText } from '@/components/ui/skeleton';
import { FactPill, IconCircle } from '@/components/venue/venue-parts';
import { space } from '@/constants/futty-theme';
import { cityLabel } from '@/lib/city-label';
import { t, useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { type MyTeam, useMyTeams } from '@/lib/use-my-teams';

export default function TeamsScreen() {
  const styles = useStyles();
  useTranslation();
  const myTeams = useMyTeams();

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {myTeams.status === 'loading' ? (
          <Card testID="teams-skeleton">
            <SkeletonText lines={3} />
          </Card>
        ) : null}
        {myTeams.status === 'error' ? (
          <Banner
            tone="danger"
            message={t('account.activity.teamsFailed')}
            action={{ label: t('ui.tryAgain'), onPress: myTeams.reload }}
          />
        ) : null}
        {myTeams.status === 'ready' && myTeams.teams.length === 0 ? (
          <EmptyState icon="shield.fill" message={t('account.activity.noTeams')} />
        ) : null}
        {myTeams.status === 'ready' && myTeams.teams.length > 0 ? (
          // R5c part 2 (image 25, look only): a pill row per team, the record
          // in a grey pill with the same words.
          <View style={styles.rows}>
            {myTeams.teams.map(({ team, role }) => (
              <ListRow
                key={team.id}
                variant="pill"
                title={team.name}
                accessibilityLabel={teamLabel(team, role)}
                subtitle={team.city ? t('account.activity.teamSubtitle', { role: roleName(role), city: cityLabel(team.city) }) : roleName(role)}
                leading={{ circle: <IconCircle icon="shield.fill" tone="night" testID={`team-${team.id}-circle`} /> }}
                trailing={
                  <FactPill
                    testID={`team-${team.id}-record`}
                    label={t('account.activity.record', {
                      played: team.played,
                      won: team.won,
                      drawn: team.drawn,
                      lost: team.lost,
                    })}
                  />
                }
                chevron
                onPress={() => router.push({ pathname: '/(tabs)/team', params: { teamId: team.id } })}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Captain is EFEK's word (efek.captain); Substitute and Player are the
 *  Teams screen's own, neutral in Greek (Αναπληρωματικός/ή, Μέλος). */
function roleName(role: MyTeam['role']): string {
  if (role === 'captain') return t('efek.captain');
  if (role === 'substitute') return t('account.activity.substitute');
  return t('account.activity.player');
}

/** The row for VoiceOver: the record in full words, not P W D L. */
function teamLabel(team: MyTeam['team'], role: MyTeam['role']): string {
  const values = {
    name: team.name,
    role: roleName(role),
    city: team.city ? cityLabel(team.city) : team.city,
    played: team.played,
    won: team.won,
    drawn: team.drawn,
    lost: team.lost,
  };
  return team.city ? t('account.activity.teamLabel', values) : t('account.activity.teamNoCityLabel', values);
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl },
  rows: { gap: space.sm },
}));
