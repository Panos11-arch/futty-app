// The Grid for two on the hub and Home (Futty Games v2, decided by Panos, 30 November
// 2026): "Play a friend" (one phone, passed) and "Play the bot". Not a daily
// game: no lives, no streak, no leaderboard.
import { router } from 'expo-router';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { Feature } from '@/components/ui/feature-colours';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { GRID_DUO_ROUTE } from '@/lib/games';
import type { DuoMode } from '@/lib/games-duo';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { markSize, useTextScale } from '@/lib/use-text-scale';

const TILE = space.xxl + space.lg;

/** Each place it shows has its own testIDs: "games-duo" on the hub. */
export function DuoCard({ testID, feature }: { testID: string; /** Home: its section's hairline; the hub has none. */ feature?: Feature }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { type } = useTheme();
  const { scale } = useTextScale();
  const open = (mode: DuoMode) => router.push({ pathname: GRID_DUO_ROUTE, params: { mode } });
  return (
    <Card testID={`${testID}-card`} feature={feature}>
      <View style={styles.stack}>
        <View style={styles.row}>
          <View style={styles.tile}>
            <Text variant="title" style={[styles.mark, markSize(scale, type.title)]} accessible={false}>
              XO
            </Text>
          </View>
          <Text variant="headline" accessibilityRole="header" style={styles.title}>
            {t('games.duo.title')}
          </Text>
        </View>
        <View style={styles.buttons}>
          <Button label={t('games.duo.playFriend')} variant="secondary" size="compact" onPress={() => open('friend')} testID={`${testID}-friend`} />
          <Button label={t('games.duo.playBot')} variant="secondary" size="compact" onPress={() => open('bot')} testID={`${testID}-bot`} />
        </View>
      </View>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  stack: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Green text only on night (spec 15).
  mark: { color: colors.green },
  title: { flex: 1 },
  buttons: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
}));
