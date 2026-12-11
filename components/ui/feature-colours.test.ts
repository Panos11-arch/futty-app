// 9A Futty Night (spec 15 section 0.2.1): the one map from a feature to its
// three colour tokens, read by TintCircle, IconCircle and EmptyState.
import { FEATURE_LOOK } from '@/components/ui/feature-colours';
import { lightPalette } from '@/constants/futty-theme';

describe('feature colours', () => {
  it('map each feature to its three tokens', () => {
    expect(FEATURE_LOOK).toEqual({
      pitches: { ink: 'featurePitches', soft: 'featurePitchesSoft', line: 'featurePitchesLine' },
      matches: { ink: 'featureMatches', soft: 'featureMatchesSoft', line: 'featureMatchesLine' },
      leagues: { ink: 'featureLeagues', soft: 'featureLeaguesSoft', line: 'featureLeaguesLine' },
      events: { ink: 'featureEvents', soft: 'featureEventsSoft', line: 'featureEventsLine' },
      teamOfWeek: { ink: 'featureTeamOfWeek', soft: 'featureTeamOfWeekSoft', line: 'featureTeamOfWeekLine' },
    });
  });

  it('every token is in the palette', () => {
    for (const look of Object.values(FEATURE_LOOK)) {
      for (const token of Object.values(look)) expect(lightPalette[token]).toEqual(expect.any(String));
    }
  });
});
