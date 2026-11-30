// Futty Games v2 (decided by Panos, 30 November 2026): the wrong guesses,
// SofaScore-style: a card per guess with a red cross, the footballer's flag
// and their name ("Ronaldo (Brazil)" when two share it). Guess the player,
// Career path and Grid.
import { View } from 'react-native';

import { Card } from '@/components/ui/card';
import { Flag } from '@/components/ui/flag';
import { ResultIcon } from '@/components/ui/result-icon';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import type { Footballer } from '@/lib/dream-teams';
import { footballerName } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

const FLAG = space.xl;

export function WrongGuesses({ guesses, testID, rowTestID }: { guesses: Footballer[]; testID: string; rowTestID: string }) {
  const styles = useStyles();
  if (guesses.length === 0) return null;
  return (
    <View style={styles.list} testID={testID}>
      <Text variant="headline" accessibilityRole="header">
        Wrong guesses
      </Text>
      {guesses.map((g) => (
        <Card key={g.id} testID={rowTestID}>
          <View style={styles.row}>
            <ResultIcon correct={false} />
            <Flag code={g.countryCode} size={FLAG} accessibilityLabel={g.nationality ?? undefined} />
            <Text variant="headline" style={styles.name} numberOfLines={2}>
              {footballerName(g)}
            </Text>
          </View>
        </Card>
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  list: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  name: { flex: 1 },
}));
