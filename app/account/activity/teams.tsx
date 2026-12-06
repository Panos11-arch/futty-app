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
import { makeStyles } from '@/lib/theme';
import { useMyTeams } from '@/lib/use-my-teams';

export default function TeamsScreen() {
  const styles = useStyles();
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
            message="Could not load your teams."
            action={{ label: 'Try again', onPress: myTeams.reload }}
          />
        ) : null}
        {myTeams.status === 'ready' && myTeams.teams.length === 0 ? (
          <EmptyState icon="shield.fill" message="You’re not on a team yet." />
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
                accessibilityLabel={`${team.name}, ${role === 'captain' ? 'Captain' : role === 'substitute' ? 'Substitute' : 'Player'}${team.city ? `, ${team.city}` : ''}, ${team.played} played, ${team.won} won, ${team.drawn} drawn, ${team.lost} lost`}
                subtitle={`${role === 'captain' ? 'Captain' : role === 'substitute' ? 'Substitute' : 'Player'}${team.city ? ` · ${team.city}` : ''}`}
                leading={{ circle: <IconCircle icon="shield.fill" tone="night" testID={`team-${team.id}-circle`} /> }}
                trailing={
                  <FactPill testID={`team-${team.id}-record`} label={`${team.played}P ${team.won}W ${team.drawn}D ${team.lost}L`} />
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

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl },
  rows: { gap: space.sm },
}));
