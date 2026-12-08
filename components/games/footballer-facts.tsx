// Futty Redesign 2: a footballer's nationality, position and years, one fact
// per pill.
import { View } from 'react-native';

import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { space } from '@/constants/futty-theme';
import { type Footballer, positionCode, yearsActive } from '@/lib/dream-teams';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export function FootballerFacts({
  footballer,
  tone = 'neutral',
  size,
  extra,
}: {
  footballer: Pick<Footballer, 'nationality' | 'position' | 'activeFrom' | 'activeTo'>;
  tone?: StatusTone;
  size?: 'md' | 'sm';
  /** One more fact at the end ("Guessed"). */
  extra?: string;
}) {
  const styles = useStyles();
  // Read again when the language changes (the position code is a key).
  useTranslation();
  const facts = [footballer.nationality, positionCode(footballer.position), yearsActive(footballer.activeFrom, footballer.activeTo)].filter(
    (f): f is string => !!f,
  );
  return (
    <View style={styles.row}>
      {facts.map((fact) => (
        <StatusPill key={fact} label={fact} tone={tone} size={size} testID="footballer-fact" />
      ))}
      {extra ? <StatusPill label={extra} tone="danger" size={size} testID="footballer-fact" /> : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
}));
