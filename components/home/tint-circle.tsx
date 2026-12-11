// Futty Redesign 2: the round icon at the start of a card. night: a dark
// circle with a green icon; the status tones use their light backgrounds.
// Decoration only: the card's words say what it is.
//
// 9A Futty Night (spec 15 section 0.2.1): one tone per feature, its <name>Soft
// fill with the icon in <name>. FEATURE_LOOK is the one map from a feature to
// its three tokens, for any small thing that shows the feature. FeaturePill
// is a feature's small label: a fact pill in the feature's colour on its Soft.
import { View } from 'react-native';

import { ICON } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space, type ColorName } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

export type Feature = 'pitches' | 'matches' | 'leagues' | 'events' | 'teamOfWeek';

/** A feature's colour (icons, small labels), its Soft (tile or circle) and its Line (a tile's border). */
export const FEATURE_LOOK: Record<Feature, { ink: ColorName; soft: ColorName; line: ColorName }> = {
  pitches: { ink: 'featurePitches', soft: 'featurePitchesSoft', line: 'featurePitchesLine' },
  matches: { ink: 'featureMatches', soft: 'featureMatchesSoft', line: 'featureMatchesLine' },
  leagues: { ink: 'featureLeagues', soft: 'featureLeaguesSoft', line: 'featureLeaguesLine' },
  events: { ink: 'featureEvents', soft: 'featureEventsSoft', line: 'featureEventsLine' },
  teamOfWeek: { ink: 'featureTeamOfWeek', soft: 'featureTeamOfWeekSoft', line: 'featureTeamOfWeekLine' },
};

export type TintTone = 'night' | 'positive' | 'warning' | 'danger' | Feature;

const featureTone = (feature: Feature) => ({ fill: FEATURE_LOOK[feature].soft, ink: FEATURE_LOOK[feature].ink });

const LOOK: Record<TintTone, { fill: ColorName; ink: ColorName }> = {
  night: { fill: 'night', ink: 'green' },
  positive: { fill: 'greenSoft', ink: 'positive' },
  warning: { fill: 'warningLight', ink: 'warning' },
  danger: { fill: 'dangerLight', ink: 'danger' },
  pitches: featureTone('pitches'),
  matches: featureTone('matches'),
  leagues: featureTone('leagues'),
  events: featureTone('events'),
  teamOfWeek: featureTone('teamOfWeek'),
};

export function TintCircle({ icon, tone }: { icon: IconSymbolName; tone: TintTone }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = LOOK[tone];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, { backgroundColor: colors[look.fill] }]}>
      <IconSymbol name={icon} size={ICON.regular} color={colors[look.ink]} />
    </View>
  );
}

/** A feature's small label, StatusPill's small size, read as its label. */
export function FeaturePill({ label, feature, testID }: { label: string; feature: Feature; testID?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = FEATURE_LOOK[feature];
  return (
    <View testID={testID} accessible accessibilityLabel={label} style={[styles.pill, { backgroundColor: colors[look.soft] }]}>
      <Text variant="caption" style={[styles.pillLabel, { color: colors[look.ink] }]}>
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Wraps on whole words inside the pill at 200%, as StatusPill does.
  pill: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: space.sm,
    paddingVertical: space.xs / 2,
    borderRadius: radius.pill,
  },
  pillLabel: { flexShrink: 1 },
}));
