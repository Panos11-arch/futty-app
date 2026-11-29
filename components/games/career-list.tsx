// G2: Career path's clubs so far, in career order: a numbered row per club
// with its years (data from the server).
import { View } from 'react-native';

import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { type Clue, clueText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

export function CareerList({ clues }: { clues: Clue[] }) {
  const styles = useStyles();
  return (
    <Card testID="career-clubs">
      <View style={styles.rows}>
        {clues.map((clue, i) => {
          const { label: club, value: years } = clueText(clue);
          return (
            <View
              key={`${i}-${club}`}
              style={styles.row}
              accessible
              accessibilityLabel={`Club ${i + 1}: ${club}${years ? `, ${years}` : ''}`}
              testID={`career-club-${i + 1}`}
            >
              <View style={styles.number}>
                <Text variant="callout" tabular style={styles.numberText}>
                  {String(i + 1)}
                </Text>
              </View>
              <Text variant="headline" style={styles.club} numberOfLines={2}>
                {club}
              </Text>
              {years ? (
                <Text variant="callout" tone="inkMuted" tabular>
                  {years}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const NUMBER = space.xl;

const useStyles = makeStyles(({ colors }) => ({
  rows: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  number: {
    width: NUMBER,
    height: NUMBER,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Green text only on night (spec 15).
  numberText: { color: colors.green },
  club: { flex: 1 },
}));
