// G2: Career path's clubs so far, in career order: a row per club with its
// years (data from the server), only as many as the game has shown. Futty
// Games v2 (decided by Panos, 30 November 2026): a ClubBadge beside each
// club, and the club's short name. Futty Redesign 2 (13): a line joins the
// circles, the years are a pill.
import { View } from 'react-native';

import { Card } from '@/components/ui/card';
import { ClubBadge } from '@/components/ui/club-badge';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { badgeColours, type Clue, clueText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

const BADGE = controlSize.circle.md;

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
              {/* To the club above: never below the last, so nothing hints at more. */}
              {i > 0 ? <View style={styles.line} testID={`career-line-${i + 1}`} /> : null}
              <ClubBadge
                clubId={badge?.clubId ?? club}
                name={club}
                colours={badgeColours(badge?.colours)}
                size={BADGE}
                testID={`career-badge-${i + 1}`}
              />
              <Text variant="headline" style={styles.club} numberOfLines={2}>
                {keepLastWords(club)}
              </Text>
              {years ? (
                <View>
                  <StatusPill label={years} testID={`career-years-${i + 1}`} />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  rows: { gap: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: BADGE },
  line: { position: 'absolute', left: BADGE / 2 - 1, width: 2, top: -space.lg, height: space.lg, backgroundColor: colors.border },
  club: { flex: 1 },
}));
