// G4b: the Watch card (image 21), in a game you've run out of lives in. One
// reward video for one extra life in this game; the count is the server's,
// across all games today. The life arrives only from the server.
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { type RewardState, rewardUsedText } from '@/lib/games';
import { t, useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** N4b-5d: read when shown, in the language shown then. */
export function watchTitle(): string {
  return t('games.hub.watchTitle');
}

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
  const { t } = useTranslation();
  return (
    <Card testID={testID}>
      <View style={styles.row}>
        <View style={styles.words}>
          <Text variant="body">
            {t('games.hub.watchTitle')}
          </Text>
          <Text variant="callout" tone="inkMuted" tabular>
            {rewardUsedText(reward.usedToday, reward.perDay)}
          </Text>
        </View>
        <Button
          label={t('games.buttons.watch')}
          size="compact"
          accessibilityHint={t('games.hub.watchHint')}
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
