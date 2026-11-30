// S22 (b): a result as "A x–y B" where each team opens its page
// (TeamNameLink), for Account › Activity and Home's Recent results. A team
// with no id (a pickup side, or gone: "Unknown team") is plain text. Results
// come from the match system since 30 November, so there is no "You x–y"
// booking line any more.
import { View } from 'react-native';

import { TeamNameLink } from '@/components/match/name-links';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import type { RecentResult } from '@/lib/use-recent-results';

export function ResultScoreLine({ result, idPrefix = 'activity-result' }: { result: RecentResult; idPrefix?: string }) {
  const styles = useStyles();
  const id = `${idPrefix}-${result.key}`;
  return (
    <View style={styles.line}>
      <TeamNameLink teamId={result.homeTeamId} name={result.homeTeamName} testID={`${id}-home`} />
      <Text variant="body" tabular>
        {`${result.homeScore}–${result.awayScore}`}
      </Text>
      <TeamNameLink teamId={result.awayTeamId} name={result.awayTeamName} testID={`${id}-away`} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs },
}));
