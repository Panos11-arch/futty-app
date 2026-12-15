import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Image } from 'expo-image';

import { loadWithFile } from '@/components/ui/test-utils';
import { VenuePageView, venueFacts, type VenuePageViewProps } from '@/components/venue/venue-page-view';
import type { BookSelection } from '@/lib/venue-book';
import type { VenueHighlights } from '@/lib/venue-highlights';
import type { VenuePageState } from '@/lib/use-venue-page';
import type { VenuePageData } from '@/lib/venue-page';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
}));
// The view only formats; offerPrices' module also holds A8's server calls.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

loadWithFile(Image);

const bare: VenuePageData = {
  venue: {
    id: 'v1',
    name: 'Nuevo Campo',
    city: 'Nicosia (Strovolos)',
    address: '2 Aristidou Street, Latsia',
    google_maps_link: null,
    phone: null,
    website: null,
    instagram: null,
    is_live: true,
  },
  bookable: false,
  cancellation: { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 },
  photos: [],
  amenities: [],
  pitches: [],
  prices: [],
  hours: [],
  offers: [],
  menu: [],
};

const full: VenuePageData = {
  ...bare,
  venue: { ...bare.venue, phone: '+357 22 123456', website: 'nuevocampo.example.com' },
  bookable: true,
  photos: [
    { storage_path: 'V001/a.jpg', pitch_id: null },
    { storage_path: 'V001/b.jpg', pitch_id: null },
  ],
  amenities: [
    { kind: 'parking', note: 'free' },
    { kind: 'showers', note: null },
    { kind: 'other', note: 'Physio on Saturdays' },
  ],
  pitches: [
    {
      id: 'p1',
      name: 'Pitch 1',
      size: '5-a-side',
      formats: ['5-a-side'],
      surface: 'Artificial grass',
      indoor: false,
      description: null,
      is_open: true,
    },
  ],
  prices: [{ format: '5-a-side', hour_cents: 6000 }],
  hours: [{ weekday: 1, opens: '15:00:00', closes: '23:00:00' }],
  offers: [
    {
      id: 'o1',
      name: 'Lemonade',
      description: null,
      price_cents: 300,
      offer_text: 'Lemonade after your match',
      offer_price_cents: 250,
      photo_path: 'V001/items/lemonade.jpg',
      available_from: '15:00:00',
      available_to: '23:59:59',
      available_weekdays: [1, 2, 3, 4, 5],
    },
  ],
};

const urls = {
  'V001/a.jpg': 'https://signed/a',
  'V001/b.jpg': 'https://signed/b',
  'V001/items/lemonade.jpg': 'https://signed/l',
};

const ready = (data: VenuePageData, photoUrls: Record<string, string> = {}): VenuePageState => ({
  status: 'ready',
  data,
  photoUrls,
});

const highlights: VenueHighlights = {
  topPlayers: [{ profileId: 'pl1', name: 'Andreas K', kit: null, rating: '8.3', matches: 4 }],
  results: [
    {
      matchId: 'm1',
      day: 'Fri 20 Nov',
      sides: [
        { label: 'Lions', teamId: 't1', score: 4 },
        { label: 'Bibs', teamId: null, score: 0 },
      ],
    },
  ],
};

const selection: BookSelection = { day: '2026-11-26', start: null, minutes: 60, format: '5-a-side', playersPerSide: 5 };
const now = new Date('2026-11-26T08:00:00Z');

function props(state: VenuePageState, over: Partial<VenuePageViewProps> = {}): VenuePageViewProps {
  return {
    state,
    tab: 'home',
    onTabChange: jest.fn(),
    onRetry: jest.fn(),
    onBack: jest.fn(),
    onShare: jest.fn(),
    onDirections: jest.fn(),
    onOpenUrl: jest.fn(),
    home: {
      highlights: { status: 'ready', data: { topPlayers: [], results: [] } },
      onRetry: jest.fn(),
      onPlayer: jest.fn(),
      onTeam: jest.fn(),
    },
    book: {
      options: { status: 'ready', data: { today: '2026-11-26', window_days: 6, is_premium: false, six_on_five_available: false } },
      formats: { status: 'ready', formats: ['5-a-side', '7-a-side'], pitchCount: 2 },
      slots: {
        status: 'ready',
        slots: [
          { start: '18:00', end: '19:00', available: false, priceCents: null },
          { start: '19:00', end: '20:00', available: true, priceCents: 6000 },
          { start: '20:00', end: '21:00', available: true, priceCents: 6000 },
        ],
      },
      pitches: null,
      selection,
      onSelect: jest.fn(),
      pitchKey: null,
      onPitch: jest.fn(),
      onContinue: jest.fn(),
      onRetry: jest.fn(),
      now,
    },
    ...over,
  };
}

// The server's La Rouleta quote for a 5-a-side at 20:00 with a free pair.
const rouletaOffer = {
  available: true,
  error: null,
  venue_id: 'v1',
  day: '2026-11-26',
  start_time: '20:00:00',
  end_time: '22:00:00',
  format: '5-a-side',
  pairs: [{ pitch_ids: ['p2', 'p3'], names: ['Pitch 2', 'Pitch 3'] }],
  team_cents: 6000,
  total_cents: 24000,
  format_players: 5,
  player_cents: 1200,
  teams: 4,
  signups_close_at: '2026-11-25T18:00:00Z',
  signup_close_hours: 24,
  my_teams: [],
};
const rouletaOk = { status: 'ready' as const, data: rouletaOffer };

const pitches = {
  status: 'ready' as const,
  data: [
    { pitch_ids: ['p2'], label: 'Pitch 2', kind: 'pitch' as const, surface: 'Artificial grass', indoor: false, price_cents: 6000 },
    { pitch_ids: ['p3'], label: 'Pitch 3', kind: 'pitch' as const, surface: 'Artificial grass', indoor: true, price_cents: 6000 },
  ],
};

describe('VenuePageView: the frame', () => {
  it('loading: skeletons in the shape of the page, no Continue bar', async () => {
    await render(<VenuePageView {...props({ status: 'loading' })} />);
    expect(screen.getByTestId('venue-page-loading')).toBeTruthy();
    expect(screen.getAllByTestId('skeleton-block').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('venue-book')).toBeNull();
  });

  it('a venue players can\'t see says so; an error has Try again', async () => {
    await render(<VenuePageView {...props({ status: 'not_found' })} />);
    expect(screen.getByText("This venue isn't on Futty")).toBeTruthy();
    const p = props({ status: 'error', message: 'network' });
    await render(<VenuePageView {...p} />);
    expect(screen.getByText('Could not load this venue.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(p.onRetry).toHaveBeenCalledTimes(1);
  });

  // Bug hunt 1a, bug 25: the page scrolled under the status bar.
  it('a solid strip of the page colour covers the status bar, over the scrolling page', async () => {
    const { lightPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    await render(<VenuePageView {...props(ready(full))} />);
    const strip = StyleSheet.flatten(screen.getByTestId('venue-status-bar').props.style);
    expect(strip).toMatchObject({ position: 'absolute', top: 0, height: 47, backgroundColor: lightPalette.canvas });
    // Drawn after the page, so it stays on top of it.
    const kids = screen.getByTestId('venue-status-bar').parent!.children;
    expect(kids.indexOf(screen.getByTestId('venue-status-bar'))).toBeGreaterThan(kids.indexOf(screen.getByTestId('venue-page')));
  });

  it('no photos: a placeholder with the initials and Back over it; Share in the hero', async () => {
    const p = props(ready(bare));
    await render(<VenuePageView {...p} />);
    expect(screen.getByTestId('venue-gallery-placeholder')).toBeTruthy();
    expect(screen.getByText('NC')).toBeTruthy();
    expect(screen.queryByTestId('venue-gallery-photo')).toBeNull();
    await fireEvent.press(screen.getByTestId('venue-back'));
    expect(p.onBack).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('venue-share'));
    expect(p.onShare).toHaveBeenCalled();
  });

  it('S13A: a "?" beside Share opens Futty AI, only when the page gives it', async () => {
    const onHelp = jest.fn();
    const { rerender } = await render(<VenuePageView {...props(ready(bare), { onHelp })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Ask Tina' }));
    expect(onHelp).toHaveBeenCalled();
    expect(within(screen.getByTestId('venue-ask-ai')).getByTestId('tina-avatar', { includeHiddenElements: true })).toBeTruthy();
    await rerender(<VenuePageView {...props(ready(bare))} />);
    expect(screen.queryByTestId('venue-ask-ai')).toBeNull();
  });

  it('photos swipe, and a tap opens them full screen', async () => {
    await render(<VenuePageView {...props(ready(full, urls))} />);
    expect(screen.getAllByTestId('venue-gallery-photo')).toHaveLength(2);
    expect(screen.getByLabelText('Photo 1 of 2 of Nuevo Campo')).toBeTruthy();
    expect(screen.queryByTestId('venue-photo-viewer')).toBeNull();
    await fireEvent.press(screen.getAllByTestId('venue-gallery-open')[1]);
    expect(screen.getByTestId('venue-photo-viewer')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('venue-photo-viewer')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('venue-photo-viewer')).toBeNull();
  });

  it('a photo the server couldn\'t sign is left out', async () => {
    await render(<VenuePageView {...props(ready(full, { 'V001/b.jpg': 'https://signed/b' }))} />);
    expect(screen.getAllByTestId('venue-gallery-photo')).toHaveLength(1);
  });

  it('the hero: name, the address, the city as a pill; Directions, Website and Call only when known', async () => {
    const p = props(ready(full));
    await render(<VenuePageView {...p} />);
    const hero = within(screen.getByTestId('venue-hero'));
    expect(hero.getByText('Nuevo Campo')).toBeTruthy();
    expect(hero.getByText('2 Aristidou Street, Latsia')).toBeTruthy();
    expect(within(screen.getByTestId('venue-hero-facts')).getByText('Nicosia (Strovolos)')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Directions' }));
    expect(p.onDirections).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Website' }));
    expect(p.onOpenUrl).toHaveBeenCalledWith('https://nuevocampo.example.com');
    await fireEvent.press(screen.getByRole('button', { name: 'Call' }));
    expect(p.onOpenUrl).toHaveBeenCalledWith('tel:+35722123456');

    await render(<VenuePageView {...props(ready(bare))} />);
    expect(screen.getByRole('button', { name: 'Directions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Website' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Call' })).toBeNull();
  });

  it('S5A: the amenities as icons with tiny labels under the card, on every tab; none entered, none shown', async () => {
    await render(<VenuePageView {...props(ready(full), { tab: 'book' })} />);
    const row = within(screen.getByTestId('venue-amenities'));
    expect(row.getByLabelText('Parking, free')).toBeTruthy();
    expect(row.getByText('Parking')).toBeTruthy();
    expect(row.getByTestId('icon-car.fill')).toBeTruthy();
    expect(row.getByLabelText('Physio on Saturdays')).toBeTruthy();
    await render(<VenuePageView {...props(ready(bare))} />);
    expect(screen.queryByTestId('venue-amenities')).toBeNull();
  });

  it('three tabs only, the chosen one selected; a tap changes tab', async () => {
    const p = props(ready(full), { tab: 'book' });
    await render(<VenuePageView {...p} />);
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Home', 'Book', 'Facilities']);
    expect(screen.getByTestId('venue-tab-book').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('venue-tab-home').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId('venue-tab-facilities'));
    expect(p.onTabChange).toHaveBeenCalledWith('facilities');
    expect(screen.queryByText(/Events|Academy|Open matches/)).toBeNull();
  });
});

describe('VenuePageView: Home', () => {
  it('opening hours, offers, top players and recent results; the map and weather wait for S17', async () => {
    const p = props(ready(full, urls), { home: { ...props(ready(full)).home, highlights: { status: 'ready', data: highlights } } });
    await render(<VenuePageView {...p} />);
    expect(screen.getByText('Opening hours')).toBeTruthy();
    expect(within(screen.getByTestId('venue-hours')).getByText('15:00–23:00')).toBeTruthy();
    expect(within(screen.getByTestId('venue-hours')).getAllByText('Closed')).toHaveLength(6);

    expect(screen.getByText('Lemonade')).toBeTruthy();
    expect(screen.getByText('€2.50')).toBeTruthy();
    expect(screen.getByText('Lemonade after your match')).toBeTruthy();
    expect(screen.getByText('Mon–Fri, 15:00–00:00')).toBeTruthy();
    expect(screen.getByTestId('venue-offer-o1')).toBeTruthy();

    expect(screen.getByText('Top players')).toBeTruthy();
    expect(within(screen.getByTestId('venue-top-player-pl1')).getByText('8.3')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('venue-top-player-pl1'));
    expect(p.home.onPlayer).toHaveBeenCalledWith('pl1');

    expect(screen.getByText('Recent results')).toBeTruthy();
    const result = within(screen.getByTestId('venue-result-m1'));
    expect(result.getByText('4 : 0')).toBeTruthy();
    expect(result.getByText('Fri 20 Nov')).toBeTruthy();
    await fireEvent.press(result.getByRole('button', { name: 'Lions' }));
    expect(p.home.onTeam).toHaveBeenCalledWith('t1');
    expect(result.queryByRole('button', { name: 'Bibs' })).toBeNull();

    expect(screen.queryByTestId('venue-map')).toBeNull();
    expect(screen.queryByTestId('venue-weather')).toBeNull();
  });

  it('each part hidden when empty; nothing at all is one line and Book', async () => {
    const p = props(ready(bare));
    await render(<VenuePageView {...p} />);
    for (const title of ['Opening hours', 'After the game', 'Top players', 'Recent results']) {
      expect(screen.queryByText(title)).toBeNull();
    }
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Book a time' }));
    expect(p.onTabChange).toHaveBeenCalledWith('book');
  });

  it('highlights loading shows skeletons; an error is one line with Try again', async () => {
    const base = props(ready(full));
    await render(<VenuePageView {...base} home={{ ...base.home, highlights: { status: 'loading' } }} />);
    expect(screen.getByTestId('venue-highlights-loading')).toBeTruthy();
    await render(
      <VenuePageView {...base} home={{ ...base.home, highlights: { status: 'error', message: 'Could not load this venue. Try again.' } }} />,
    );
    await fireEvent.press(within(screen.getByTestId('venue-highlights-error')).getByRole('button', { name: 'Try again' }));
    expect(base.home.onRetry).toHaveBeenCalled();
  });
});

describe('VenuePageView: Book', () => {
  it('format chips, the day strip, the length, and the free times with taken ones struck through', async () => {
    const p = props(ready(full), { tab: 'book' });
    await render(<VenuePageView {...p} />);
    expect(screen.getByTestId('venue-format-5-a-side').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('venue-format-7-a-side'));
    expect(p.book.onSelect).toHaveBeenLastCalledWith({ ...selection, format: '7-a-side' });

    // Today and the next 6 days (a standard account's window, from the server).
    expect(screen.getAllByTestId(/^venue-day-/)).toHaveLength(7);
    // R5b: the short weekday over the date's circle; the day is read in full.
    expect(within(screen.getByTestId('venue-day-2026-11-26')).getByText('Thu')).toBeTruthy();
    expect(screen.getByTestId('venue-day-2026-11-26').props.accessibilityLabel).toBe('Thu 26 Nov');
    expect(within(screen.getByTestId('venue-day-2026-11-26')).getByText('26')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('venue-day-2026-11-28'));
    expect(p.book.onSelect).toHaveBeenLastCalledWith({ ...selection, day: '2026-11-28', start: null });

    expect(screen.getByText('Time · 60 min')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('venue-length-90'));
    expect(p.book.onSelect).toHaveBeenLastCalledWith({ ...selection, minutes: 90, start: null });

    const taken = screen.getByTestId('venue-time-1800');
    expect(taken.props.accessibilityState).toMatchObject({ disabled: true });
    expect(taken.props.accessibilityLabel).toBe('18:00, taken');
    expect(within(taken).getByText('18:00')).toHaveStyle({ textDecorationLine: 'line-through' });
    await fireEvent.press(taken);
    expect(p.book.onSelect).not.toHaveBeenCalledWith(expect.objectContaining({ start: '18:00' }));
    await fireEvent.press(screen.getByTestId('venue-time-2000'));
    expect(p.book.onSelect).toHaveBeenLastCalledWith({ ...selection, start: '20:00' });
  });

  it('the lengths the server offers; no length chips when it offers one', async () => {
    const base = props(ready(full), { tab: 'book' });
    const options = (lengths: number[]) => ({
      status: 'ready' as const,
      data: { today: '2026-11-26', window_days: 6, is_premium: false, six_on_five_available: false, game_lengths: lengths },
    });
    await render(<VenuePageView {...base} book={{ ...base.book, options: options([60, 90]) }} />);
    expect(screen.getByTestId('venue-length-90')).toBeTruthy();
    expect(screen.queryByTestId('venue-length-120')).toBeNull();
    await render(<VenuePageView {...base} book={{ ...base.book, options: options([60]) }} />);
    expect(screen.queryByTestId('venue-length-60')).toBeNull();
    expect(screen.getByText('Time · 60 min')).toBeTruthy();
  });

  it('6 v 6 only where the venue allows it on 5-a-side', async () => {
    const allowing = { ...full, venue: { ...full.venue, allows_6v6_on_5s: true } };
    const p = props(ready(allowing), { tab: 'book' });
    await render(<VenuePageView {...p} />);
    await fireEvent.press(screen.getByTestId('venue-sides-6'));
    expect(p.book.onSelect).toHaveBeenLastCalledWith({ ...selection, playersPerSide: 6, start: null });
    await render(<VenuePageView {...props(ready(full), { tab: 'book' })} />);
    expect(screen.queryByTestId('venue-sides-6')).toBeNull();
  });

  it('a time chosen: the pitches with the server\'s prices, the first preselected, and Continue with the choice', async () => {
    const base = props(ready(full), { tab: 'book' });
    const book = { ...base.book, selection: { ...selection, start: '20:00' }, pitches };
    await render(<VenuePageView {...base} book={book} />);
    expect(within(screen.getByTestId('venue-book-pitch-1')).getByText('Pitch 2')).toBeTruthy();
    expect(within(screen.getByTestId('venue-book-pitch-1')).getByText('€60.00')).toBeTruthy();
    expect(screen.getByTestId('venue-book-pitch-1').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('Thu 26 Nov · 20:00')).toBeTruthy();
    expect(screen.getByText('Pitch 2 · 5-a-side')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('venue-book-pitch-2'));
    expect(book.onPitch).toHaveBeenCalledWith('p3');
    await fireEvent.press(screen.getByTestId('venue-book'));
    expect(book.onContinue).toHaveBeenCalledWith('p2');
  });

  it('P4a: a La Rouleta row once a format and time are chosen, only where the page offers it', async () => {
    const base = props(ready(full), { tab: 'book' });
    const onLaRouleta = jest.fn();
    await render(<VenuePageView {...base} book={{ ...base.book, onLaRouleta, laRouleta: rouletaOk }} />);
    expect(screen.queryByTestId('venue-la-rouleta')).toBeNull();

    await render(<VenuePageView {...base} book={{ ...base.book, selection: { ...selection, start: '20:00' }, pitches, onLaRouleta, laRouleta: rouletaOk }} />);
    expect(screen.getByText('4 teams, 2 pitches, 2 hours')).toBeTruthy();
    // Bug hunt 1a, bug 7: right under the times, above the pitch list.
    const order = screen.toJSON() ? JSON.stringify(screen.toJSON()) : '';
    expect(order.indexOf('venue-la-rouleta')).toBeGreaterThan(order.indexOf('venue-time-2000'));
    expect(order.indexOf('venue-la-rouleta')).toBeLessThan(order.indexOf('venue-book-pitch-1'));
    await fireEvent.press(screen.getByTestId('venue-la-rouleta'));
    expect(onLaRouleta).toHaveBeenCalled();

    await render(<VenuePageView {...base} book={{ ...base.book, selection: { ...selection, start: '20:00' }, pitches }} />);
    expect(screen.queryByTestId('venue-la-rouleta')).toBeNull();
  });

  // Bug, 11 December (E2E Arena: two 5-a-side pitches and a 7x7 that is a
  // combination of both): the row only where the server's quote says a La
  // Rouleta is possible for that day, time and format.
  it('P4a: no La Rouleta row for 7x7 where the only 7-a-side is a combination', async () => {
    const base = props(ready(full), { tab: 'book' });
    const onLaRouleta = jest.fn();
    const at7 = { ...selection, format: '7-a-side', start: '20:00' };
    await render(
      <VenuePageView
        {...base}
        book={{ ...base.book, selection: at7, pitches, onLaRouleta, laRouleta: { status: 'ready', data: { available: false, error: 'invalid_format' } } }}
      />,
    );
    expect(screen.queryByTestId('venue-la-rouleta')).toBeNull();
  });

  it('P4a: the row for 5x5 once the quote is available; none while it loads, fails or finds no free pair', async () => {
    const base = props(ready(full), { tab: 'book' });
    const onLaRouleta = jest.fn();
    const at5 = { ...selection, start: '20:00' };
    const show = (laRouleta: NonNullable<VenuePageViewProps['book']['laRouleta']>) =>
      render(<VenuePageView {...base} book={{ ...base.book, selection: at5, pitches, onLaRouleta, laRouleta }} />);

    await show(rouletaOk);
    expect(screen.getByTestId('venue-la-rouleta')).toBeTruthy();

    await show({ status: 'ready', data: { ...rouletaOffer, available: false, error: 'premium_required' } });
    expect(screen.getByTestId('venue-la-rouleta')).toBeTruthy();

    await show({ status: 'ready', data: { ...rouletaOffer, available: false, error: 'slot_full', pairs: [] } });
    expect(screen.queryByTestId('venue-la-rouleta')).toBeNull();
    await show({ status: 'loading' });
    expect(screen.queryByTestId('venue-la-rouleta')).toBeNull();
    await show({ status: 'error', message: 'x' });
    expect(screen.queryByTestId('venue-la-rouleta')).toBeNull();
  });

  it('the chosen pitch is kept; Continue is off until there is one', async () => {
    const base = props(ready(full), { tab: 'book' });
    await render(<VenuePageView {...base} book={{ ...base.book, selection: { ...selection, start: '20:00' }, pitches, pitchKey: 'p3' }} />);
    expect(screen.getByTestId('venue-book-pitch-2').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('Pitch 3 · 5-a-side')).toBeTruthy();

    await render(<VenuePageView {...base} />);
    expect(screen.getByTestId('venue-book').props.accessibilityState).toMatchObject({ disabled: true });
    await render(<VenuePageView {...base} book={{ ...base.book, selection: { ...selection, start: '20:00' }, pitches: { status: 'ready', data: [] } }} />);
    expect(screen.getByText('No pitch is free at this time. Pick another time.')).toBeTruthy();
    expect(screen.getByTestId('venue-book').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('a venue that isn\'t taking bookings: Continue is off and says so', async () => {
    const p = props(ready(bare), { tab: 'book' });
    await render(<VenuePageView {...p} />);
    const button = screen.getByRole('button', { name: 'Not taking bookings yet' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('a closed day and a day with no times say so in one line', async () => {
    const base = props(ready(full), { tab: 'book' });
    await render(<VenuePageView {...base} book={{ ...base.book, slots: { status: 'closed' } }} />);
    expect(screen.getByText('Closed this day. Pick another day.')).toBeTruthy();
    await render(<VenuePageView {...base} book={{ ...base.book, slots: { status: 'ready', slots: [] } }} />);
    expect(screen.getByText('No times left this day. Pick another day.')).toBeTruthy();
  });

  it('errors are one line with Try again', async () => {
    const base = props(ready(full), { tab: 'book' });
    await render(<VenuePageView {...base} book={{ ...base.book, slots: { status: 'error', message: 'x' } }} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(base.book.onRetry).toHaveBeenCalled();
  });

  it('in debt: the banner with Pay what I owe, and Continue off', async () => {
    const base = props(ready(full), { tab: 'book' });
    const onPayOwed = jest.fn();
    await render(
      <VenuePageView
        {...base}
        book={{ ...base.book, selection: { ...selection, start: '20:00' }, pitches, debtMessage: 'You owe €6.80. Pay it to book.', onPayOwed }}
      />,
    );
    expect(screen.getByText('You owe €6.80. Pay it to book.')).toBeTruthy();
    expect(screen.getByTestId('venue-book').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('keeps the weather strip\'s slot under the pitches', async () => {
    const base = props(ready(full), { tab: 'book' });
    await render(<VenuePageView {...base} />);
    expect(screen.getByTestId('weather-strip-slot')).toBeTruthy();
  });
});

describe('VenuePageView: Facilities', () => {
  const dish = (over: Partial<VenuePageData['menu'][number]>): VenuePageData['menu'][number] => ({
    id: 'm',
    name: 'Item',
    category: null,
    description: null,
    price_cents: 300,
    offer_price_cents: null,
    is_post_match_offer: false,
    offer_text: null,
    photo_path: null,
    dietary_tags: null,
    ...over,
  });
  const menu = [
    dish({ id: 'm1', name: 'Frappé', category: 'Drinks', price_cents: 350, photo_path: 'V001/items/frappe.jpg' }),
    dish({ id: 'm2', name: 'Keo beer', category: 'Drinks', price_cents: 400, offer_price_cents: 300, is_post_match_offer: true }),
    dish({ id: 'm3', name: 'Halloumi wrap', category: 'Food', price_cents: 650, description: 'With mint' }),
  ];

  it('S5A: Food & drink photo cards, with the offer price, the normal one struck through and After game', async () => {
    await render(
      <VenuePageView {...props(ready({ ...full, menu }, { 'V001/items/frappe.jpg': 'https://signed/frappe' }), { tab: 'facilities' })} />,
    );
    const section = within(screen.getByTestId('venue-menu'));
    expect(section.getByText('Food & drink')).toBeTruthy();
    expect(within(screen.getByTestId('venue-food-m1')).getByLabelText('Frappé')).toBeTruthy();
    expect(within(screen.getByTestId('venue-food-m1')).getByText('€3.50')).toBeTruthy();
    const beer = within(screen.getByTestId('venue-food-m2'));
    expect(beer.getByText('€3.00')).toBeTruthy();
    expect(beer.getByLabelText('was €4.00')).toHaveStyle({ textDecorationLine: 'line-through' });
    expect(beer.getByText('After game')).toBeTruthy();
    expect(within(screen.getByTestId('venue-food-m3')).queryByText('After game')).toBeNull();
    // The amenities are under the card now, not repeated here.
    expect(screen.getAllByLabelText('Parking, free')).toHaveLength(1);
    expect(within(screen.getByTestId('venue-pitch-p1')).getByText('5-a-side · Artificial grass · Outdoor')).toBeTruthy();
  });

  it('S5A: See all opens the whole menu by category', async () => {
    await render(<VenuePageView {...props(ready({ ...full, menu }), { tab: 'facilities' })} />);
    expect(screen.queryByTestId('venue-menu-m3')).toBeNull();
    await fireEvent.press(screen.getByTestId('venue-menu-see-all'));
    expect(screen.getByText('Drinks')).toBeTruthy();
    expect(screen.getByText('Food')).toBeTruthy();
    expect(screen.getByTestId('venue-menu-m3')).toHaveTextContent(/Halloumi wrap.*With mint.*€6\.50/);
    const was = within(screen.getByTestId('venue-menu-m2')).getByLabelText('was €4.00');
    expect(was).toHaveStyle({ textDecorationLine: 'line-through' });
  });

  it('no active items: no Food & drink section', async () => {
    await render(<VenuePageView {...props(ready(full), { tab: 'facilities' })} />);
    expect(screen.queryByTestId('venue-menu')).toBeNull();
    expect(screen.queryByText('Food & drink')).toBeNull();
  });

  it('nothing set up yet is one line', async () => {
    await render(<VenuePageView {...props(ready(bare), { tab: 'facilities' })} />);
    expect(screen.getByText('No facilities listed yet.')).toBeTruthy();
    expect(screen.queryByTestId('venue-menu')).toBeNull();
  });
});

describe('VenuePageView: R5b, Futty Redesign 2', () => {
  const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { lightPalette, radius, controlSize } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');

  it('one night hero: the venue circle, the city and its formats as translucent pills, Share as a 44pt circle', async () => {
    await render(<VenuePageView {...props(ready(full, urls))} />);
    const hero = screen.getByTestId('venue-hero');
    expect(flatStyle(hero)).toMatchObject({ backgroundColor: lightPalette.night, borderRadius: radius.hero });
    expect(within(hero).getByTestId('venue-hero-circle', { includeHiddenElements: true })).toBeTruthy();
    const facts = within(screen.getByTestId('venue-hero-facts'));
    for (const fact of ['Nicosia (Strovolos)', '5-a-side']) {
      const pill = facts.getByLabelText(fact);
      expect(flatStyle(pill).backgroundColor).toBe(lightPalette.onNightPill);
      expect(facts.getByText(fact).props.numberOfLines).toBeUndefined();
    }
    const share = within(hero).getByTestId('venue-share');
    expect(flatStyle(share)).toMatchObject({ width: controlSize.circle.md, height: controlSize.circle.md });
    // The gallery is not a second night panel, and has the card radius.
    expect(flatStyle(screen.getByTestId('venue-gallery-frame')).borderRadius).toBe(radius.card);
  });

  it('Home | Book | Facilities: the selected segment is filled', async () => {
    await render(<VenuePageView {...props(ready(full), { tab: 'facilities' })} />);
    expect(flatStyle(screen.getByTestId('venue-tab-facilities')).backgroundColor).toBe(lightPalette.selectedFill);
    expect(flatStyle(screen.getByTestId('venue-tab-home')).backgroundColor).not.toBe(lightPalette.selectedFill);
  });

  it('Book: the chosen day is a filled circle, the chosen format a chip with its check', async () => {
    await render(<VenuePageView {...props(ready(full), { tab: 'book' })} />);
    const day = flatStyle(screen.getByTestId('venue-daycircle-2026-11-26'));
    expect(day).toMatchObject({ backgroundColor: lightPalette.selectedFill, borderRadius: radius.pill, minWidth: controlSize.circle.md });
    expect(flatStyle(screen.getByTestId('venue-daycircle-2026-11-27')).backgroundColor).toBe(lightPalette.surface);
    expect(screen.getByTestId('venue-format-5-a-side-check')).toBeTruthy();
    expect(screen.queryByTestId('venue-format-7-a-side-check')).toBeNull();
  });

  it('Book: a free time is a pill with the server\'s price; a taken one is greyed and can\'t be tapped', async () => {
    const p = props(ready(full), { tab: 'book' });
    await render(<VenuePageView {...p} />);
    const free = screen.getByTestId('venue-time-1900');
    expect(flatStyle(free).borderRadius).toBe(radius.pill);
    expect(screen.getByTestId('venue-time-1900-price')).toHaveTextContent('€60.00');
    expect(free.props.accessibilityLabel).toBe('19:00, 60 euros');
    const taken = screen.getByTestId('venue-time-1800');
    expect(flatStyle(taken)).toMatchObject({ backgroundColor: lightPalette.fill });
    expect(Number(flatStyle(taken).opacity)).toBeLessThan(1);
    expect(screen.queryByTestId('venue-time-1800-price')).toBeNull();
    await fireEvent.press(taken);
    expect(p.book.onSelect).not.toHaveBeenCalled();
  });

  it('Book: Continue is the one full-width main pill at the bottom', async () => {
    await render(<VenuePageView {...props(ready(full), { tab: 'book', book: { ...props(ready(full)).book, selection: { ...selection, start: '20:00' }, pitches } })} />);
    const button = flatStyle(screen.getByTestId('venue-book'));
    expect(button.alignSelf).toBe('stretch');
    expect(button.minHeight).toBe(controlSize.pill.lg);
    expect(screen.getByTestId('venue-continue-summary')).toHaveTextContent(/Thu 26 Nov · 20:00/);
  });

  it('the amenities are pills that wrap, not a sideways list', async () => {
    await render(<VenuePageView {...props(ready(full))} />);
    const row = screen.getByTestId('venue-amenities');
    expect(row.type).not.toBe('RCTScrollView');
    expect(flatStyle(row).flexWrap).toBe('wrap');
  });

  it('a venue not taking bookings yet keeps its words', async () => {
    await render(<VenuePageView {...props(ready(bare), { tab: 'book' })} />);
    expect(screen.getByRole('button', { name: 'Not taking bookings yet' }).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

// UI-WRAP (phone test, 11 December): Greek "Εγκαταστάσεις" broke as
// "Εγκαταστάσει / ς". Each tab's words fit its segment, at 100% and 200%.
describe('VenuePageView: Greek tabs never split a word (UI-WRAP)', () => {
  const { segmentProblems, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each([
    ['light', 1],
    ['dark', 1],
    ['light', 2],
    ['dark', 2],
  ] as const)('%s, %sx text: Αρχική | Κράτηση | Εγκαταστάσεις, no word split, nothing cut', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    await render(withTheme(<VenuePageView {...props(ready(full), { tab: 'facilities' })} />, { appearance, textScale }));
    expect(await segmentProblems(i18n.t('venuePage.tabsLabel'))).toEqual([]);
    expect(screen.getByTestId('venue-tab-facilities').props.accessibilityLabel).toBe('Εγκαταστάσεις');
    expect(screen.getByTestId('venue-tab-facilities').props.accessibilityState).toMatchObject({ selected: true });
  });
});

// Bug hunt 15 December (player 18): at 200% the round buttons' labels broke
// mid-word («Οδηγίε / ς», «Ιστότο / πος»). Re-check New 2: then each label
// shrank on its own, so «Οδηγίες» and «Ιστότοπος» were smaller than «Μενού»
// and «Κλήση». Now each label is one Text, wrapping between words only, and
// the row shares one size: the largest at which every word fits.
describe('VenuePageView: the round buttons’ labels: whole words, one size', () => {
  const { withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
  const { CircleAction } = jest.requireActual<typeof import('@/components/venue/venue-parts')>('@/components/venue/venue-parts');
  const { fitScale } = jest.requireActual<typeof import('@/components/booking/whole-words')>('@/components/booking/whole-words');

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  const hidden = { includeHiddenElements: true } as const;
  const text = (id: string) => screen.getByTestId(`${id}-label-text`, hidden);
  const ids = ['venue-menu', 'venue-directions', 'venue-website', 'venue-call'] as const;

  it.each([
    ['light', 1],
    ['dark', 1],
    ['light', 2],
    ['dark', 2],
  ] as const)('in Greek, %s at %sx: Μενού, Οδηγίες, Ιστότοπος, Κλήση each one Text, never cut', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    await render(withTheme(<VenuePageView {...props(ready(full), { onMenu: jest.fn() })} />, { appearance, textScale }));
    for (const [id, word] of [
      ['venue-menu', 'Μενού'],
      ['venue-directions', 'Οδηγίες'],
      ['venue-website', 'Ιστότοπος'],
      ['venue-call', 'Κλήση'],
    ] as const) {
      expect(text(id)).toHaveTextContent(word);
      expect(text(id).props.numberOfLines).toBeUndefined();
      expect(text(id).props.adjustsFontSizeToFit).toBeFalsy();
    }
  });

  it.each([1, 2])('at %sx, «Ιστότοπος» too wide for its column: all four labels take its size', async (textScale) => {
    await i18n.changeLanguage('el');
    await render(withTheme(<VenuePageView {...props(ready(full), { onMenu: jest.fn() })} />, { textScale }));
    for (const id of ids) {
      await fireEvent(screen.getByTestId(`${id}-label`, hidden), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 75, height: 40 } } });
    }
    const website = screen.getByTestId('venue-website-label-measure', hidden);
    await fireEvent(website, 'textLayout', { nativeEvent: { lines: [{ width: 100 }] } });
    const fullSize = StyleSheet.flatten(website.props.style).fontSize as number;
    for (const id of ids) {
      expect(StyleSheet.flatten(text(id).props.style).fontSize).toBeCloseTo(fullSize * fitScale(75, 100), 5);
    }
  });

  it('a label of several words is one Text that wraps between them', async () => {
    await render(withTheme(<CircleAction testID="two" icon="phone.fill" label="Call us" onPress={jest.fn()} />));
    expect(text('two')).toHaveTextContent('Call us');
    expect(text('two').props.numberOfLines).toBeUndefined();
  });
});

describe("VenuePageView: N3, the venue's rating (spec 05 section 17)", () => {
  it("shows the server's average and count as two facts, one per pill", async () => {
    await render(<VenuePageView {...props(ready({ ...full, rating: { average: 4.6, count: 12 } }))} />);
    const facts = within(screen.getByTestId('venue-hero-facts'));
    expect(facts.getByTestId('venue-rating-average')).toBeTruthy();
    expect(facts.getByText('4.6 stars')).toBeTruthy();
    expect(facts.getByText('12 ratings')).toBeTruthy();
    expect(facts.getByLabelText('Rated 4.6 out of 5')).toBeTruthy();
    expect(screen.queryByText(/·/)).toBeNull();
  });

  it('a whole average keeps its decimal', async () => {
    await render(<VenuePageView {...props(ready({ ...full, rating: { average: 5, count: 5 } }))} />);
    expect(screen.getByText('5.0 stars')).toBeTruthy();
    expect(screen.getByText('5 ratings')).toBeTruthy();
  });

  it('no rating until the server sends one (fewer than 5 ratings)', async () => {
    await render(<VenuePageView {...props(ready({ ...full, rating: null }))} />);
    expect(screen.queryByTestId('venue-rating-average')).toBeNull();
    expect(screen.queryByTestId('venue-rating-count')).toBeNull();
    await render(<VenuePageView {...props(ready(full))} />);
    expect(screen.queryByTestId('venue-rating-average')).toBeNull();
  });
});

// P3b: the Menu button, first of the round buttons, and the Book tab's
// "Food and drinks for your game" card (the screen passes it only to a
// player with a booking here today).
describe('VenuePageView, the menu (P3b)', () => {
  it('Menu comes first, before Directions, Website and Call', async () => {
    const onMenu = jest.fn();
    await render(<VenuePageView {...props(ready(full), { onMenu })} />);
    const buttons = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel);
    const round = buttons.filter((l) => ['Menu', 'Directions', 'Website', 'Call'].includes(l));
    expect(round).toEqual(['Menu', 'Directions', 'Website', 'Call']);
    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it('no Menu when the screen gives none', async () => {
    await render(<VenuePageView {...props(ready(full))} />);
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
  });

  it('the Book tab shows the card it is given, above the times', async () => {
    const p = props(ready(full), { tab: 'book' });
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    p.book = { ...p.book, orderCard: <Text testID="the-card">card</Text> };
    await render(<VenuePageView {...p} />);
    expect(screen.getByTestId('the-card')).toBeTruthy();
    await render(<VenuePageView {...props(ready(full), { tab: 'book' })} />);
    expect(screen.queryByTestId('the-card')).toBeNull();
  });
});

// 9D, Futty Night (spec 15 section 0.2.1): pitch icons wear featurePitches on
// featurePitchesSoft, La Rouleta featureEvents on featureEventsSoft; the
// cards around them stay neutral.
describe('VenuePageView: Futty Night feature colours (9D)', () => {
  const { flatStyle, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { lightPalette, darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
  const hidden = { includeHiddenElements: true };

  describe.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s', (appearance, palette) => {
    it('Facilities: each pitch has its icon on a featurePitchesSoft circle; the card stays neutral', async () => {
      await render(withTheme(<VenuePageView {...props(ready(full), { tab: 'facilities' })} />, { appearance }));
      const circle = screen.getByTestId('venue-pitch-p1-icon', hidden);
      expect(flatStyle(circle).backgroundColor).toBe(palette.featurePitchesSoft);
      expect(within(circle).getByTestId('icon-sportscourt.fill', hidden)).toBeTruthy();
      expect(flatStyle(screen.getByTestId('venue-pitch-p1')).backgroundColor).toBeUndefined();
    });

    it('Book: the La Rouleta row has its soccerball on a featureEventsSoft circle (Events, #492)', async () => {
      const base = props(ready(full), { tab: 'book' });
      await render(
        withTheme(
          <VenuePageView {...base} book={{ ...base.book, selection: { ...selection, start: '20:00' }, pitches, onLaRouleta: jest.fn(), laRouleta: rouletaOk }} />,
          { appearance },
        ),
      );
      const circle = within(screen.getByTestId('venue-la-rouleta')).getByTestId('venue-la-rouleta-icon', hidden);
      expect(flatStyle(circle).backgroundColor).toBe(palette.featureEventsSoft);
      expect(within(circle).getByTestId('icon-soccerball', hidden)).toBeTruthy();
    });
  });
});

// Re-check (12 December): w01, the Book tab's days showed two letters
// («Σά», «Πέ»); b04, the hero said «Nicosia» on a Greek phone.
describe('VenuePageView: re-check, weekdays and the city in Greek', () => {
  const { flatStyle, neverCut, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { lightPalette, darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each([
    ['light', 1, lightPalette],
    ['dark', 1, darkPalette],
    ['light', 2, lightPalette],
    ['dark', 2, darkPalette],
  ] as const)('%s, %sx text: Greek days read Πέμ, Σάβ, whole and never cut', async (appearance, textScale, palette) => {
    await i18n.changeLanguage('el');
    await render(withTheme(<VenuePageView {...props(ready(full), { tab: 'book' })} />, { appearance, textScale }));
    // 2026-11-26 is a Thursday, 2026-11-28 a Saturday.
    const thursday = within(screen.getByTestId('venue-day-2026-11-26')).getByText('Πέμ');
    expect(neverCut(thursday)).toBe(true);
    expect(within(screen.getByTestId('venue-day-2026-11-28')).getByText('Σάβ')).toBeTruthy();
    expect(screen.queryByText('Σά')).toBeNull();
    expect(screen.queryByText('Πέ')).toBeNull();
    expect(screen.queryByText(/…/)).toBeNull();
    expect(screen.getByTestId('venue-day-2026-11-26').props.accessibilityState).toMatchObject({ selected: true });
    expect(flatStyle(screen.getByTestId('venue-daycircle-2026-11-26')).backgroundColor).toBe(palette.selectedFill);
  });

  it('English days read Thu, Sat', async () => {
    await render(<VenuePageView {...props(ready(full), { tab: 'book' })} />);
    expect(within(screen.getByTestId('venue-day-2026-11-28')).getByText('Sat')).toBeTruthy();
    expect(screen.queryByText('Sa')).toBeNull();
  });

  it("the hero's city in the language shown; a city the app has no words for stays as sent", async () => {
    const nicosia = { ...full, venue: { ...full.venue, city: 'Nicosia' } };
    expect(venueFacts(nicosia)[0]).toBe('Nicosia');
    expect(venueFacts(full)[0]).toBe('Nicosia (Strovolos)');
    await i18n.changeLanguage('el');
    expect(venueFacts(nicosia)[0]).toBe('Λευκωσία');
    expect(venueFacts(full)[0]).toBe('Λευκωσία (Στρόβολος)');
    await render(<VenuePageView {...props(ready(nicosia))} />);
    expect(within(screen.getByTestId('venue-hero-facts')).getByText('Λευκωσία')).toBeTruthy();
    expect(screen.queryByText('Nicosia')).toBeNull();
  });
});
