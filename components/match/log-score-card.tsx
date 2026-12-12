// Home's "Log the score" (spec 15 section 0.6, image 01): one card per game
// that still needs the viewer's score as its captain, or whose captains'
// scores differ. Log opens the logging screens.
// N4b-5a (Anghelo, 9 December): the teams line wraps between words, never
// cut (a Greek side name is longer), and from 120% text the Log pill moves
// under the text, as the layout rules say.
import { router } from 'expo-router';
import { View } from 'react-native';

import { useTextScale } from '@/lib/use-text-scale';
import { TintCircle } from '@/components/home/tint-circle';
import { WhenPill } from '@/components/home/when-pill';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { formatMatchWhen } from '@/lib/match/format';
import type { MatchToLog } from '@/lib/match/log-score-api';
import { makeStyles } from '@/lib/theme';
import { sideName } from '@/lib/match/side-name';

/** The longest last pair of words kept together on the teams line: at 100%
 *  the text column is about 135 pt, and 16 letters of callout measure under
 *  it, so the pair never splits inside a word. */
const KEEP_MAX = 16;

/** "Σαλιάρες - Χωρίς σαλιάρες" with a non-breaking space before the last
 *  word, so it never sits alone on the second line. */
export function keepLastPair(text: string): string {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return words.join('');
  const pair = words.slice(-2).join('\u00a0');
  return [...words.slice(0, -2), pair.length <= KEEP_MAX ? pair : words.slice(-2).join(' ')].join(' ');
}

export function LogScoreCard({ match }: { match: MatchToLog }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { large } = useTextScale();
  const title = match.state === 'mismatch' ? t('match.log.scoresDiffer') : t('match.logTheScore');
  const teams = t('match.versus', { a: sideName(match.labelA), b: sideName(match.labelB) });
  const when = formatMatchWhen(match.kickoffAt);
  const line = t('match.teamsWhen', { teams, when });
  return (
    <Card testID={`log-score-card-${match.matchId}`} style={styles.card}>
      <View style={[styles.row, large && styles.rowLarge]} testID={`log-score-card-row-${match.matchId}`}>
        <View style={[styles.lead, large && styles.leadLarge]}>
          <TintCircle icon="pencil" tone="night" />
          <View style={styles.text}>
            <Text variant="headline">{title}</Text>
            <Text variant="callout" tone="inkMuted" testID={`log-score-card-teams-${match.matchId}`}>
              {keepLastPair(teams)}
            </Text>
          </View>
        </View>
        <Button
          label={t('match.log.log')}
          size="compact"
          onPress={() => router.push({ pathname: '/match/after-game', params: { id: match.matchId } })}
          accessibilityHint={line}
          testID={`home-log-score-${match.matchId}`}
        />
      </View>
      <WhenPill label={when} />
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  card: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  // From 120% text: the pill goes under the text, which keeps the full width.
  rowLarge: { flexDirection: 'column', alignItems: 'flex-start' },
  lead: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  leadLarge: { flex: 0, alignSelf: 'stretch' },
  text: { flex: 1, gap: space.xs },
}));
