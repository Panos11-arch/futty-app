// G2: Career path's clubs so far, in career order: a row per club with its
// years (data from the server). Futty Games v2 (decided by Panos, 30
// November 2026): a ClubBadge beside each club, and the club's short name.
import { View } from 'react-native';

import { Card } from '@/components/ui/card';
import { ClubBadge } from '@/components/ui/club-badge';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { badgeColours, type Clue, clueText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

const BADGE = space.xl + space.sm;

export function CareerList({ clues }: { clues: Clue[] }) {
  const styles = useStyles();
  return (
    <Card testID="career-clubs">
      <View style={styles.rows}>
        {clues.map((clue, i) => {
          const { label: club, value: years } = clueText(clue);
          const badge = clue.kind === 'club' ? clue.value : null;
          return (
            <View
              key={`${i}-${club}`}
              style={styles.row}
              accessible
              accessibilityLabel={`Club ${i + 1}: ${club}${years ? `, ${years}` : ''}`}
              testID={`career-club-${i + 1}`}
            >
              <ClubBadge
                clubId={badge?.clubId ?? club}
                name={club}
                colours={badgeColours(badge?.colours)}
                size={BADGE}
                testID={`career-badge-${i + 1}`}
              />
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

const useStyles = makeStyles(() => ({
  rows: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  club: { flex: 1 },
}));
