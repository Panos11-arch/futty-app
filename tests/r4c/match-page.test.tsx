// R4c part B: the match page (app/match/[id].tsx) and after the game, in
// light and dark, at 100% and 200% (slider and phone): one night hero, white
// section cards, pill rows, nothing cut and room under the last card.
import '../navigation/mocks';

import { screen, within } from '@testing-library/react-native';

import MatchScreen from '@/app/match/[id]';
import { LogScoreFlow } from '@/components/match/log-score/log-score-flow';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import { mockMatchLog } from '@/lib/match/log-score-mock';

import { CASES, expectLastCardClear, expectNotCut, expectNoSidewaysScroll, palette, show } from './scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('./scale')>('./scale').windowDimensionsMock(),
);

const LONG_A = 'Kato Polemidia United Football Club';
const LONG_B = 'Agios Athanasios Athletic';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'm1' }),
  useFocusEffect: () => {},
}));
// P4b: a La Rouleta game's row is tested in tests/match/match-page-screen.test.tsx.
jest.mock('@/lib/match/use-match-la-rouleta', () => ({ useMatchLaRouleta: () => null }));
jest.mock('@/lib/match/use-match-result', () => ({
  useResultMatch: () => ({
    status: 'ready',
    match: jest
      .requireActual<typeof import('@/lib/match/mock')>('@/lib/match/mock')
      .mockResultMatch({ status: 'confirmed', scores: [2, 1], submission: { response: 'accepted' } }),
    viewerId: 'booker',
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/match/use-match-page', () => {
  const m = jest.requireActual<typeof import('@/lib/match/mock')>('@/lib/match/mock');
  return {
    useMatchPage: () => ({
      status: 'ready',
      page: m.mockMatchPage({
        sides: [
          { side: 'a', label: 'Kato Polemidia United Football Club', teamId: 't-a', score: 2 },
          { side: 'b', label: 'Agios Athanasios Athletic', teamId: 't-b', score: 1 },
        ],
        goals: [{ side: 'a', scorer: m.mockPagePlayer('p-me'), assist: null }],
        ratings: [{ ...m.mockPagePlayer('p-booker'), side: 'a', rating: 8.2 }],
      }),
      reload: jest.fn(),
    }),
    useMatchRoster: () => ({ status: 'ready', roster: m.mockRoster(), reload: jest.fn() }),
    useFormationPresets: () => ({ status: 'ready', formations: ['1-2-1'], reload: jest.fn() }),
  };
});
jest.mock('@/lib/match/use-match-log', () => ({
  useMatchLog: () => ({
    status: 'ready',
    log: jest.requireActual<typeof import('@/lib/match/log-score-mock')>('@/lib/match/log-score-mock').mockMatchLog({ canLog: false }),
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/match/levels-api', () => ({ setMatchCompetitive: jest.fn(), balanceMatchTeams: jest.fn() }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/lib/use-fixtures', () => ({ useMyCaptainTeamIds: () => new Set<string>() }));
jest.mock('@/lib/match/use-share-cards', () => ({ useHatTrickCard: () => null, useVenueInstagram: () => null }));
jest.mock('@/lib/match/score-check-api', () => ({ respondToMatchScore: jest.fn() }));
jest.mock('@/lib/match/page-api', () => ({ castMotmVote: jest.fn(), setMatchLineup: jest.fn() }));
jest.mock('@/lib/match/log-score-api', () => ({ submitMatchLog: jest.fn() }));
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());
jest.mock('@/components/offers/post-match-offers', () => ({ PostMatchOffers: () => null }));

describe('Match page (R4c)', () => {
  it.each(CASES)('%s, %s: one night hero, the score pill, white cards; names never cut', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(<MatchScreen />, scheme, slider, phone);
    const hero = screen.getByTestId('match-hero');
    expect(flatStyle(hero)).toMatchObject({ borderRadius: radius.hero, backgroundColor: p.night });
    expect(screen.getAllByTestId('match-hero')).toHaveLength(1);
    expect(within(hero).getByTestId('match-hero-score')).toHaveTextContent('2 : 1');
    expect(flatStyle(within(hero).getByTestId('match-hero-score'))).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.night });
    // The facts as translucent pills.
    expect(flatStyle(within(hero).getByTestId('match-hero-facts-0'))).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.onNightPill });
    expectNotCut(LONG_A);
    expectNotCut(LONG_B);
    // A scorer is a pill row with a circle in front, named in full.
    expect(flatStyle(screen.getByTestId('scorer-p-me'))).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.canvas });
    expect(screen.getByTestId('rating-p-booker').props.accessibilityLabel).toMatch(/rating 8\.2$/);
    expectLastCardClear();
    expectNoSidewaysScroll();
  });

  it('every pill row has an accessibility label', async () => {
    await show(<MatchScreen />, 'light', 1, 1);
    expect(screen.getByTestId('scorer-p-me').props.accessibilityLabel).toBe('Me Player, 1');
    // The score pill reads as words.
    expect(screen.getByLabelText(`${LONG_A} 2, ${LONG_B} 1`)).toBeTruthy();
    expect(within(screen.getByTestId('match-hero')).getByRole('button', { name: `${LONG_A}, open team` })).toBeTruthy();
  });
});

describe('After the game (R4c)', () => {
  const log = mockMatchLog();
  it.each(CASES)('%s, %s: step pills, 48 pt score pills, the main action full width at the bottom', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(
      <LogScoreFlow log={log} onLogged={jest.fn()} onExit={jest.fn()} onOpenMatch={jest.fn()} onStale={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expect(flatStyle(screen.getByTestId('log-score-step-score'))).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.selectedFill });
    const pill = flatStyle(screen.getByTestId('log-score-a-pill'));
    expect(pill).toMatchObject({ borderRadius: radius.pill, minHeight: 48 });
    expect(flatStyle(screen.getByTestId('post-match-next')).alignSelf).toBe('stretch');
    expect(flatStyle(screen.getByTestId('log-score-back')).alignSelf).not.toBe('stretch');
    expectNotCut('Bibs');
  });
});
