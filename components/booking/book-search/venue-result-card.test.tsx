import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

import { VenueResultCard } from '@/components/booking/book-search/venue-result-card';
import { DISABLED_OPACITY } from '@/components/ui/foundation';
import { loadWithFile } from '@/components/ui/test-utils';
import type { BookResult } from '@/lib/booking-search';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
loadWithFile(Image);

const result: BookResult = {
  venue_id: 'v1',
  name: 'Kamares Sports Centre',
  town: 'Limassol',
  area: 'Kamares',
  photo_path: 'v1/a.jpg',
  photoUrl: 'https://x/a.jpg',
  amenities: ['cafe_or_bar', 'parking'],
  is_favourite: false,
  from_player_cents: 680,
  slots: [
    { day: '2026-11-26', start: '18:00', end: '19:00', player_cents: 680 },
    { day: '2026-11-27', start: '19:00', end: '20:00', player_cents: 680 },
  ],
};

async function renderCard(overrides: Partial<React.ComponentProps<typeof VenueResultCard>> = {}) {
  const props = {
    result,
    severalDays: false,
    timesDisabled: false,
    onOpen: jest.fn(),
    onTime: jest.fn(),
    onFavourite: jest.fn(),
    ...overrides,
  };
  await render(<VenueResultCard {...props} />);
  return props;
}

describe('VenueResultCard', () => {
  it('shows the photo with the name, area · town, the server’s from price, amenities and free times', async () => {
    await renderCard();
    expect(screen.getByText('Kamares Sports Centre')).toBeTruthy();
    expect(screen.getByText('Kamares · Limassol')).toBeTruthy();
    expect(screen.getByText('from €6.80 per player')).toBeTruthy();
    // S5A: the amenities as icons under the area line.
    expect(screen.getByTestId('free-venue-v1-amenities').props.accessibilityLabel).toBe('Café or bar, Parking');
    expect(screen.getByTestId('icon-cup.and.saucer.fill')).toBeTruthy();
    expect(screen.getByRole('button', { name: '18:00' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '19:00' })).toBeTruthy();
    expect(screen.getByLabelText('Photo of Kamares Sports Centre')).toBeTruthy();
  });

  it('shows the weekday on each time when several days are searched', async () => {
    await renderCard({ severalDays: true });
    expect(screen.getByRole('button', { name: 'Thu 18:00' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fri 19:00' })).toBeTruthy();
  });

  it('shows the dark panel without a photo, and no price, times or amenities when there are none', async () => {
    await renderCard({ result: { ...result, photoUrl: null, from_player_cents: null, slots: [], amenities: [], area: null } });
    expect(screen.queryByLabelText('Photo of Kamares Sports Centre')).toBeNull();
    expect(screen.getByTestId('venue-result-panel')).toBeTruthy();
    expect(screen.getByText('Limassol')).toBeTruthy();
    expect(screen.queryByText(/per player/)).toBeNull();
    expect(screen.queryByTestId('free-venue-v1-slot')).toBeNull();
    expect(screen.queryByTestId('free-venue-v1-amenities')).toBeNull();
  });

  it('S5A: up to 4 amenity icons, café or bar, restaurant, vending machines and parking first', async () => {
    await renderCard({
      result: { ...result, amenities: ['wifi', 'showers', 'parking', 'shop', 'restaurant', 'vending_machines', 'cafe_or_bar'] },
    });
    expect(screen.getByTestId('free-venue-v1-amenities').props.accessibilityLabel).toBe(
      'Café or bar, Restaurant, Vending machines, Parking',
    );
    expect(screen.queryByTestId('icon-wifi')).toBeNull();
  });

  it('opens the venue from the card (free-venue-<id>-info) and checkout data from a time', async () => {
    const props = await renderCard();
    expect(screen.getByTestId('free-venue-v1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('free-venue-v1-info'));
    expect(props.onOpen).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('book-venue-v1-time-2026-11-27-1900'));
    expect(props.onTime).toHaveBeenCalledWith(result.slots[1]);
  });

  it('saves and removes a favourite with the heart', async () => {
    const props = await renderCard();
    const heart = screen.getByTestId('book-venue-v1-heart');
    expect(heart.props.accessibilityLabel).toBe('Save Kamares Sports Centre');
    expect(within(heart).getByTestId('icon-heart')).toBeTruthy();
    await fireEvent.press(heart);
    expect(props.onFavourite).toHaveBeenCalledWith(true);
    expect(props.onOpen).not.toHaveBeenCalled();
  });

  it('shows a saved venue with a filled heart', async () => {
    const props = await renderCard({ result: { ...result, is_favourite: true } });
    const heart = screen.getByTestId('book-venue-v1-heart');
    expect(heart.props.accessibilityLabel).toBe('Remove Kamares Sports Centre');
    expect(within(heart).getByTestId('icon-heart.fill')).toBeTruthy();
    await fireEvent.press(heart);
    expect(props.onFavourite).toHaveBeenCalledWith(false);
  });

  it('greys out the times and takes no time taps when booking is blocked; the venue still opens', async () => {
    const props = await renderCard({ timesDisabled: true });
    const row = screen.getByTestId('free-venue-v1-slot');
    expect(row.props.pointerEvents).toBe('none');
    expect(StyleSheet.flatten(row.props.style).opacity).toBe(DISABLED_OPACITY);
    await fireEvent.press(screen.getByTestId('free-venue-v1-info'));
    expect(props.onOpen).toHaveBeenCalled();
  });
});

// Re-check (12 December, r18): the place line said «Nicosia» on a Greek
// phone. The town shows in the language shown; the result itself (what goes
// back to the server) keeps the server's name.
describe('VenueResultCard: the town in Greek (re-check)', () => {
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });
  const nicosia: BookResult = { ...result, town: 'Nicosia', area: 'Strovolos' };

  it('Greek «Στρόβολος · Λευκωσία»; English unchanged; a time sends the server its own town', async () => {
    await renderCard({ result: nicosia });
    expect(screen.getByText('Strovolos · Nicosia')).toBeTruthy();
    await i18n.changeLanguage('el');
    const props = await renderCard({ result: nicosia });
    expect(screen.getByText('Στρόβολος · Λευκωσία')).toBeTruthy();
    expect(screen.queryByText(/Nicosia/)).toBeNull();
    expect(screen.getByTestId('free-venue-v1-info').props.accessibilityLabel).toContain('Στρόβολος · Λευκωσία');
    await fireEvent.press(screen.getByRole('button', { name: '18:00' }));
    expect(props.onTime).toHaveBeenCalledWith(nicosia.slots[0]);
    expect(nicosia.town).toBe('Nicosia');
  });

  it('a town the app has no words for stays as sent', async () => {
    await i18n.changeLanguage('el');
    await renderCard({ result: { ...result, town: 'Ayia Napa', area: null } });
    expect(screen.getByText('Ayia Napa')).toBeTruthy();
  });
});

// Bug hunt 15 December (player 17): at 200% «Λευκωσία» was squeezed into a
// one-letter column beside «από 6,45 € ανά άτομο». Areas can be long now
// («Λευκωσία (Λακατάμια)») at 100% too, so the card measures: the price
// sits beside the place only when both fit on one line, else under it.
describe('VenueResultCard: the price beside the place, or under it', () => {
  const { flatStyle, neverCut, withTheme } =
    jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { act } = jest.requireActual<typeof import('@testing-library/react-native')>('@testing-library/react-native');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
  const lakatamia: BookResult = { ...result, area: 'Nicosia (Lakatamia)', town: null as unknown as string };

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  const layout = (width: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } } });

  /** The phone lays out the row and the one-line copies of the place and the price. */
  async function measure(row: number, place: number, price: number) {
    await act(async () => {
      fireEvent(screen.getByTestId('free-venue-v1-place-row'), 'layout', layout(row));
      fireEvent(screen.getByTestId('free-venue-v1-measure-place', { includeHiddenElements: true }), 'layout', layout(place));
      fireEvent(screen.getByTestId('free-venue-v1-measure-price', { includeHiddenElements: true }), 'layout', layout(price));
    });
  }
  const direction = () => flatStyle(screen.getByTestId('free-venue-v1-place-row')).flexDirection;

  it.each([
    ['light', 1],
    ['dark', 1],
    ['light', 2],
    ['dark', 2],
  ] as const)('%s at %sx, in Greek: a long area puts the price under it, the area whole', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    await render(
      withTheme(
        <VenueResultCard result={lakatamia} severalDays={false} timesDisabled={false} onOpen={jest.fn()} onTime={jest.fn()} onFavourite={jest.fn()} />,
        { appearance, textScale },
      ),
    );
    const place = screen.getByText('Λευκωσία (Λακατάμια)');
    // At 100% on a 390-point phone: 326 points, the area 168, the price 150, and a 12 gap.
    await measure(326 * 1, 168 * textScale, 150 * textScale);
    expect(direction()).toBe('column');
    expect(neverCut(place)).toBe(true);
    expect(flatStyle(place).flex).toBeUndefined();
    expect(screen.getByText('από 6,80\u00A0€ ανά άτομο')).toBeTruthy();
    // The hidden copies are never read out.
    expect(screen.getByTestId('free-venue-v1-measure', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
  });

  it('at 100% a short area keeps the price beside it', async () => {
    await renderCard();
    await measure(326, 110, 140);
    expect(direction()).toBe('row');
    expect(screen.getByText('Kamares · Limassol')).toBeTruthy();
  });

  it('exactly enough room is still one line; a point less is not', async () => {
    await renderCard();
    await measure(326, 174, 140);
    expect(direction()).toBe('row');
    await measure(325, 174, 140);
    expect(direction()).toBe('column');
  });

  it('until the phone has measured, the price waits under the place, so nothing is squeezed', async () => {
    await renderCard();
    expect(direction()).toBe('column');
  });

  it('with no price there is nothing to place beside it', async () => {
    await renderCard({ result: { ...result, from_player_cents: null } });
    expect(screen.queryByTestId('free-venue-v1-measure-price', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText('Kamares · Limassol')).toBeTruthy();
  });
});
