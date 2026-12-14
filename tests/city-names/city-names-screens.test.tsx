// City names in Greek (Panos's iPhone retest, 14 December): every city, town
// and area on screen goes through cityLabel (lib/find-match.ts, body in
// lib/city-label.ts). The book-search filter sheet's «Περιοχή» chips, the
// "Coming soon" cards (venues.city as stored, "City (Area)"), the venue result
// card's area, and the Community post card («Ψάχνει αντίπαλο»), in Greek and
// English, at 100% and 200% (the app's slider and the phone's text size),
// light and dark, never cut. The server is always sent its own name.
import { fireEvent, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';

import { ComingSoonCard } from '@/components/booking/book-search/coming-soon-card';
import { FilterSheet } from '@/components/booking/book-search/filter-sheet';
import { VenueResultCard } from '@/components/booking/book-search/venue-result-card';
import { SquadPostCard } from '@/components/community/squad-post-card';
import { loadWithFile } from '@/components/ui/test-utils';
import { defaultBookQuery, placeLabel, type BookResult, type SearchOptions } from '@/lib/booking-search';
import { postChips } from '@/lib/community-feed';
import { i18n } from '@/lib/i18n';
import type { League } from '@/lib/leagues';
import { areaLabel, buildLeagueDirectory } from '@/lib/match/league-directory';
import { totwAreaText } from '@/lib/match/area-name';
import { cityName } from '@/lib/match/profile-summary-api';
import { cityLabel as cardCityLabel } from '@/lib/player-card';
import { savedSearchDetail } from '@/lib/saved-searches';
import { venueCardLine, venueShareMessage } from '@/lib/venue-page';
import { post } from '@/tests/community/fixtures';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
loadWithFile(Image);

const TODAY = '2026-12-15';
const options: SearchOptions = {
  today: TODAY,
  window_days: 7,
  is_premium: false,
  six_on_five_available: true,
  game_lengths: [60, 90],
  default_game_length: 60,
};
const query = { ...defaultBookQuery(options, '5-a-side'), amenities: [] };
const TOWNS = ['Nicosia', 'Paphos', 'Paralimni', 'Ayia Napa'];
const result: BookResult = {
  venue_id: 'v1',
  name: 'Alpha Arena',
  town: 'Nicosia',
  area: 'Lakatamia',
  photo_path: null,
  photoUrl: null,
  amenities: [],
  is_favourite: false,
  from_player_cents: 680,
  slots: [{ day: TODAY, start: '18:00', end: '19:00', player_cents: 680 }],
};

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe.each(CASES)('in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  beforeEach(async () => {
    await i18n.changeLanguage('el');
  });

  it('the filter sheet: «Περιοχή» chips in Greek, the server is sent its own town', async () => {
    const onDraftChange = jest.fn();
    await show(
      <FilterSheet
        visible
        onClose={jest.fn()}
        value={{ ...query, place: { kind: 'town', town: 'Paphos' } }}
        defaults={query}
        lengths={[60, 90]}
        sixOnFiveAllowed
        count={2}
        towns={TOWNS}
        onDraftChange={onDraftChange}
        onApply={jest.fn()}
      />,
      scheme,
      slider,
      phoneScale,
    );
    expect(screen.getByText('Περιοχή')).toBeTruthy();
    for (const town of ['Λευκωσία', 'Πάφος', 'Παραλίμνι', 'Ayia Napa']) {
      expect(screen.getByText(town)).toBeTruthy();
      expectNotCut(town);
    }
    expect(screen.queryByText('Nicosia')).toBeNull();
    expect(screen.queryByText('Paralimni')).toBeNull();
    // The testIDs keep the stored town; the picked one is filled and announced.
    expect(screen.getByTestId('book-filter-area-Paphos').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('book-filter-area-Nicosia').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId('book-filter-area-Paralimni'));
    expect(onDraftChange).toHaveBeenLastCalledWith(expect.objectContaining({ place: { kind: 'town', town: 'Paralimni' } }));
  });

  it('a venue that is not live yet: "City (Area)" in Greek, both parts', async () => {
    await show(
      <>
        <ComingSoonCard venue={{ id: 's1', name: 'Soon Arena', city: 'Nicosia (Lakatamia)' }} />
        <ComingSoonCard venue={{ id: 's2', name: 'Korakou Pitch', city: 'Korakou (Solea, Nicosia district)' }} />
        <ComingSoonCard venue={{ id: 's3', name: 'Unsure Arena', city: 'Nicosia (unconfirmed)' }} />
        <ComingSoonCard venue={{ id: 's4', name: 'Far Arena', city: 'Atlantis (Somewhere)' }} />
      </>,
      scheme,
      slider,
      phoneScale,
    );
    for (const place of ['Λευκωσία (Λακατάμια)', 'Κοράκου (Σολέα, επαρχία Λευκωσίας)', 'Λευκωσία', 'Atlantis (Somewhere)']) {
      expect(screen.getByText(place)).toBeTruthy();
      expectNotCut(place);
    }
    expect(screen.queryByText(/unconfirmed/)).toBeNull();
  });

  it('a venue result card: the area and the town in Greek', async () => {
    await show(
      <VenueResultCard result={result} severalDays={false} timesDisabled={false} onOpen={jest.fn()} onTime={jest.fn()} onFavourite={jest.fn()} />,
      scheme,
      slider,
      phoneScale,
    );
    expect(screen.getByText('Λακατάμια · Λευκωσία')).toBeTruthy();
    expectNotCut('Λακατάμια · Λευκωσία');
  });

  it('the Community post cards («Ψάχνει αντίπαλο», «Ψάχνει παίκτες»): the city chip in Greek', async () => {
    await show(
      <>
        <SquadPostCard item={post({ item_id: 'o1', post_type: 'opposition', spots: null, venue_city: 'Paphos (Geroskipou)' })} />
        <SquadPostCard item={post({ item_id: 'p2', venue_city: 'Paralimni' })} />
      </>,
      scheme,
      slider,
      phoneScale,
    );
    expect(screen.getByText(/^Ψάχνει αντίπαλο/)).toBeTruthy();
    for (const city of ['Πάφος (Γεροσκήπου)', 'Παραλίμνι']) {
      expect(screen.getByText(city)).toBeTruthy();
      expectNotCut(city);
    }
    expect(screen.queryByText(/Paphos|Paralimni/)).toBeNull();
  });
});

describe('in English, word for word as stored', () => {
  it('the filter sheet chips', async () => {
    await show(
      <FilterSheet visible onClose={jest.fn()} value={query} defaults={query} lengths={[60]} sixOnFiveAllowed count={1} towns={TOWNS} onDraftChange={jest.fn()} onApply={jest.fn()} />,
      'light',
      1,
      1,
    );
    expect(screen.getByText('Area')).toBeTruthy();
    for (const town of TOWNS) expect(screen.getByText(town)).toBeTruthy();
  });

  it('the coming-soon card, the result card and the post card', async () => {
    await show(
      <>
        <ComingSoonCard venue={{ id: 's1', name: 'Soon Arena', city: 'Nicosia (Lakatamia)' }} />
        <ComingSoonCard venue={{ id: 's2', name: 'Korakou Pitch', city: 'Korakou (Solea, Nicosia district)' }} />
        <ComingSoonCard venue={{ id: 's3', name: 'Unsure Arena', city: 'Nicosia (unconfirmed)' }} />
        <VenueResultCard result={result} severalDays={false} timesDisabled={false} onOpen={jest.fn()} onTime={jest.fn()} onFavourite={jest.fn()} />
        <SquadPostCard item={post({ item_id: 'o1', post_type: 'opposition', spots: null, venue_city: 'Paphos (Geroskipou)' })} />
      </>,
      'dark',
      1,
      1,
    );
    for (const text of ['Nicosia (Lakatamia)', 'Korakou (Solea, Nicosia district)', 'Nicosia', 'Lakatamia · Nicosia', 'Paphos (Geroskipou)']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByText(/^Looking for opposition/)).toBeTruthy();
  });
});

describe('the lib lines that show a city', () => {
  const venue = { name: 'Alpha Arena', address: '1 Main St', city: 'Nicosia (Strovolos)', google_maps_link: null };

  it('English: as stored', () => {
    expect(placeLabel({ kind: 'town', town: 'Paralimni' })).toBe('Paralimni');
    expect(postChips(post({ venue_city: 'Paphos (Geroskipou)' })).find((c) => c.key === 'city')?.label).toBe('Paphos (Geroskipou)');
    expect(savedSearchDetail({ minutes: 60, format: null, city: 'Nicosia', area: 'Nicosia (Strovolos)' })).toContain('Nicosia (Strovolos)');
    expect(venueCardLine(venue)).toBe('1 Main St, Nicosia (Strovolos)');
  });

  it('Greek: the search bar town, the post chip, a saved search, the venue line and its share text', async () => {
    await i18n.changeLanguage('el');
    expect(placeLabel({ kind: 'town', town: 'Paralimni' })).toBe('Παραλίμνι');
    expect(postChips(post({ venue_city: 'Paphos (Geroskipou)' })).find((c) => c.key === 'city')?.label).toBe('Πάφος (Γεροσκήπου)');
    expect(savedSearchDetail({ minutes: 60, format: null, city: 'Nicosia', area: 'Nicosia (Strovolos)' })).toContain('Λευκωσία (Στρόβολος)');
    expect(savedSearchDetail({ minutes: 60, format: null, city: 'Limassol', area: null })).toContain('Λεμεσός');
    expect(venueCardLine(venue)).toBe('1 Main St, Λευκωσία (Στρόβολος)');
    expect(venueShareMessage(venue)).toContain('1 Main St, Λευκωσία (Στρόβολος)');
  });
});

describe('the other city helpers go through the same one', () => {
  it('player card, profile summary, league areas and the Team of the Week area', async () => {
    await i18n.changeLanguage('el');
    expect(cardCityLabel('Nicosia')).toBe('Λευκωσία');
    expect(cardCityLabel('Paralimni')).toBe('Παραλίμνι');
    expect(cityName('Limassol')).toBe('Λεμεσός');
    expect(cityName('Nicosia (Lakatamia)')).toBe('Λευκωσία (Λακατάμια)');
    expect(areaLabel('paralimni')).toBe('Παραλίμνι');
    expect(areaLabel('ayia napa')).toBe('Ayia Napa');
    expect(totwAreaText({ area: 'city', area_key: 'paralimni', area_name: 'Paralimni' })).toBe('Παραλίμνι');
    expect(totwAreaText({ area: 'city', area_key: 'ayia napa', area_name: 'Ayia Napa' })).toBe('Ayia Napa');
  });

  it('English stays as stored', () => {
    expect(cardCityLabel('Paralimni')).toBe('Paralimni');
    expect(cityName('Nicosia (Lakatamia)')).toBe('Nicosia (Lakatamia)');
    expect(areaLabel('paralimni')).toBe('Paralimni');
    expect(areaLabel('ayia napa')).toBe('Ayia Napa');
  });
});

describe('the league city lists keep only their current cities', () => {
  it('a town and area with new words is no league city: the directory lists only the leagues it has', async () => {
    await i18n.changeLanguage('el');
    const league = (id: string, scope: string): League => ({ id, name: `L${id}`, format: '5-a-side', scope, stage: 'signup', start_date: null, season_weeks: null, capacity: 8, parent_league_id: null });
    const dir = buildLeagueDirectory([league('1', 'Limassol'), league('2', 'Nicosia')], []);
    expect(dir.cities.map((c) => c.label)).toEqual(['Λευκωσία', 'Λεμεσός']);
  });
});
