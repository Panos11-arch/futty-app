// Futty Games v2 (decided by Panos, 30 November 2026): the wrong guesses: a
// red cross, the footballer's flag and their name ("Ronaldo (Brazil)" when
// two share it). Guess the player, Career path and Grid. Futty Redesign 2:
// small danger-tinted pills.
//
// Same-name footballers (Anghelo, 12 December): a name several footballers
// share shows plain, with no flag, so the row never claims which of them the
// player meant (the server keeps the most famous one for a wrong guess).
import { View } from 'react-native';

import { FootballerFlag } from '@/components/games/footballer-flag';
import { ResultIcon } from '@/components/ui/result-icon';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import type { Footballer } from '@/lib/dream-teams';
import { guessName, hasSharedName } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

const FLAG = space.xl;

export function WrongGuesses({ guesses, testID, rowTestID }: { guesses: Footballer[]; testID: string; rowTestID: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (guesses.length === 0) return null;
  return (
    <View style={styles.list} testID={testID}>
      <Text variant="headline" accessibilityRole="header">
        {t('games.guessPlayer.wrongGuesses')}
      </Text>
      <View style={styles.pills}>
        {guesses.map((g) => (
          <View key={g.id} testID={rowTestID} style={styles.pill}>
            <ResultIcon correct={false} size="small" />
            {hasSharedName(g) ? null : <FootballerFlag footballer={g} size={FLAG} testID={`${rowTestID}-flag-${g.id}`} />}
            <Text variant="callout" tone="danger" style={styles.name} numberOfLines={1}>
              {guessName(g)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.sm },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  pill: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: controlSize.pill.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerLight,
  },
  name: { flexShrink: 1 },
}));
