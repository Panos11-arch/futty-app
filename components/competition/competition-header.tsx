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
import { t, useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

export type CompetitionTab = 'overview' | 'matches' | 'standings' | 'awards' | 'player-stats' | 'knockout' | 'stats' | 'power';

export type CompetitionTabOption = { value: CompetitionTab; label: string; premium?: boolean };

const TAB_KEY: Record<CompetitionTab, string> = {
  overview: 'overview',
  matches: 'matches',
  standings: 'standings',
  awards: 'awards',
  'player-stats': 'playerStats',
  knockout: 'knockout',
  stats: 'stats',
  power: 'power',
};

/** One tab; its label is read when shown, in the app's language (N4b-5b). */
function tabOption(value: CompetitionTab, premium?: boolean): CompetitionTabOption {
  return {
    value,
    get label() {
      return t(`leagues.pageTabs.${TAB_KEY[value]}`);
    },
    ...(premium ? { premium } : {}),
  };
}

/** A league's tabs. */
export const COMPETITION_TABS: CompetitionTabOption[] = [
  tabOption('overview'),
  tabOption('matches'),
  tabOption('standings'),
  tabOption('player-stats', true),
  tabOption('stats'),
  tabOption('power'),
];

/** S10A: a tournament's tabs (image 13): Knockout after Player stats. */
export const TOURNAMENT_TABS: CompetitionTabOption[] = [
  tabOption('overview'),
  tabOption('matches'),
  tabOption('standings'),
  tabOption('player-stats', true),
  tabOption('knockout'),
  tabOption('stats'),
  tabOption('power'),
];

/** A finished tournament's tabs: Awards after Matches and Standings (Panos, 11 December). */
export const FINISHED_TOURNAMENT_TABS: CompetitionTabOption[] = [
  tabOption('overview'),
  tabOption('matches'),
  tabOption('standings'),
  tabOption('awards'),
  tabOption('player-stats', true),
  tabOption('knockout'),
  tabOption('stats'),
  tabOption('power'),
];

/** The tabs a tournament shows: Awards only once it has finished. */
export function tournamentTabs(finished: boolean): CompetitionTabOption[] {
  return finished ? FINISHED_TOURNAMENT_TABS : TOURNAMENT_TABS;
}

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
  /**
   * A finished tournament (Panos, 11 December): a trophy circle in the
   * Leagues colours instead of the letter badge, and one status line under
   * the name («Τουρνουά · Ολοκληρώθηκε», one key).
   */
  finished?: { status: string } | null;
};

export function CompetitionHeader({
  name,
  facts,
  badge,
  onBack,
  pin,
  season,
  tab,
  onTab,
  tabs = COMPETITION_TABS,
  finished = null,
}: CompetitionHeaderProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.outer, { paddingTop: insets.top + space.sm }]}>
      <View testID="competition-hero" style={styles.hero}>
        <View style={styles.actions}>
          <HeroBack label={t('leagues.back')} onPress={onBack} testID="league-page-back" />
          {pin ? (
            <Pressable
              testID="competition-pin"
              accessibilityRole="button"
              accessibilityLabel={t(pin.pinned ? 'leagues.pin.unpinName' : 'leagues.pin.pinName', { name })}
              accessibilityState={{ selected: pin.pinned }}
              onPress={pin.onToggle}
              style={({ pressed }) => [styles.circle, pressed && styles.pressed]}>
              {/* Green only ever on night. */}
              <IconSymbol name="star.fill" size={ICON.regular} color={pin.pinned ? colors.green : colors.onNightMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.titleRow}>
          {finished ? (
            <View testID="competition-trophy" style={styles.trophy} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <IconSymbol name="trophy.fill" size={ICON.large} color={colors.featureLeagues} />
            </View>
          ) : (
            <CompetitionBadge label={badge} tone="green" size="large" />
          )}
          <View style={styles.titles}>
            <Text variant="title" tone="onNight" accessibilityRole="header">
              {keepLastWords(name)}
            </Text>
            {finished ? (
              <Text testID="competition-status" variant="callout" style={{ color: colors.featureLeagues }}>
                {finished.status}
              </Text>
            ) : null}
            <HeroFacts facts={facts} testID="competition-facts" />
          </View>
        </View>
        {season ? (
          <Pressable
            testID="competition-season"
            accessibilityRole="button"
            accessibilityLabel={t('leagues.page.changeSeason', { season: season.label })}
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
        tabs={tabs.map((option) => ({
          value: option.value,
          label: option.label,
          testID: `competition-tab-${option.value}`,
          accessibilityLabel: option.premium ? t('leagues.pageTabs.premiumTab', { tab: option.label }) : option.label,
          icon: option.premium ? 'crown.fill' : undefined,
        }))}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // Bug hunt 12 Dec (bug 25): solid behind the status bar and above the tab's list.
  outer: { backgroundColor: colors.canvas, gap: space.md, paddingBottom: space.sm, zIndex: 1 },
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
  // The letter badge's size (night-header's BADGE_LARGE), so nothing moves.
  trophy: {
    width: space.xxl * 2,
    height: space.xxl * 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    backgroundColor: colors.featureLeaguesSoft,
    borderColor: colors.featureLeaguesLine,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
