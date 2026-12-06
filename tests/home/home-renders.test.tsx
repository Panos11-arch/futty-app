// S24 (performance): Home's sections render again only when they have
// something new to show (pull to refresh), never because Home itself
// re-rendered (the starting-level check settling, a theme change).
import { act, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import HomeScreen from '@/app/(tabs)/index';

const mockRenders: Record<string, number> = {};
const mockSignals: Record<string, number[]> = {};

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

function mockSection(name: string) {
  return function Section({ refreshSignal }: { refreshSignal?: number }) {
    mockRenders[name] = (mockRenders[name] ?? 0) + 1;
    if (refreshSignal !== undefined) (mockSignals[name] ??= []).push(refreshSignal);
    return null;
  };
}

jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: mockSection('AdBanner') }));
jest.mock('@/components/booking/no-opponent-choices', () => ({ NoOpponentChoices: mockSection('NoOpponentChoices') }));
jest.mock('@/components/home/featured-event', () => ({ FeaturedEvent: mockSection('FeaturedEvent') }));
jest.mock('@/components/home/futty-games-section', () => ({ FuttyGamesSection: mockSection('FuttyGamesSection') }));
jest.mock('@/components/home/game-feedback-section', () => ({ GameFeedbackSection: mockSection('GameFeedbackSection') }));
jest.mock('@/components/home/games-needing-players', () => ({ GamesNeedingPlayers: mockSection('GamesNeedingPlayers') }));
jest.mock('@/components/home/home-banner', () => ({ HomeBanner: mockSection('HomeBanner') }));
jest.mock('@/components/home/home-greeting', () => ({ HomeGreeting: mockSection('HomeGreeting') }));
// I1: the invite pop-up sits beside the opponent pop-up, outside the sections.
jest.mock('@/components/home/invite-popup', () => ({ InvitePopup: () => null }));
jest.mock('@/components/home/log-score-section', () => ({ LogScoreSection: mockSection('LogScoreSection') }));
jest.mock('@/components/home/owed-banner', () => ({ OwedBanner: mockSection('OwedBanner') }));
jest.mock('@/components/home/quick-actions', () => ({ QuickActions: mockSection('QuickActions') }));
jest.mock('@/components/home/recent-results', () => ({ RecentResults: mockSection('RecentResults') }));
jest.mock('@/components/home/upcoming-matches', () => ({ UpcomingMatches: mockSection('UpcomingMatches') }));
jest.mock('@/components/match/opponent/opponent-offer-popup', () => ({ OpponentOfferPopup: () => null }));
jest.mock('@/lib/declared-age-range', () => ({ useAgeRangeCheck: () => undefined }));

// The starting-level check reads once after mount and then sets its own
// state, which re-renders Home: the case this test is about.
let mockSettle: (() => void) | null = null;
jest.mock('@/lib/match/use-levels', () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  return {
    useStartingLevelOffer: () => {
      const [, setOffered] = useState(0);
      mockSettle = () => setOffered((n: number) => n + 1);
    },
  };
});

const SECTIONS = [
  'HomeGreeting',
  'QuickActions',
  'OwedBanner',
  'NoOpponentChoices',
  'LogScoreSection',
  'GameFeedbackSection',
  'UpcomingMatches',
  'RecentResults',
  'GamesNeedingPlayers',
  'AdBanner',
  'FeaturedEvent',
  'HomeBanner',
  'FuttyGamesSection',
];

beforeEach(() => {
  for (const k of Object.keys(mockRenders)) delete mockRenders[k];
  for (const k of Object.keys(mockSignals)) delete mockSignals[k];
});

describe('Home renders (S24)', () => {
  it('every section renders once on open, in the agreed order', async () => {
    await render(<HomeScreen />);
    for (const name of SECTIONS) expect([name, mockRenders[name]]).toEqual([name, 1]);
  });

  it('Home re-rendering on its own (the starting-level check settling) renders no section again', async () => {
    await render(<HomeScreen />);
    await act(async () => mockSettle?.());
    await act(async () => mockSettle?.());
    for (const name of SECTIONS) expect([name, mockRenders[name]]).toEqual([name, 1]);
  });

  it('pull to refresh renders the sections once more, each with the new signal', async () => {
    await render(<HomeScreen />);
    const scroll = screen.getByTestId('home-scroll');
    const refreshControl = scroll.props.refreshControl as ReactElement<{ onRefresh: () => void }>;
    await act(async () => refreshControl.props.onRefresh());
    for (const name of SECTIONS) expect([name, mockRenders[name]]).toEqual([name, 2]);
    // The sections that reload their data get the new signal.
    for (const name of ['OwedBanner', 'LogScoreSection', 'GameFeedbackSection', 'UpcomingMatches', 'RecentResults', 'GamesNeedingPlayers', 'FeaturedEvent', 'FuttyGamesSection']) {
      expect([name, mockSignals[name]]).toEqual([name, [0, 1]]);
    }
  });
});
