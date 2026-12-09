// A row on the Leagues tab (image 12; Futty Redesign 2, R4b): a pill row with
// the competition's badge circle in front, its name, its facts as grey pills
// (one fact each), the Pin pill and a circle chevron at the end. At large
// text the Pin pill moves under the name instead of squeezing it.
import { Pressable, View } from 'react-native';

import { useTextScale } from '@/components/games/use-text-scale';
import { CompetitionBadge } from '@/components/match/night-header';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

/** A lib subtitle ("Island-wide · 6 leagues") as its facts, one per pill. */
export function factsOf(subtitle: string): string[] {
  return subtitle
    .split(' · ')
    .map((f) => f.trim())
    .filter(Boolean);
}

/** "Pin" or "Pinned" (image 12): a small pill, filled when pinned. Both words
 *  sit in the same slot (sized by the longer one), so pinning moves nothing. */
export function PinButton({ name, pinned, onPress, testID }: { name: string; pinned: boolean; onPress: () => void; testID?: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={t(pinned ? 'leagues.pin.unpinName' : 'leagues.pin.pinName', { name })}
      accessibilityState={{ selected: pinned }}
      hitSlop={(MIN_TOUCH - controlSize.pill.sm) / 2}
      onPress={onPress}
      style={({ pressed }) => [styles.pin, pinned && styles.pinned, pressed && styles.pressed]}>
      <View style={styles.ghost} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text variant="callout">{t('leagues.pin.pinned')}</Text>
      </View>
      <View style={styles.pinLabel}>
        <Text variant="callout" tone="ink" style={pinned ? styles.onSelected : undefined}>
          {t(pinned ? 'leagues.pin.pinned' : 'leagues.pin.pin')}
        </Text>
      </View>
    </Pressable>
  );
}

/** The circle chevron at the end of a row: down (opens), up (open) or right (goes). */
function Chevron({ direction }: { direction: 'down' | 'up' | 'right' }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.chevron} testID="competition-row-chevron">
      <IconSymbol name={direction === 'right' ? 'chevron.right' : direction === 'up' ? 'chevron.up' : 'chevron.down'} size={ICON.small} color={colors.ink} />
    </View>
  );
}

export type CompetitionRowProps = {
  title: string;
  /** One fact per pill ("5-a-side", "Sign-up open"). */
  facts: string[];
  /** The badge circle's letters. */
  badge: string;
  /** A group row opens and closes; a format row opens the competition. */
  expanded?: boolean;
  /** name: what the Pin button says it pins ("Pin Limassol 5-a-side League"). */
  pin?: { pinned: boolean; name: string; onPress: () => void; testID?: string };
  onPress: () => void;
  testID?: string;
};

export function CompetitionRow({ title, facts, badge, expanded, pin, onPress, testID }: CompetitionRowProps) {
  const styles = useStyles();
  const { large } = useTextScale();
  const isGroup = expanded !== undefined;
  const pinButton = pin ? <PinButton name={pin.name} pinned={pin.pinned} onPress={pin.onPress} testID={pin.testID} /> : null;
  return (
    <View testID={testID ? `${testID}-card` : undefined} style={[styles.row, large && styles.rowLarge]}>
      <View style={styles.line}>
        <Pressable
          testID={testID}
          accessibilityRole="button"
          accessibilityLabel={[title, ...facts].join(', ')}
          accessibilityState={isGroup ? { expanded } : undefined}
          onPress={onPress}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          <CompetitionBadge label={badge} />
          <View style={styles.texts}>
            <Text variant="headline">{keepLastWords(title)}</Text>
            {facts.length > 0 ? (
              <View style={styles.facts}>
                {facts.map((fact, i) => (
                  <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID="competition-row-fact" />
                ))}
              </View>
            ) : null}
          </View>
        </Pressable>
        {large ? null : pinButton}
        {/* The same tap as the row; screen readers use the row itself. */}
        <Pressable
          accessibilityLabel={title}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onPress={onPress}
          hitSlop={space.xs}>
          <Chevron direction={isGroup ? (expanded ? 'up' : 'down') : 'right'} />
        </Pressable>
      </View>
      {large && pinButton ? <View testID="competition-row-below" style={styles.below}>{pinButton}</View> : null}
    </View>
  );
}

/** The combining acute accent (the Greek tonos once a letter is split). */
const TONOS = String.fromCharCode(0x301);
/** The combining diaeresis (the Greek dialytika). */
const DIALYTIKA = String.fromCharCode(0x308);

/** An accented vowel that, with its accent gone, would join the next ι or υ
 *  into one sound (αι, ει, οι, υι; αυ, ευ, ου): that ι or υ takes a dialytika. */
const letters = (...codes: number[]) => String.fromCharCode(...codes);
/** α ε ο and their capitals; ι υ; υ; ι (code points, so no Greek sits in the code). */
const ALPHA_EPSILON_OMICRON = letters(0x3b1, 0x3b5, 0x3bf, 0x391, 0x395, 0x39f);
const IOTA_UPSILON = letters(0x3b9, 0x3c5, 0x399, 0x3a5);
const UPSILON = letters(0x3c5, 0x3a5);
const IOTA = letters(0x3b9, 0x399);
const SPLIT_PAIR = new RegExp(
  `([${ALPHA_EPSILON_OMICRON}]${TONOS}[${IOTA_UPSILON}]|[${UPSILON}]${TONOS}[${IOTA}])(${DIALYTIKA})?`,
  'g',
);

/** All capitals. Greek capitals carry no accent (N4b-5b): «Όλα» is «ΟΛΑ»,
 *  never «ΌΛΑ»; a vowel pair the accent kept apart keeps apart with a
 *  dialytika («Ρολόι» is «ΡΟΛΟΪ»). English is plain toUpperCase(). */
export function allCaps(text: string): string {
  return text
    .normalize('NFD')
    // A pair that already has its dialytika («Τρόλεϊ») keeps it as it is.
    .replace(SPLIT_PAIR, (whole: string, pair: string, has?: string) => (has ? whole : `${pair}${DIALYTIKA}`))
    .split(TONOS)
    .join('')
    .normalize('NFC')
    .toUpperCase();
}

/** "PINNED (1)" or "ALL" above a block of rows. */
export function DirectoryLabel({ label, expanded, onPress, testID }: { label: string; expanded?: boolean; onPress?: () => void; testID?: string }) {
  const styles = useStyles();
  const text = (
    <Text variant="headline" accessibilityRole="header">
      {allCaps(label)}
    </Text>
  );
  if (!onPress) return <View style={styles.label}>{text}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={[styles.label, styles.labelRow]}>
      {text}
      <Chevron direction={expanded ? 'up' : 'down'} />
    </Pressable>
  );
}

const CHEVRON = space.xxl + space.xs;

const useStyles = makeStyles(({ colors, hairline }) => ({
  row: {
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    paddingVertical: space.sm,
    paddingLeft: space.sm,
    paddingRight: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    gap: space.sm,
  },
  rowLarge: { borderRadius: radius.card },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  texts: { flex: 1, gap: space.xs },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  below: { flexDirection: 'row', justifyContent: 'flex-end' },
  chevron: {
    width: CHEVRON,
    height: CHEVRON,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pin: {
    minHeight: controlSize.pill.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  pinned: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  ghost: { opacity: 0 },
  pinLabel: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  onSelected: { color: colors.onSelected },
  pressed: { opacity: 0.7 },
  label: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: MIN_TOUCH },
}));
