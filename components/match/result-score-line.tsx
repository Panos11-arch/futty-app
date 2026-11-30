// S22 (b): a result as "A x–y B" where each team opens its page
// (TeamNameLink), for Account › Activity. A booking reads "You x–y"; a team
// with no id (gone: "Unknown team") is plain text.
import { View } from 'react-native';

import { TeamNameLink } from '@/components/match/name-links';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import type { RecentResult } from '@/lib/use-recent-results';

export function ResultScoreLine({ result }: { result: RecentResult }) {
  const styles = useStyles();
  if (result.kind === 'booking') {
    return (
      <Text variant="body" tabular>
        {`You ${result.homeScore}–${result.awayScore}`}
      </Text>
    );
  }
  const id = `activity-result-${result.key}`;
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
