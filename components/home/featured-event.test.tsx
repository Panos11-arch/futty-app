import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { FeaturedEvent, featuredEventFacts } from '@/components/home/featured-event';
import type { FeaturedEvent as Event, FeaturedTournament } from '@/lib/featured-event';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import type { FeaturedEventState } from '@/lib/use-featured-event';

let mockState: FeaturedEventState = { status: 'loading' };
const mockReload = jest.fn();
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
// lib/featured-event reads Team Premium's flag (lib/premium), which loads the Supabase client.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color: string }) => <View testID={`icon-${name}`} {...({ color } as object)} />,
  };
});
jest.mock('@/lib/use-featured-event', () => ({ useFeaturedEvent: () => ({ ...mockState, reload: mockReload }) }));

const event: Event = { id: 'l1', kind: 'league', name: 'Limassol League', format: '5-a-side', startDate: '2026-12-05' };

describe('Home "Featured event": a league (image 01; when no tournament is featured)', () => {
  beforeEach(() => {
    jest.mocked(router.push).mockClear();
    mockReload.mockClear();
  });

  it('the facts are the format and the Cyprus start day', () => {
    expect(featuredEventFacts(event)).toEqual(['5-a-side', 'Sat 5 Dec']);
  });

  it.each<[string, FeaturedEventState]>([
    ['loading', { status: 'loading' }],
    ['an error', { status: 'error', message: 'offline' }],
    ['no event', { status: 'ready', event: null }],
  ])('%s: no section and never an empty card', async (_, state) => {
    mockState = state;
    await render(<FeaturedEvent refreshSignal={0} />);
    expect(screen.queryByText('Featured event')).toBeNull();
    expect(screen.queryByTestId('home-featured-event')).toBeNull();
  });

  it('an event: its kind, name and line, no photo and no price', async () => {
    mockState = { status: 'ready', event };
    await render(<FeaturedEvent refreshSignal={0} />);
    const card = screen.getByTestId('home-featured-event');
    expect(screen.getByTestId('home-featured-kind')).toHaveTextContent('League');
    expect(screen.getByTestId('home-featured-status')).toHaveTextContent('Sign-up open');
    expect(card).toHaveTextContent(/Limassol League/);
    expect(screen.getByText('5-a-side')).toBeTruthy();
    expect(screen.getByText('Sat 5 Dec')).toBeTruthy();
    expect(card).not.toHaveTextContent(/€/);
  });

  it('Join opens the league’s competition page (S10)', async () => {
    mockState = { status: 'ready', event };
    await render(<FeaturedEvent refreshSignal={0} />);
    await fireEvent.press(screen.getByTestId('home-featured-join'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/[id]', params: { id: event.id } });
  });

  it('pull to refresh loads it again', async () => {
    mockState = { status: 'ready', event };
    await render(<FeaturedEvent refreshSignal={0} />);
    expect(mockReload).not.toHaveBeenCalled();
    await screen.rerender(<FeaturedEvent refreshSignal={1} />);
    expect(mockReload).toHaveBeenCalledTimes(1);
  });
});

// S10B, image 01: a tournament comes before a league.
const cup: FeaturedTournament = {
  id: 't1',
  kind: 'tournament',
  name: 'Nuevo Campo Cup',
  area: 'Limassol',
  format: '5-a-side',
  maxTeams: 16,
  entryFeeCents: 1200,
  comingSoon: true,
  signUp: 'not_open',
  startDate: '2026-12-12',
};

describe('Home "Featured event": a tournament (S10B, image 01)', () => {
  beforeEach(() => jest.mocked(router.push).mockClear());

  it('Coming soon: the kind line, the name, teams · format · fee, and a Coming soon button', async () => {
    mockState = { status: 'ready', event: cup };
    await render(<FeaturedEvent refreshSignal={0} />);
    const card = screen.getByTestId('home-featured-event');
    expect(screen.getByTestId('home-featured-kind')).toHaveTextContent('Tournament');
    expect(screen.getByTestId('home-featured-status')).toHaveTextContent('Coming soon');
    expect(card).toHaveTextContent(/Nuevo Campo Cup/);
    for (const fact of ['16 teams', '5-a-side', '€12 per player']) expect(screen.getByText(fact)).toBeTruthy();
    expect(screen.queryByTestId('home-featured-join')).toBeNull();
    expect(screen.getByTestId('home-featured-coming-soon')).toHaveTextContent('Coming soon');
  });

  it('Coming soon opens the Coming soon screen (tournamentHref)', async () => {
    mockState = { status: 'ready', event: cup };
    await render(<FeaturedEvent refreshSignal={0} />);
    await fireEvent.press(screen.getByTestId('home-featured-coming-soon'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/leagues/coming-soon',
      params: { kind: 'tournament', name: 'Nuevo Campo Cup', scope: 'limassol', format: '5-a-side', teams: '16' },
    });
  });

  it('sign-up open: the kind line and Join, which opens the tournament page', async () => {
    mockState = { status: 'ready', event: { ...cup, comingSoon: false, signUp: 'open' } };
    await render(<FeaturedEvent refreshSignal={0} />);
    expect(screen.getByTestId('home-featured-kind')).toHaveTextContent('Tournament');
    expect(screen.getByTestId('home-featured-status')).toHaveTextContent('Sign-up open');
    expect(screen.queryByTestId('home-featured-coming-soon')).toBeNull();
    await fireEvent.press(screen.getByTestId('home-featured-join'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/tournament/[id]', params: { id: 't1' } });
  });

  // Android bug hunt 12 Dec (bug 10): only Join answered a tap. The whole
  // card now opens the event, read as one button with its kind and status.
  it('tapping anywhere on the card opens the event, the same place Join goes', async () => {
    mockState = { status: 'ready', event: { ...cup, comingSoon: false, signUp: 'open' } };
    await render(<FeaturedEvent refreshSignal={0} />);
    const card = screen.getByTestId('home-featured-event');
    expect(card.props.accessibilityRole).toBe('button');
    expect(card.props.accessibilityLabel).toBe('Nuevo Campo Cup, Tournament, Sign-up open');
    await fireEvent.press(card);
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/leagues/tournament/[id]', params: { id: 't1' } });
  });

  it('the fee is the short form only, never the organiser line; cents show when not whole', async () => {
    mockState = { status: 'ready', event: { ...cup, entryFeeCents: 650 } };
    await render(<FeaturedEvent refreshSignal={0} />);
    expect(screen.getByText('€6.50 per player')).toBeTruthy();
    expect(screen.getByTestId('home-featured-event')).not.toHaveTextContent(/organiser/);
  });

  it('no team limit (EFEK): no teams pill, never "null teams"', () => {
    expect(featuredEventFacts({ ...cup, maxTeams: null, entryFeeCents: 0 })).toEqual(['5-a-side']);
  });

  it('the format in the language shown: «5x5» in Greek, never "5-a-side" (WORDS-GREEK-GAMES)', async () => {
    await i18n.changeLanguage('el');
    try {
      expect(featuredEventFacts({ ...cup, maxTeams: null, entryFeeCents: 0 })).toEqual(['5x5']);
      expect(featuredEventFacts(event)[0]).toBe('5x5');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('no fee: that part is left out', async () => {
    mockState = { status: 'ready', event: { ...cup, entryFeeCents: 0 } };
    await render(<FeaturedEvent refreshSignal={0} />);
    expect(featuredEventFacts({ ...cup, entryFeeCents: 0 })).toEqual(['16 teams', '5-a-side']);
    expect(screen.getByTestId('home-featured-event')).not.toHaveTextContent(/€/);
  });

  it('words: labels only, buttons 1-3 words starting with a verb or the Coming soon state', async () => {
    for (const comingSoon of [true, false]) {
      mockState = { status: 'ready', event: { ...cup, comingSoon, signUp: comingSoon ? 'not_open' : 'open' } };
      const view = await render(<FeaturedEvent refreshSignal={0} />);
      // Bug hunt 12 Dec (bug 10): the card is a button too; the words rule is for Join / Coming soon.
      const button = screen.getByTestId(comingSoon ? 'home-featured-coming-soon' : 'home-featured-join');
      expect(button.props.accessibilityLabel.split(' ').length).toBeLessThanOrEqual(3);
      expect(screen.getByText('Featured event')).toBeTruthy();
      expect(screen.getByTestId('home-featured-event')).not.toHaveTextContent(/\.\s|!/);
      await view.unmount();
    }
  });
});

// Home polish (Panos, 11 December; spec 15 section 0.2.1): «Tournament ·
// Sign-up open» was two facts in one green pill. The type is a leagues pill
// on its Soft, the status a plain grey fact pill; the trophy circle takes the
// leagues tone and the section header the events circle. Green stays only on
// the Join button.
describe('Home "Featured event": feature colours (Home polish, 11 December)', () => {
  const hidden = { includeHiddenElements: true };

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: type in leagues, status grey, trophy in leagues, header in events', async (appearance, palette) => {
    for (const shown of [cup, { ...cup, comingSoon: false, signUp: 'open' as const }, event]) {
      mockState = { status: 'ready', event: shown };
      const view = await render(withTheme(<FeaturedEvent refreshSignal={0} />, { appearance }));
      expect(flatStyle(screen.getByTestId('home-featured-kind')).backgroundColor).toBe(palette.featureLeaguesSoft);
      expect(flatStyle(screen.getByText(shown.kind === 'league' ? 'League' : 'Tournament')).color).toBe(palette.featureLeagues);
      // The status: the same translucent grey fact pill as the other facts on night.
      expect(flatStyle(screen.getByTestId('home-featured-status')).backgroundColor).toBe(palette.onNightPill);
      const status = shown.kind === 'tournament' && shown.signUp === 'not_open' ? 'Coming soon' : 'Sign-up open';
      expect(flatStyle(screen.getByTestId('home-featured-status'))).not.toMatchObject({ backgroundColor: palette.green });
      expect(screen.getByTestId('home-featured-status')).toHaveTextContent(status);
      expect(flatStyle(screen.getByTestId('home-featured-mark', hidden)).backgroundColor).toBe(palette.featureLeaguesSoft);
      expect(screen.getByTestId('icon-trophy.fill', hidden).props.color).toBe(palette.featureLeagues);
      expect(flatStyle(screen.getByTestId('section-header-icon', hidden)).backgroundColor).toBe(palette.featureEventsSoft);
      expect(screen.getByTestId('icon-flag.fill', hidden).props.color).toBe(palette.featureEvents);
      // No green text left on the card but the Join button.
      for (const text of screen.getAllByText(/./)) {
        if (flatStyle(text).color === palette.green) expect(text).toHaveTextContent('Join');
      }
      await view.unmount();
    }
  });

  it('one fact per pill: no «·» joins the type and the status', async () => {
    mockState = { status: 'ready', event: cup };
    await render(<FeaturedEvent refreshSignal={0} />);
    expect(screen.queryByText(/Tournament ·/)).toBeNull();
  });
});
