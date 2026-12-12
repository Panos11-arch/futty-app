// The night hero of the Leagues screen, Coming soon and the competition
// pages' loading and error states (images 12, 16, 17; Futty Redesign 2, R4b):
// one inset night panel (radius 28) with the back pill, the badge circle,
// the title, its facts as translucent pills, and a filled segment.
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { markSize, useTextScale } from '@/lib/use-text-scale';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

/** A competition's badge circle: night with green letters in lists, green
 *  with dark letters on a night hero (green text only ever sits on night).
 *  The circle doesn't grow with the text size, so its letters keep their
 *  100% size. */
export function CompetitionBadge({ label, tone = 'night', size = 'regular' }: { label: string; tone?: 'night' | 'green'; size?: 'regular' | 'large' }) {
  const styles = useStyles();
  const { scale } = useTextScale();
  const { type } = useTheme();
  const variant = size === 'large' ? 'title' : 'callout';
  return (
    <View
      testID="competition-badge"
      style={[styles.badge, size === 'large' && styles.badgeLarge, tone === 'green' ? styles.badgeGreen : styles.badgeNight]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden>
      <Text
        variant={variant}
        style={[styles.badgeText, tone === 'green' ? styles.onGreen : styles.onNightGreen, markSize(scale, type[variant])]}
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** The back pill on a night hero: "‹ Leagues". */
export function HeroBack({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={t('stats.profile.hero.backLabel', { label })}
      hitSlop={(MIN_TOUCH - controlSize.chip) / 2}
      onPress={onPress}
      style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
      <IconSymbol name="chevron.left" size={ICON.small} color={colors.onNight} />
      <Text variant="callout" tone="onNight">
        {label}
      </Text>
    </Pressable>
  );
}

/** Translucent fact pills on a night hero, one fact each. */
export function HeroFacts({ facts, testID }: { facts: string[]; testID?: string }) {
  const styles = useStyles();
  if (facts.length === 0) return null;
  return (
    <View testID={testID} style={styles.facts}>
      {facts.map((fact, i) => (
        <StatusPill key={`${i}-${fact}`} label={fact} tone="onNight" size="sm" testID={testID ? `${testID}-${i}` : undefined} />
      ))}
    </View>
  );
}

export type NightTab<T extends string> = { value: T; label: string; testID: string };

export type NightHeaderProps<T extends string> = {
  title: string;
  /** Facts as translucent pills, one each ("Limassol", "5-a-side league"). */
  facts?: string[];
  badge?: string;
  /** "‹ Leagues" above the title. */
  back?: { label: string; onPress: () => void; testID?: string };
  tabs?: { options: NightTab<T>[]; value: T; onChange: (value: T) => void };
};

export function NightHeader<T extends string>({ title, facts = [], badge, back, tabs }: NightHeaderProps<T>) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    // Bug hunt 12 Dec (bug 25): the strip behind the status bar is solid
    // canvas and drawn above the list under it, so nothing scrolls under the
    // clock.
    <View testID="night-header-strip" style={[styles.outer, { paddingTop: insets.top + space.sm }]}>
      <View testID="night-hero" style={styles.hero}>
        {back ? <HeroBack {...back} /> : null}

        <View style={styles.titleRow}>
          {badge ? <CompetitionBadge label={badge} tone="green" size="large" /> : null}
          <View style={styles.titles}>
            <Text variant="display" tone="onNight" accessibilityRole="header">
              {keepLastWords(title)}
            </Text>
            <HeroFacts facts={facts} testID="night-hero-facts" />
          </View>
        </View>

        {tabs ? (
          <SegmentedControl<T>
            onDark
            accessibilityLabel={title}
            value={tabs.value}
            onChange={tabs.onChange}
            options={tabs.options.map((o) => ({ value: o.value, label: o.label, testID: o.testID }))}
          />
        ) : null}
      </View>
    </View>
  );
}

const BADGE = controlSize.circle.md;
const BADGE_LARGE = space.xxl * 2;

const useStyles = makeStyles(({ colors, type }) => ({
  outer: { backgroundColor: colors.canvas, paddingHorizontal: space.lg, paddingBottom: space.sm, zIndex: 1 },
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: controlSize.chip,
    paddingLeft: space.sm,
    paddingRight: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
    alignSelf: 'flex-start',
  },
  pressed: { opacity: 0.7 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  titles: { flex: 1, gap: space.sm },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  badge: { width: BADGE, height: BADGE, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  badgeLarge: { width: BADGE_LARGE, height: BADGE_LARGE },
  badgeNight: { backgroundColor: colors.night },
  badgeGreen: { backgroundColor: colors.green },
  badgeText: { fontFamily: type.title.fontFamily },
  onNightGreen: { color: colors.green },
  onGreen: { color: colors.greenInk },
}));
