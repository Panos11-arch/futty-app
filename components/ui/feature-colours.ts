// 9A Futty Night (spec 15 section 0.2.1): one tone per feature, its <name>Soft
// fill with the icon or small label in <name>, and <name>Line for a tile's
// border. FEATURE_LOOK is the one map from a feature to its three tokens:
// TintCircle, IconCircle, FeaturePill and EmptyState all read it. No
// components/ui index import, so light files (the menu rows) can use it.
import type { ColorName } from '@/constants/futty-theme';

export type Feature = 'pitches' | 'matches' | 'leagues' | 'events' | 'teamOfWeek';

/** A feature's colour (icons, small labels), its Soft (tile or circle) and its Line (a tile's border). */
export const FEATURE_LOOK: Record<Feature, { ink: ColorName; soft: ColorName; line: ColorName }> = {
  pitches: { ink: 'featurePitches', soft: 'featurePitchesSoft', line: 'featurePitchesLine' },
  matches: { ink: 'featureMatches', soft: 'featureMatchesSoft', line: 'featureMatchesLine' },
  leagues: { ink: 'featureLeagues', soft: 'featureLeaguesSoft', line: 'featureLeaguesLine' },
  events: { ink: 'featureEvents', soft: 'featureEventsSoft', line: 'featureEventsLine' },
  teamOfWeek: { ink: 'featureTeamOfWeek', soft: 'featureTeamOfWeekSoft', line: 'featureTeamOfWeekLine' },
};
