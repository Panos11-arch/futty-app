import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { NightHeader } from '@/components/match/night-header';
import { Button } from '@/components/ui/button';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { areaLabel, competitionBadge, competitionName, formatLabel, normaliseScope } from '@/lib/match/league-directory';
import { tournamentBadge } from '@/lib/match/tournament-api';
import { makeStyles, useTheme } from '@/lib/theme';

type Params = { kind?: string; name?: string; scope?: string; format?: string; teams?: string };

// Android re-check (12 December): opened from Home, the page sits alone in the
// hidden leagues stack, so back went Home. dismissTo goes back to the Leagues
// screen when it is in the stack and otherwise opens it in this page's place.
function backToLeagues() {
  router.dismissTo('/leagues');
}

/**
 * S9: a league with no season in sign-up or running (image 16), or a
 * tournament before its sign-up opens (image 17, used by S10A): name, area
 * and format, one line, and Back to leagues.
 */
export default function ComingSoonScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const tournament = params.kind === 'tournament';
  const scope = normaliseScope(params.scope ?? '');
  const format = params.format ?? '';
  const area = areaLabel(scope);
  const name = params.name || competitionName(scope, format);
  const teams = tournament && params.teams ? tCount('leagues.comingSoon.teams', Number(params.teams)) : null;
  const kind = t(tournament ? 'leagues.comingSoon.formatTournament' : 'leagues.comingSoon.formatLeague', { format: formatLabel(format) });
  const facts = [area, kind, teams].filter((f): f is string => !!f);

  return (
    <View testID="coming-soon-screen" style={styles.screen}>
      <NightHeader
        title={name}
        facts={facts}
        badge={tournament ? tournamentBadge(name) : competitionBadge(scope || name, format)}
        back={{ label: t('leagues.back'), onPress: backToLeagues, testID: 'coming-soon-header-back' }}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <View testID="coming-soon-card" style={styles.card}>
          <View testID="coming-soon-icon" style={styles.icon}>
            <IconSymbol name="trophy.fill" size={ICON.regular} color={colors.green} />
          </View>
          <Text variant="title" accessibilityRole="header">
            {t('leagues.comingSoon.title')}
          </Text>
          <Text variant="body" tone="inkMuted" style={styles.line}>
            {t(tournament ? 'leagues.comingSoon.signUpNotOpen' : 'leagues.comingSoon.leagueNotStarted')}
          </Text>
          <Button label={t('leagues.backToLeagues')} variant="secondary" size="md" onPress={backToLeagues} testID="coming-soon-back" />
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
