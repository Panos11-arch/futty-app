// G1: Guess the player's clues so far, one row each. The flag colours are
// drawn on a shirt (data from the server, as in S21's dream teams).
import { View } from 'react-native';

import { Shirt } from '@/components/dream-team/shirt';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { type Clue, clueText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

export function ClueList({ clues }: { clues: Clue[] }) {
  const styles = useStyles();
  return (
    <Card testID="guess-clues">
      <View style={styles.rows}>
        {clues.map((clue, i) => {
          const { label, value } = clueText(clue);
          return (
            <View
              key={clue.kind}
              style={styles.row}
              accessible
              accessibilityLabel={clue.kind === 'shirt' ? label : `${label}: ${value}`}
              testID={`guess-clue-${i + 1}`}
            >
              <Text variant="callout" tone="inkMuted">
                {label}
              </Text>
              {clue.kind === 'shirt' ? (
                <Shirt colours={clue.value} size={space.xl} />
              ) : (
                <Text variant="headline" tabular>
                  {value}
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  rows: { gap: space.md },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md },
}));
