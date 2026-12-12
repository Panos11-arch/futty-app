// Android bug hunt 12 Dec (bug 14): a result as two rows, each team with its
// own score ("E2E Android 1 FC … 1" over "E2E Android 2 FC … 2"), so a score
// never sits beside the other team. The player's own team (the server's own
// side, first) is bold when `ownFirst`. Each team still opens its page (S22
// b); a side with no team (Bibs / Non-bibs, a gone team) is plain text.
// Names wrap between words, never cut; the score keeps its own slot.
import { View } from 'react-native';

import { TeamNameLink } from '@/components/match/name-links';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { sideName } from '@/lib/match/side-name';
import { makeStyles } from '@/lib/theme';
import type { RecentResult } from '@/lib/use-recent-results';

/** The last two words of a name kept on one line ("1 FC"), so a wrapped
 *  name never leaves one word alone (the rule keepLastWords in
 *  lib/community-feed.ts follows; not imported, so this row stays light). */
function keepLastTwo(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return name.trim();
  const pair = `${words.at(-2)}\u00a0${words.at(-1)}`;
  return pair.length <= 10 ? [...words.slice(0, -2), pair].join(' ') : words.join(' ');
}

type Props = {
  result: RecentResult;
  /** The rows' testIDs: `${id}-home-row`, `${id}-home-score`, and the same for away. */
  id: string;
  /** The first row is the player's own team: bold. */
  ownFirst: boolean;
  testID?: string;
};

export function ResultTeamRows({ result, id, ownFirst, testID }: Props) {
  const styles = useStyles();
  const rows = [
    { key: 'home', teamId: result.homeTeamId, name: result.homeTeamName, score: result.homeScore, bold: ownFirst },
    { key: 'away', teamId: result.awayTeamId, name: result.awayTeamName, score: result.awayScore, bold: false },
  ] as const;
  return (
    <View testID={testID} style={styles.teams}>
      {rows.map((row) => (
        <View key={row.key} testID={`${id}-${row.key}-row`} style={styles.row}>
          <View style={styles.name}>
            <TeamNameLink
              teamId={row.teamId}
              name={keepLastTwo(sideName(row.name))}
              variant={row.bold ? 'headline' : 'body'}
              numberOfLines={0}
              testID={`${id}-${row.key}`}
            />
          </View>
          <Text variant={row.bold ? 'headline' : 'body'} tabular testID={`${id}-${row.key}-score`}>
            {String(row.score)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  teams: { flex: 1, gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  name: { flex: 1 },
}));
