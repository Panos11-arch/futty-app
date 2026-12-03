// The Grid for two on the hub and Home (Futty Games v2, decided by Panos, 30 November
// 2026): "Play a friend" (one phone, passed) and "Play the bot". Not a daily
// game: no lives, no streak, no leaderboard.
import { router } from 'expo-router';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { GRID_DUO_ROUTE } from '@/lib/games';
import type { DuoMode } from '@/lib/games-duo';
import { makeStyles, useTheme } from '@/lib/theme';

import { markSize, useTextScale } from './use-text-scale';

const TILE = space.xxl + space.lg;

/** Each place it shows has its own testIDs: "games-duo" on the hub. */
export function DuoCard({ testID }: { testID: string }) {
  const styles = useStyles();
  const { type } = useTheme();
  const { scale } = useTextScale();
  const open = (mode: DuoMode) => router.push({ pathname: GRID_DUO_ROUTE, params: { mode } });
  return (
    <Card testID={`${testID}-card`}>
      <View style={styles.stack}>
        <View style={styles.row}>
          <View style={styles.tile}>
            <Text variant="title" style={[styles.mark, markSize(scale, type.title)]} accessible={false}>
              XO
            </Text>
          </View>
          <Text variant="headline" accessibilityRole="header" style={styles.title}>
            Grid for two
          </Text>
        </View>
        <View style={styles.buttons}>
          <Button label="Play a friend" variant="secondary" size="compact" onPress={() => open('friend')} testID={`${testID}-friend`} />
          <Button label="Play the bot" variant="secondary" size="compact" onPress={() => open('bot')} testID={`${testID}-bot`} />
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
