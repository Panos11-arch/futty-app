// E1 decision 11: "Teams signed up", which everyone signed in can see: each
// team's badge, name, captain (named as get_public_profile names him; nobody
// across a block or for a hidden minor) and "[n] of 18" or Team completed.
// My own team opens its page; other teams' pages are their players' only.
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { EfekRow, EndPill } from '@/components/match/efek-row';
import { TeamBadge } from '@/components/match/team-badge';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { controlSize, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { efekTeamHref, type EfekTeamRow } from '@/lib/match/efek-api';
import { makeStyles } from '@/lib/theme';

export function EfekTeams({ teams, myTeamId }: { teams: EfekTeamRow[]; myTeamId: string | null }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Card style={styles.card} testID="efek-teams">
      <Text variant="headline" accessibilityRole="header">
        {t('efek.teamsTitle')}
      </Text>
      {teams.length === 0 ? (
        <Text variant="callout" tone="inkMuted" testID="efek-teams-empty">
          {t('efek.noTeams')}
        </Text>
      ) : (
        teams.map((team) => {
          const row = (
            <EfekRow
              testID={`efek-team-${team.id}`}
              leading={<TeamBadge name={team.name} kitColour={team.kitColour} size={controlSize.circle.md} />}
              title={team.name}
              subtitle={team.captainName ? t('efek.captainOf', { name: team.captainName }) : null}
              end={
                team.complete ? (
                  <EndPill label={t('efek.teamCompleted')} tone="positive" testID={`efek-team-${team.id}-complete`} />
                ) : (
                  <EndPill
                    label={t('efek.countOf', { accepted: team.accepted, max: team.maxPlayers })}
                    testID={`efek-team-${team.id}-count`}
                  />
                )
              }
            />
          );
          return team.id === myTeamId ? (
            <Pressable
              key={team.id}
              accessibilityRole="button"
              accessibilityLabel={t('efek.openTeamName', { team: team.name })}
              testID={`efek-team-${team.id}-open`}
              onPress={() => router.push(efekTeamHref(team.id))}>
              {row}
            </Pressable>
          ) : (
            <View key={team.id}>{row}</View>
          );
        })
      )}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  card: { gap: space.sm },
}));
