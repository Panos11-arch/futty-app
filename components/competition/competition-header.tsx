// The competition page's header (image 13; SofaScore 07; Futty Redesign 2,
// R4b): ONE inset night hero with back and the pin star (S9's
// competition_pins row, the same one the Leagues screen pins), the badge
// circle, the name, its facts as translucent pills and the season pill when
// there is more than one season; then the tabs as pills that scroll sideways.
// No bell, no followers and no Share (decided by Panos, 26 November; Share
// waits for a futty.app league page).
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PillTabs } from '@/components/competition/pill-tabs';
import { CompetitionBadge, HeroBack, HeroFacts } from '@/components/match/night-header';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { makeStyles, useTheme } from '@/lib/theme';

export type CompetitionTab = 'overview' | 'matches' | 'standings' | 'player-stats' | 'knockout' | 'stats' | 'power';

export type CompetitionTabOption = { value: CompetitionTab; label: string; premium?: boolean };

/** A league's tabs. */
export const COMPETITION_TABS: CompetitionTabOption[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'matches', label: 'Matches' },
  { value: 'standings', label: 'Standings' },
  { value: 'player-stats', label: 'Player stats', premium: true },
  { value: 'stats', label: 'Stats' },
  { value: 'power', label: 'Power rankings' },
];

/** S10A: a tournament's tabs (image 13): Knockout after Player stats. */
export const TOURNAMENT_TABS: CompetitionTabOption[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'matches', label: 'Matches' },
  { value: 'standings', label: 'Standings' },
  { value: 'player-stats', label: 'Player stats', premium: true },
  { value: 'knockout', label: 'Knockout' },
  { value: 'stats', label: 'Stats' },
  { value: 'power', label: 'Power rankings' },
];

export type CompetitionHeaderProps = {
  name: string;
  /** One fact per pill: the area, the format. */
  facts: string[];
  badge: string;
  onBack: () => void;
  pin: { pinned: boolean; onToggle: () => void } | null;
  /** "Season 2": shown with ▾ only when there is more than one season. */
  season: { label: string; onPress: () => void } | null;
  tab: CompetitionTab;
  onTab: (tab: CompetitionTab) => void;
  /** A league's tabs unless given (a tournament's, S10A). */
  tabs?: CompetitionTabOption[];
};

export function CompetitionHeader({ name, facts, badge, onBack, pin, season, tab, onTab, tabs = COMPETITION_TABS }: CompetitionHeaderProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.outer, { paddingTop: insets.top + space.sm }]}>
      <View testID="competition-hero" style={styles.hero}>
        <View style={styles.actions}>
          <HeroBack label="Leagues" onPress={onBack} testID="league-page-back" />
          {pin ? (
            <Pressable
              testID="competition-pin"
              accessibilityRole="button"
              accessibilityLabel={pin.pinned ? `Unpin ${name}` : `Pin ${name}`}
              accessibilityState={{ selected: pin.pinned }}
              onPress={pin.onToggle}
              style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
              {/* Green only ever on night. */}
              <IconSymbol name="star.fill" size={ICON.regular} color={pin.pinned ? colors.green : colors.onNightMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.titleRow}>
          <CompetitionBadge label={badge} tone="green" size="large" />
          <View style={styles.titles}>
            <Text variant="title" tone="onNight" accessibilityRole="header">
              {keepLastWords(name)}
            </Text>
            <HeroFacts facts={facts} testID="competition-facts" />
          </View>
        </View>
        {season ? (
          <Pressable
            testID="competition-season"
            accessibilityRole="button"
            accessibilityLabel={`${season.label}. Change season`}
            hitSlop={(MIN_TOUCH - controlSize.chip) / 2}
            onPress={season.onPress}
            style={({ pressed }) => [styles.season, pressed && styles.pressed]}>
            <Text variant="callout" tone="onNight">
              {season.label}
            </Text>
            <IconSymbol name="chevron.down" size={ICON.small} color={colors.onNight} />
          </Pressable>
        ) : null}
      </View>

      <PillTabs<CompetitionTab>
        testID="competition-tabs"
        accessibilityLabel={name}
        value={tab}
        onChange={onTab}
        tabs={tabs.map((t) => ({
          value: t.value,
          label: t.label,
          testID: `competition-tab-${t.value}`,
          accessibilityLabel: t.premium ? `${t.label}, Premium` : t.label,
          icon: t.premium ? 'crown.fill' : undefined,
        }))}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  outer: { backgroundColor: colors.canvas, gap: space.md, paddingBottom: space.sm },
  hero: { marginHorizontal: space.lg, backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  titles: { flex: 1, gap: space.sm },
  season: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: controlSize.chip,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
    alignSelf: 'flex-start',
  },
}));
