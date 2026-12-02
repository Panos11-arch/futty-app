// "Vote for man of the match" (decided by Panos, 30 November): on Home, like
// "Log the score", for each game whose vote is open to the player who
// played (get_my_motm_votes), and at the top of the match page. Vote opens
// the vote (the after-game screen).
import { router } from 'expo-router';
import { View } from 'react-native';

import { TintCircle } from '@/components/home/tint-circle';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { formatMatchWhen } from '@/lib/match/format';
import { makeStyles } from '@/lib/theme';

export type VoteMotmCardProps = {
  matchId: string;
  /** The line under the title, e.g. "Bibs v Non-bibs · Sun 29 Nov · 19:00". */
  line: string;
  testID: string;
};

/** The game's line on Home: the sides and when it kicked off, in Cyprus time. */
export function voteLine(vote: { labelA: string; labelB: string; kickoffAt: string }): string {
  return `${vote.labelA} v ${vote.labelB} · ${formatMatchWhen(vote.kickoffAt)}`;
}

export function VoteMotmCard({ matchId, line, testID }: VoteMotmCardProps) {
  const styles = useStyles();
  return (
    <Card testID={testID}>
      <View style={styles.row}>
        <TintCircle icon="star.fill" tone="night" />
        <View style={styles.text}>
          <Text variant="headline">Vote for man of the match</Text>
          <Text variant="callout" tone="inkMuted" numberOfLines={1}>
            {line}
          </Text>
        </View>
        <Button
          label="Vote"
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
  text: { flex: 1, gap: space.xs },
}));
