// Futty Redesign 2: a footballer's nationality, position and years, one fact
// per pill. The nationality is named from its code in the language shown
// (WORDS-GREEK-GAMES), the server's English name only without a code.
// Android bug hunt 12 Dec (bug 18): the position in full («Άμυνα», not DEF).
import { View } from 'react-native';

import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { space } from '@/constants/futty-theme';
import { type Footballer, positionName, yearsActive } from '@/lib/dream-teams';
import { countryText } from '@/lib/flags';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export function FootballerFacts({
  footballer,
  tone = 'neutral',
  size,
  extra,
}: {
  footballer: Pick<Footballer, 'nationality' | 'countryCode' | 'position' | 'activeFrom' | 'activeTo'>;
  tone?: StatusTone;
  size?: 'md' | 'sm';
  /** One more fact at the end ("Guessed"). */
  extra?: string;
}) {
  const styles = useStyles();
  // Read again when the language changes (the country and the position code are words).
  useTranslation();
  const facts = [countryText(footballer.nationality, footballer.countryCode), positionName(footballer.position), yearsActive(footballer.activeFrom, footballer.activeTo)].filter(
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
