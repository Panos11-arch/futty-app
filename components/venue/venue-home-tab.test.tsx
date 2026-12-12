// S17: the venue page's Home tab gets the venue on a map and today's weather
// there (spec 15 section 0.6: info, Directions · Website · Call, map, weather,
// hours, ...). Each is hidden when the venue has no coordinates or there is
// no forecast; with neither and nothing else, the tab's empty state.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';

import { flatStyle, loadWithFile } from '@/components/ui/test-utils';
import { VenueHomeTab, type VenueHomeProps } from '@/components/venue/venue-home-tab';
import type { GameWeather } from '@/lib/weather';
import { ATTRIBUTION, CALM_FORECAST } from '@/lib/weather.fixtures';
import type { VenuePageData } from '@/lib/venue-page';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

loadWithFile(Image);

const data: VenuePageData = {
  venue: {
    id: 'v1',
    name: 'Nuevo Campo',
    city: 'Limassol',
    address: 'Germasogeia',
    google_maps_link: null,
    phone: null,
    website: null,
    instagram: null,
    is_live: true,
  },
  bookable: true,
  cancellation: { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 },
  photos: [],
  amenities: [],
  pitches: [],
  prices: [],
  hours: [],
  offers: [],
  menu: [],
};

const NOW = { day: '2026-11-27', start: '14:00', end: '15:00' };
const today: GameWeather = {
  attribution: ATTRIBUTION,
  window: { ...NOW, status: 'forecast', forecast: { ...CALM_FORECAST, temp_min_c: 22, temp_max_c: 22, condition: 'Clear' } },
};

function home(over: Partial<VenueHomeProps> = {}): VenueHomeProps {
  return {
    highlights: { status: 'ready', data: { topPlayers: [], results: [] } },
    onRetry: jest.fn(),
    onPlayer: jest.fn(),
    onTeam: jest.fn(),
    coordinates: { latitude: 34.69, longitude: 33.09 },
    weather: { weather: today, loading: false },
    onMap: jest.fn(),
    ...over,
  };
}

async function renderHome(props: VenueHomeProps, onBookTab = jest.fn()) {
  await render(<VenueHomeTab data={data} photoUrls={{}} home={props} onBookTab={onBookTab} />);
}

describe('Venue Home tab: map and today\'s weather (S17)', () => {
  it('the venue on a map, then today\'s weather with Apple\'s mark', async () => {
    await renderHome(home());
    expect(screen.getByTestId('venue-map')).toBeTruthy();
    expect(screen.getByTestId('venue-map-pin')).toBeTruthy();
    expect(screen.getByText('Weather')).toBeTruthy();
    expect(screen.getByText('22° · Clear at 14:00')).toBeTruthy();
    expect(screen.getByLabelText('Apple Weather')).toBeTruthy();
    expect(screen.queryByText('Nothing here yet.')).toBeNull();
  });

  it('tapping the map or its pin opens Directions', async () => {
    const props = home();
    await renderHome(props);
    await fireEvent.press(screen.getByTestId('venue-map'));
    await fireEvent.press(screen.getByTestId('venue-map-pin'));
    expect(props.onMap).toHaveBeenCalledTimes(2);
  });

  it('the map is centred on the venue', async () => {
    await renderHome(home());
    const region = JSON.parse(screen.getByTestId('venue-map').props.accessibilityHint);
    expect(region).toMatchObject({ latitude: 34.69, longitude: 33.09 });
  });

  it('no coordinates: no map, and no weather (the server has none to give)', async () => {
    await renderHome(home({ coordinates: null, weather: { weather: { attribution: null, window: { ...NOW, status: 'unavailable' } }, loading: false } }));
    expect(screen.queryByTestId('venue-map')).toBeNull();
    expect(screen.queryByTestId('weather-strip')).toBeNull();
  });

  it('no WeatherKit (unavailable): the map stays, the weather is hidden', async () => {
    await renderHome(home({ weather: { weather: { attribution: null, window: { ...NOW, status: 'unavailable' } }, loading: false } }));
    expect(screen.getByTestId('venue-map')).toBeTruthy();
    expect(screen.queryByText('Weather')).toBeNull();
  });

  it('while the weather loads: a placeholder', async () => {
    await renderHome(home({ weather: { weather: null, loading: true } }));
    expect(screen.getByTestId('weather-strip-loading')).toBeTruthy();
  });

  it('nothing at all: the empty state and its one button', async () => {
    const onBookTab = jest.fn();
    await renderHome(
      home({ coordinates: null, weather: { weather: { attribution: null, window: { ...NOW, status: 'unavailable' } }, loading: false } }),
      onBookTab,
    );
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Book a time'));
    expect(onBookTab).toHaveBeenCalled();
  });
});

describe("N3b: the venue's reviews on the Home tab", () => {
  const empty = { coordinates: null, weather: { weather: { attribution: null, window: { ...NOW, status: 'unavailable' as const } }, loading: false } };
  const oneReview = {
    id: 'r1',
    name: 'Ann',
    avatar: null,
    stars: 5,
    created_at: '2026-12-05T18:30:00Z',
    comment: 'Great pitch',
    can_report: false,
    reply: null,
  };

  it('the Reviews section after the recent results', async () => {
    await renderHome(
      home({ reviews: { state: { status: 'ready', data: { can_reply: false, reviews: [oneReview], has_more: false } }, onRetry: jest.fn() } }),
    );
    expect(screen.getByTestId('venue-reviews')).toBeTruthy();
    expect(screen.getByText('Great pitch')).toBeTruthy();
  });

  it('a review keeps the tab from being empty', async () => {
    await renderHome(
      home({
        ...empty,
        reviews: { state: { status: 'ready', data: { can_reply: false, reviews: [oneReview], has_more: false } }, onRetry: jest.fn() },
      }),
    );
    expect(screen.queryByText('Nothing here yet.')).toBeNull();
    expect(screen.getByTestId('venue-reviews')).toBeTruthy();
  });

  it('no reviews and nothing else: still the empty state', async () => {
    await renderHome(
      home({ ...empty, reviews: { state: { status: 'ready', data: { can_reply: false, reviews: [], has_more: false } }, onRetry: jest.fn() } }),
    );
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
  });

  it('while they load, the tab waits (not empty)', async () => {
    await renderHome(home({ ...empty, reviews: { state: { status: 'loading' }, onRetry: jest.fn() } }));
    expect(screen.queryByText('Nothing here yet.')).toBeNull();
    expect(screen.getByTestId('venue-reviews-loading')).toBeTruthy();
  });
});

describe('S22 (b): players and teams on the Home tab', () => {
  it('a top player opens through onPlayer with their id', async () => {
    const onPlayer = jest.fn();
    await renderHome(
      home({
        onPlayer,
        highlights: {
          status: 'ready',
          data: { topPlayers: [{ profileId: 'pl1', name: 'Ann Player', kit: null, rating: '8.1', matches: 3 }], results: [] },
        },
      }),
    );
    await fireEvent.press(screen.getByTestId('venue-top-player-pl1'));
    expect(onPlayer).toHaveBeenCalledWith('pl1');
  });

  it('a result side with a team opens it; Bibs / Non-bibs are text', async () => {
    const onTeam = jest.fn();
    await renderHome(
      home({
        onTeam,
        highlights: {
          status: 'ready',
          data: {
            topPlayers: [],
            results: [
              { matchId: 'm1', day: 'Fri', sides: [{ label: 'Lions', teamId: 't1', score: 3 }, { label: 'Tigers', teamId: 't2', score: 1 }] },
              { matchId: 'm2', day: 'Thu', sides: [{ label: 'Bibs', teamId: null, score: 2 }, { label: 'Non-bibs', teamId: null, score: 2 }] },
            ],
          },
        },
      }),
    );
    await fireEvent.press(screen.getByTestId('venue-result-team-m1-a'));
    expect(onTeam).toHaveBeenLastCalledWith('t1');
    await fireEvent.press(screen.getByTestId('venue-result-team-m1-b'));
    expect(onTeam).toHaveBeenLastCalledWith('t2');
    expect(screen.queryByTestId('venue-result-team-m2-a')).toBeNull();
    expect(screen.queryByTestId('venue-result-team-m2-b')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bibs' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Non-bibs' })).toBeNull();
  });
});

describe('R5b D: one score format', () => {
  it('shows a result as "2 : 1" (formatScore), never "2 – 1"', async () => {
    await renderHome(
      home({
        highlights: {
          status: 'ready',
          data: {
            topPlayers: [],
            results: [
              { matchId: 'm1', day: 'Fri', sides: [{ label: 'Lions', teamId: 't1', score: 2 }, { label: 'Tigers', teamId: 't2', score: 1 }] },
            ],
          },
        },
      }),
    );
    const result = screen.getByTestId('venue-result-m1');
    expect(result).toHaveTextContent(/2 : 1/);
    expect(result).not.toHaveTextContent(/2 – 1/);
  });
});

describe('R7b: Your credit here', () => {
  async function withTheme(props: VenueHomeProps, settings: Record<string, unknown>) {
    const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
    await render(
      <TestThemeProvider settings={settings}>
        <VenueHomeTab data={data} photoUrls={{}} home={props} onBookTab={jest.fn()} />
      </TestThemeProvider>,
    );
  }

  it('the player’s credit here (the server’s amount) and Add credit, which opens Add credit for this venue', async () => {
    const onAdd = jest.fn();
    await renderHome(home({ credit: { availableCents: 1860, canAdd: true, onAdd } }));
    expect(screen.getByText('Your credit here')).toBeTruthy();
    expect(screen.getByTestId('venue-credit-amount')).toHaveTextContent('€18.60');
    await fireEvent.press(screen.getByRole('button', { name: 'Add credit' }));
    expect(onAdd).toHaveBeenCalled();
  });

  it('no credit yet: €0.00', async () => {
    await renderHome(home({ credit: { availableCents: 0, canAdd: true, onAdd: jest.fn() } }));
    expect(screen.getByTestId('venue-credit-amount')).toHaveTextContent('€0.00');
    // Bug hunt 1a, bug 31: read as the money, never «0 λεπτά» ("0 minutes").
    expect(screen.getByLabelText('Your credit here, €0.00')).toBeTruthy();
  });

  it('in Greek, the screen reader says «Η πίστωσή σου εδώ, 0,00 €»', async () => {
    const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
    await i18n.changeLanguage('el');
    try {
      await renderHome(home({ credit: { availableCents: 0, canAdd: true, onAdd: jest.fn() } }));
      expect(screen.getByLabelText(/^Η πίστωσή σου εδώ, 0,00\s€$/)).toBeTruthy();
      expect(screen.queryByLabelText(/λεπτ/)).toBeNull();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('a venue that doesn’t sell credit: the credit, no Add credit', async () => {
    await renderHome(home({ credit: { availableCents: 480, canAdd: false, onAdd: jest.fn() } }));
    expect(screen.getByTestId('venue-credit-amount')).toHaveTextContent('€4.80');
    expect(screen.queryByTestId('venue-credit-add')).toBeNull();
  });

  it('signed out, off, or the demo venue (no credit given): no row', async () => {
    await renderHome(home({ credit: null }));
    expect(screen.queryByTestId('venue-credit')).toBeNull();
    expect(screen.queryByText('Add credit')).toBeNull();
  });

  it('the row keeps the tab from being empty', async () => {
    await renderHome(home({ coordinates: null, weather: undefined, credit: { availableCents: 0, canAdd: true, onAdd: jest.fn() } }));
    expect(screen.queryByText('Nothing here yet.')).toBeNull();
    expect(screen.getByTestId('venue-credit')).toBeTruthy();
  });

  it('200%: the words grow and are never cut; the row wraps', async () => {
    const credit = { availableCents: 1860, canAdd: true, onAdd: jest.fn() };
    await withTheme(home({ credit }), { textScale: 2 });
    const big = screen.getByTestId('venue-credit-amount');
    expect(big.props.numberOfLines).toBeUndefined();
    const bigSize = Number(flatStyle(big).fontSize);
    await withTheme(home({ credit }), { textScale: 1 });
    expect(bigSize).toBeGreaterThan(Number(flatStyle(screen.getAllByTestId('venue-credit-amount').at(-1)!).fontSize));
  });

  it('dark: the card is the dark surface', async () => {
    const { darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    await withTheme(home({ credit: { availableCents: 0, canAdd: true, onAdd: jest.fn() } }), { appearance: 'dark' });
    expect(flatStyle(screen.getByTestId('venue-credit')).backgroundColor).toBe(darkPalette.surface);
  });
});
