// G4b: the Watch card (image 21), in a game you've run out of lives in. One
// reward video for one extra life in this game; the count is the server's,
// across all games today. The life arrives only from the server.
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { type RewardState, rewardUsedText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

export const WATCH_TITLE = 'Watch a short video for 1 extra life';

export function WatchCard({
  reward,
  busy,
  onWatch,
  testID,
  watchTestID,
}: {
  reward: RewardState;
  busy: boolean;
  onWatch: () => void;
  testID: string;
  watchTestID: string;
}) {
  const styles = useStyles();
  return (
    <Card tone="night" testID={testID}>
      <View style={styles.row}>
        <View style={styles.words}>
          <Text variant="body" tone="onNight">
            {WATCH_TITLE}
          </Text>
          <Text variant="callout" tone="onNightMuted" tabular>
            {rewardUsedText(reward.usedToday, reward.perDay)}
          </Text>
        </View>
        <Button
          label="Watch"
          size="compact"
          accessibilityHint="Plays a short video for 1 extra life in this game"
          onPress={onWatch}
          loading={busy}
          disabled={busy}
          testID={watchTestID}
        />
      </View>
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  words: { flex: 1, gap: space.xs },
}));
