// One match on a competition page (Futty Redesign 2, R4b), as Community's
// score block: the facts as grey pills on top (date, status, one each), both
// team circles and names, and the score or the kick-off time in a small
// night pill between them (score-pill.tsx). An action (message the captain)
// sits at the end of the facts row as a circle.
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { ScorePill } from '@/components/competition/score-pill';
import { StatusPill } from '@/components/ui/status-pill';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

export type MatchCardProps = {
  /** One fact per grey pill; empty ones are left out. */
  facts: string[];
  home: ReactNode;
  away: ReactNode;
  /** "2 – 1", the kick-off time, or empty for none (a dash shows). */
  score: string;
  /** Under the score pill: penalties ("AP 4–3"). */
  under?: ReactNode;
  action?: ReactNode;
  accessibilityLabel: string;
  onPress?: () => void;
  testID: string;
};

export function MatchCard({ facts, home, away, score, under, action, accessibilityLabel, onPress, testID }: MatchCardProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const shown = facts.filter((f) => f.trim());
  return (
    <View testID={`${testID}-card`} style={styles.card}>
      {shown.length > 0 || action ? (
        <View style={styles.top}>
          <View style={styles.facts}>
            {shown.map((fact, i) => (
              <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID={`${testID}-fact`} />
            ))}
          </View>
          {action}
        </View>
      ) : null}
      <View style={styles.teams}>
        <View style={styles.side}>{home}</View>
        <Pressable
          testID={testID}
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={onPress ? t('leagues.openTheMatch', { label: accessibilityLabel }) : accessibilityLabel}
          disabled={!onPress}
          onPress={onPress}
          style={({ pressed }) => [styles.middle, pressed && styles.pressed]}>
          <ScorePill text={score || '–'} testID={`${testID}-score`} />
          {under}
        </Pressable>
        <View style={styles.side}>{away}</View>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.md, gap: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  facts: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  teams: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  side: { flex: 1, alignItems: 'center' },
  middle: { flexShrink: 0, alignItems: 'center', gap: space.xs },
  pressed: { opacity: 0.7 },
}));
