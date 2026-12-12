// "Vote for man of the match" (decided by Panos, 30 November): on Home, like
// "Log the score", for each game whose vote is open to the player who
// played (get_my_motm_votes), and at the top of the match page. Vote opens
// the vote (the after-game screen).
import { router } from 'expo-router';
import { View } from 'react-native';

import { useTextScale } from '@/lib/use-text-scale';
import { TintCircle } from '@/components/home/tint-circle';
import { keepLastPair } from '@/components/match/log-score-card';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { t, useTranslation } from '@/lib/i18n';
import { formatMatchWhen } from '@/lib/match/format';
import { makeStyles } from '@/lib/theme';
import { sideName } from '@/lib/match/side-name';

export type VoteMotmCardProps = {
  matchId: string;
  /** The line under the title, e.g. "Bibs v Non-bibs · Sun 29 Nov · 19:00". */
  line: string;
  testID: string;
};

/** The game's line on Home: the sides and when it kicked off, in Cyprus time. */
export function voteLine(vote: { labelA: string; labelB: string; kickoffAt: string }): string {
  return t('match.teamsWhen', {
    teams: t('match.versus', { a: sideName(vote.labelA), b: sideName(vote.labelB) }),
    when: formatMatchWhen(vote.kickoffAt),
  });
}

export function VoteMotmCard({ matchId, line, testID }: VoteMotmCardProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { large } = useTextScale();
  return (
    <Card testID={testID}>
      <View style={[styles.row, large && styles.rowLarge]} testID={`${testID}-row`}>
        <View style={[styles.lead, large && styles.leadLarge]}>
          <TintCircle icon="star.fill" tone="night" />
          <View style={styles.text}>
            <Text variant="headline">{t('match.motm.voteTitle')}</Text>
            <Text variant="callout" tone="inkMuted" testID={`${testID}-line`}>
              {keepLastPair(line)}
            </Text>
          </View>
        </View>
        <Button
          label={t('match.motm.vote')}
          size="compact"
          onPress={() => router.push({ pathname: '/match/after-game', params: { id: matchId } })}
          accessibilityHint={line}
          testID={`${testID}-vote`}
        />
      </View>
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  // N4b-5a: from 120% text the Vote pill goes under the text; the line wraps, never cut.
  rowLarge: { flexDirection: 'column', alignItems: 'flex-start' },
  lead: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  leadLarge: { flex: 0, alignSelf: 'stretch' },
  text: { flex: 1, gap: space.xs },
}));
