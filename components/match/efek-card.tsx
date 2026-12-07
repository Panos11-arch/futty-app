// E1 decision 11: the EFEK tournament's night hero in Leagues › Tournaments
// (Futty Redesign 2, image 20, phone 1): its name, one fact per translucent
// pill (Coming soon, 11 to 18 players, One team per name) and Sign up your
// team while sign-up is open. A player already in a team opens it instead
// (my call). Every number comes from the server. The button fits its label:
// full width is only for a screen's pinned main action (common rules 8).
import { router } from 'expo-router';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { efekTeamHref, type EfekTournament } from '@/lib/match/efek-api';
import { makeStyles } from '@/lib/theme';

export function EfekCard({ tournament }: { tournament: EfekTournament }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const facts = [
    tournament.comingSoon ? t('efek.comingSoon') : null,
    t('efek.playersRange', { min: tournament.minPlayers, max: tournament.maxPlayers }),
    t('efek.oneTeamPerName'),
  ].filter((f): f is string => !!f);
  const myTeamId = tournament.myTeamId;

  return (
    <View style={styles.hero} testID="efek-card">
      <Text variant="title" tone="onNight" accessibilityRole="header" testID="efek-card-title">
        {tournament.name}
      </Text>
      <View style={styles.pills}>
        {facts.map((fact) => (
          <View key={fact} style={styles.pill} accessible accessibilityLabel={fact}>
            <Text variant="caption" tone="onNight">
              {fact}
            </Text>
          </View>
        ))}
      </View>
      {myTeamId ? (
        <Button
          testID="efek-card-open-team"
          label={t('efek.openTeam')}
          size="lg"
          onPress={() => router.push(efekTeamHref(myTeamId))}
        />
      ) : tournament.signUpOpen ? (
        <Button
          testID="efek-card-sign-up"
          label={t('efek.signUp')}
          size="lg"
          onPress={() => router.push('/leagues/efek/sign-up')}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  pill: {
    backgroundColor: colors.onNightPill,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    maxWidth: '100%',
  },
}));
