// G1: Guess the player's clues so far, one pill row each, a circle in front
// (Futty Redesign 2, 12). While playing, the clues still to come are empty
// numbered rows: their number is the count's own ("Clue 2 of 6"). Phone
// test, 11 December: the flag colours are a round colours disc, named in
// words beside it (never the flag: that would give away the nationality);
// the nationality is its real round flag, as in the guess search list, and
// the country's name. A row without a value shows its label alone.
import { View } from 'react-native';

import { ICON } from '@/components/ui/foundation';
import { Flag } from '@/components/ui/flag';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { normalizeFlagCode } from '@/lib/flags';
import { type Clue, clueText } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

import { ColoursDisc } from './colours-disc';
import { useTextScale } from './use-text-scale';

const CIRCLE = controlSize.circle.md;

const ICONS: Partial<Record<Clue['kind'], IconSymbolName>> = {
  position: 'soccerball',
  active: 'calendar',
  born: 'calendar',
  nationality: 'flag.fill',
  initial: 'person.fill',
};

export function ClueList({ clues, total = 0 }: { clues: Clue[]; /** While playing: how many there are. */ total?: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { large } = useTextScale();
  return (
    <View style={styles.rows} testID="guess-clues">
      {clues.map((clue, i) => {
        const { label, value } = clueText(clue);
        const flag = clue.kind === 'nationality' && normalizeFlagCode(clue.code) ? clue.code : null;
        return (
          <View
            key={clue.kind}
            style={styles.row}
            accessible
            accessibilityLabel={value ? `${label}: ${value}` : label}
            testID={`guess-clue-${i + 1}`}
          >
            {clue.kind === 'shirt' ? (
              <ColoursDisc colours={clue.value} size={CIRCLE} testID={`guess-clue-colours-${i + 1}`} />
            ) : flag ? (
              <Flag code={flag} size={CIRCLE} accessibilityLabel={value} testID={`guess-clue-flag-${i + 1}`} />
            ) : (
              <View style={styles.circle}>
                <IconSymbol name={ICONS[clue.kind] ?? 'questionmark.circle.fill'} size={ICON.small} color={colors.ink} />
              </View>
            )}
            {/* From 120% the value goes under its label; it wraps between words and is never cut. */}
            <View style={large ? styles.stacked : styles.inline} testID={`guess-clue-text-${i + 1}`}>
              <Text variant="callout" tone="inkMuted" style={large ? undefined : styles.label}>
                {label}
              </Text>
              {value ? (
                <Text variant="headline" tabular style={large ? undefined : styles.value} testID={`guess-clue-value-${i + 1}`}>
                  {value}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
      {Array.from({ length: Math.max(0, total - clues.length) }, (_, i) => {
        const n = clues.length + i + 1;
        return (
          <View
            key={`left-${n}`}
            style={[styles.row, styles.left]}
            testID={`guess-clue-left-${n}`}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <View style={[styles.circle, styles.leftCircle]}>
              <Text variant="callout" tone="inkMuted" tabular>
                {n}
              </Text>
            </View>
            <Text variant="callout" tone="inkMuted">
              {t('games.clues.numbered', { n })}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  rows: { gap: space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.sm,
    paddingRight: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inline: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  stacked: { flex: 1, gap: space.xs },
  label: { flexShrink: 1 },
  value: { flex: 1, textAlign: 'right' },
  left: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: colors.border },
  leftCircle: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
}));
