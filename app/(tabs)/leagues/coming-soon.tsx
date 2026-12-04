import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { NightHeader } from '@/components/match/night-header';
import { Button } from '@/components/ui/button';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { competitionBadge, competitionName, ISLAND_WIDE, normaliseScope, scopeLabel } from '@/lib/match/league-directory';
import { tournamentBadge } from '@/lib/match/tournament-api';
import { makeStyles, useTheme } from '@/lib/theme';

type Params = { kind?: string; name?: string; scope?: string; format?: string; teams?: string };

/** Back to the Leagues screen, or open it when this was the first screen. */
function backToLeagues() {
  if (router.canGoBack()) router.back();
  else router.replace('/leagues');
}

/**
 * S9: a league with no season in sign-up or running (image 16), or a
 * tournament before its sign-up opens (image 17, used by S10A): name, area
 * and format, one line, and Back to leagues.
 */
export default function ComingSoonScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const params = useLocalSearchParams<Params>();
  const tournament = params.kind === 'tournament';
  const scope = normaliseScope(params.scope ?? '');
  const format = params.format ?? '';
  const area = scope === ISLAND_WIDE ? 'Island-wide' : scopeLabel(scope);
  const name = params.name || competitionName(scope, format);
  const teams = tournament && params.teams ? `${params.teams} teams` : null;
  const facts = [area, `${format} ${tournament ? 'tournament' : 'league'}`, teams].filter((f): f is string => !!f);

  return (
    <View testID="coming-soon-screen" style={styles.screen}>
      <NightHeader
        title={name}
        facts={facts}
        badge={tournament ? tournamentBadge(name) : competitionBadge(scope || name, format)}
        back={{ label: 'Leagues', onPress: backToLeagues, testID: 'coming-soon-header-back' }}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <View testID="coming-soon-card" style={styles.card}>
          <View testID="coming-soon-icon" style={styles.icon}>
            <IconSymbol name="trophy.fill" size={ICON.regular} color={colors.green} />
          </View>
          <Text variant="title" accessibilityRole="header">
            Coming soon
          </Text>
          <Text variant="body" tone="inkMuted" style={styles.line}>
            {tournament
              ? 'Sign-up hasn’t opened yet.'
              : 'This league hasn’t started yet.'}
          </Text>
          <Button label="Back to leagues" variant="secondary" size="md" onPress={backToLeagues} testID="coming-soon-back" />
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  body: { padding: space.lg },
  card: { alignItems: 'center', gap: space.md, padding: space.xl, borderRadius: radius.card, backgroundColor: colors.surface },
  icon: {
    width: controlSize.circle.quick,
    height: controlSize.circle.quick,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { textAlign: 'center' },
}));
