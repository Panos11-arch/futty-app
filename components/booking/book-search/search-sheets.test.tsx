// The Book a pitch sheets: Choose your days, At what time?, Format, Filter
// and Missing a venue?.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { ChooseDaysSheet } from '@/components/booking/book-search/choose-days-sheet';
import { FilterSheet } from '@/components/booking/book-search/filter-sheet';
import { FormatSheet } from '@/components/booking/book-search/format-sheet';
import { MissingVenueSheet } from '@/components/booking/book-search/missing-venue-sheet';
import { TimeSheet } from '@/components/booking/book-search/time-sheet';
import { defaultBookQuery, type BookSearchQuery } from '@/lib/booking-search';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const options = {
  today: '2026-11-24',
  window_days: 7,
  is_premium: false,
  six_on_five_available: true,
  game_lengths: [60, 90, 120],
  default_game_length: 60,
};
const base: BookSearchQuery = defaultBookQuery(options, null);

describe('ChooseDaysSheet', () => {
  async function renderDays(selected = ['2026-11-24']) {
    const props = { visible: true, onClose: jest.fn(), today: '2026-11-24', windowDays: 7, selected, onApply: jest.fn() };
    await render(<ChooseDaysSheet {...props} />);
    return props;
  }

  it('shows the months with the window’s days to pick and the rest greyed out', async () => {
    await renderDays();
    expect(screen.getByRole('header', { name: 'Choose your days' })).toBeTruthy();
    expect(screen.getByText('November 2026')).toBeTruthy();
    expect(screen.getByText('December 2026')).toBeTruthy();
    expect(screen.getByTestId('book-day-2026-11-24').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('book-day-2026-11-23').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('book-day-2026-12-02').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('picks up to 3 days and applies them', async () => {
    const props = await renderDays();
    for (const d of ['2026-11-26', '2026-11-27', '2026-11-28']) await fireEvent.press(screen.getByTestId(`book-day-${d}`));
    expect(screen.getByTestId('book-day-2026-11-28').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId('book-days-see-results'));
    expect(props.onApply).toHaveBeenCalledWith(['2026-11-24', '2026-11-26', '2026-11-27']);
  });

  // R5a: the day picker is 7 circles a week, Monday first; a picked day is
  // filled. Re-check (12 December, w02): the short weekday, «Mon» not «Mo».
  it('R5a: the week reads Mon to Sun; each day is a circle, filled when picked', async () => {
    await renderDays();
    const heads = screen.getAllByTestId(/^book-weekday-/, { includeHiddenElements: true });
    expect(heads.slice(0, 7).map((h) => h.props.children)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(heads.slice(0, 7).map((h) => h.props.testID)).toEqual(
      ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((w) => `book-weekday-${w}`),
    );
    const flat = (id: string) => Object.assign({}, ...[screen.getByTestId(id).props.style].flat(Infinity).filter(Boolean));
    const picked = flat('book-day-2026-11-24');
    expect(picked.width).toBe(picked.height);
    expect(picked.borderRadius).toBeGreaterThanOrEqual(picked.width / 2);
    expect(picked.backgroundColor).toBeDefined();
    expect(flat('book-day-2026-11-25').backgroundColor).toBeUndefined();
    expect(flat('book-day-2026-11-25').width).toBe(picked.width);
  });

  it('can’t apply with no day', async () => {
    const props = await renderDays();
    await fireEvent.press(screen.getByTestId('book-day-2026-11-24'));
    await fireEvent.press(screen.getByTestId('book-days-see-results'));
    expect(props.onApply).not.toHaveBeenCalled();
  });
});

// Re-check (12 December, w02): the Greek header read «Δε Τρ Τε Πε Πα Σα Κυ»,
// without accents. It reads the short weekdays, whole, at any text size.
describe('ChooseDaysSheet in Greek (re-check)', () => {
  const { neverCut, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each([
    ['light', 1],
    ['dark', 1],
    ['light', 2],
    ['dark', 2],
  ] as const)('%s, %sx text: Δευ Τρί Τετ Πέμ Παρ Σάβ Κυρ, never cut', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    const props = { visible: true, onClose: jest.fn(), today: '2026-11-24', windowDays: 7, selected: ['2026-11-24'], onApply: jest.fn() };
    await render(withTheme(<ChooseDaysSheet {...props} />, { appearance, textScale }));
    const heads = screen.getAllByTestId(/^book-weekday-/, { includeHiddenElements: true }).slice(0, 7);
    expect(heads.map((h) => h.props.children)).toEqual(['Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ', 'Κυρ']);
    expect(heads.every(neverCut)).toBe(true);
    expect(screen.getAllByTestId('book-weekday-Mo', { includeHiddenElements: true })[0].props.children).toBe('Δευ');
    expect(screen.queryByText(/…/, { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('book-day-2026-11-24').props.accessibilityState).toMatchObject({ selected: true });
  });
});

describe('TimeSheet', () => {
  async function renderTime(value = base.window) {
    const props = { visible: true, onClose: jest.fn(), value, onApply: jest.fn() };
    await render(<TimeSheet {...props} />);
    return props;
  }

  // R5a: the choices are pills; the picked one is filled, its hours in a grey pill.
  it('lists the choices as pills, the current one filled with its hours', async () => {
    await renderTime();
    expect(screen.getByRole('header', { name: 'At what time?' })).toBeTruthy();
    for (const label of ['Specific hours', 'All day', 'Morning', 'Afternoon', 'Evening']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    expect(screen.getByTestId('book-time-preset-all_day').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('book-time-preset-all_day-check')).toBeTruthy();
    expect(screen.getByTestId('book-time-preset-morning').props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.getByTestId('book-time-range')).toHaveTextContent('00:00–23:59');
    expect(screen.queryByTestId('book-time-1900')).toBeNull();
    for (const [id, range] of [
      ['morning', '06:00–12:00'],
      ['afternoon', '12:00–18:00'],
      ['evening', '18:00–24:00'],
    ]) {
      await fireEvent.press(screen.getByTestId(`book-time-preset-${id}`));
      expect(screen.getByTestId('book-time-range')).toHaveTextContent(range);
    }
  });

  it('applies a preset', async () => {
    const props = await renderTime();
    await fireEvent.press(screen.getByTestId('book-time-preset-evening'));
    await fireEvent.press(screen.getByTestId('book-time-see-results'));
    expect(props.onApply).toHaveBeenCalledWith({ preset: 'evening', from: '18:00', to: '24:00' });
  });

  it('applies specific hours, keeping the end after the start', async () => {
    const props = await renderTime();
    await fireEvent.press(screen.getByTestId('book-time-preset-specific'));
    await fireEvent.press(screen.getByTestId('book-time-1900'));
    await fireEvent.press(screen.getByTestId('book-time-to-2100'));
    expect(screen.queryByTestId('book-time-to-1900')).toBeNull();
    await fireEvent.press(screen.getByTestId('book-time-see-results'));
    expect(props.onApply).toHaveBeenCalledWith({ preset: 'specific', from: '19:00', to: '21:00' });
  });

  it('moves the end to midnight when the start passes it', async () => {
    const props = await renderTime({ preset: 'specific', from: '18:00', to: '19:00' });
    await fireEvent.press(screen.getByTestId('book-time-2000'));
    await fireEvent.press(screen.getByTestId('book-time-see-results'));
    expect(props.onApply).toHaveBeenCalledWith({ preset: 'specific', from: '20:00', to: '24:00' });
  });
});

describe('FormatSheet', () => {
  it('ticks the current format and picks another', async () => {
    const props = { visible: true, onClose: jest.fn(), value: '5-a-side', onPick: jest.fn() };
    await render(<FormatSheet {...props} />);
    // R5a: pills; the current one filled; one tap picks another.
    expect(screen.getByTestId('book-format-5-a-side').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('book-format-5-a-side-check')).toBeTruthy();
    expect(screen.getByTestId('book-format-7-a-side').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId('book-format-7-a-side'));
    expect(props.onPick).toHaveBeenCalledTimes(1);
    expect(props.onPick).toHaveBeenCalledWith('7-a-side');
  });
});

describe('FilterSheet', () => {
  async function renderFilter(overrides: Partial<React.ComponentProps<typeof FilterSheet>> = {}) {
    const props = {
      visible: true,
      onClose: jest.fn(),
      value: base,
      defaults: base,
      lengths: [60, 90, 120],
      sixOnFiveAllowed: true,
      count: 4 as number | null,
      towns: ['Nicosia', 'Limassol', 'Larnaca'],
      onDraftChange: jest.fn(),
      onApply: jest.fn(),
      ...overrides,
    };
    await render(<FilterSheet {...props} />);
    return props;
  }

  it('shows every filter and the live count', async () => {
    await renderFilter();
    expect(screen.getByRole('header', { name: 'Filter' })).toBeTruthy();
    for (const text of ['Show venues without free times', 'Type', 'Indoor', 'Outdoor', 'Format', 'Players per side', 'Game length']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'See 4 results' })).toBeTruthy();
    expect(screen.getByTestId('book-length-60').props.accessibilityState).toMatchObject({ selected: true });
  });

  // e2e (1 December, Android): Game length sat under "See N results". The
  // list was capped at 460pt, so its last rows were cut off at the button
  // even where the sheet had room for them. The list takes the room the
  // sheet has and shrinks (and scrolls) only past it; it holds every option,
  // and the button stays outside it.
  it('scrolls every option above the See results button on any screen', async () => {
    await renderFilter();
    const scroll = screen.getByTestId('book-filter-scroll');
    const style = Object.assign({}, ...[scroll.props.style].flat(Infinity).filter(Boolean));
    expect(style.flexShrink).toBe(1);
    expect(style.maxHeight).toBeUndefined();
    expect(style.height).toBeUndefined();
    for (const id of [
      'book-filter-reset',
      'book-filter-unavailable',
      'book-filter-type-indoor',
      'book-filter-type-outdoor',
      'book-filter-format-5-a-side',
      'book-filter-pps-5',
      'book-filter-pps-6',
      'book-length-60',
      'book-length-90',
      'book-length-120',
    ]) {
      expect(within(scroll).getByTestId(id)).toBeTruthy();
    }
    expect(within(scroll).queryByTestId('book-filter-see-results')).toBeNull();
    expect(screen.getByTestId('book-filter-see-results')).toBeTruthy();
  });

  it('shows only the lengths the server offers', async () => {
    await renderFilter({ lengths: [60, 90] });
    expect(screen.getByTestId('book-length-90')).toBeTruthy();
    expect(screen.queryByTestId('book-length-120')).toBeNull();
  });

  it('says 1 result, and See results while counting', async () => {
    await renderFilter({ count: 1 });
    expect(screen.getByRole('button', { name: 'See 1 result' })).toBeTruthy();
  });

  it('shows See results while counting', async () => {
    await renderFilter({ count: null });
    expect(screen.getByRole('button', { name: 'See results' })).toBeTruthy();
  });

  it('hides players per side off 5-a-side, or where no venue allows 6 v 6', async () => {
    await renderFilter({ sixOnFiveAllowed: false });
    expect(screen.queryByText('Players per side')).toBeNull();
  });

  it('hides players per side for other formats', async () => {
    await renderFilter({ value: { ...base, format: '7-a-side' } });
    expect(screen.queryByText('Players per side')).toBeNull();
  });

  it('changes the draft, counts it, and applies it', async () => {
    const props = await renderFilter();
    await fireEvent.press(screen.getByTestId('book-filter-unavailable'));
    await fireEvent.press(screen.getByTestId('book-filter-type-indoor'));
    await fireEvent.press(screen.getByTestId('book-filter-pps-6'));
    await fireEvent.press(screen.getByTestId('book-length-90'));
    const draft = { ...base, includeUnavailable: true, types: ['indoor'], playersPerSide: 6, minutes: 90 };
    expect(props.onDraftChange).toHaveBeenLastCalledWith(draft);
    await fireEvent.press(screen.getByTestId('book-filter-see-results'));
    expect(props.onApply).toHaveBeenCalledWith(draft);
  });

  it('unticks a type, and picking another format goes back to 5 per side', async () => {
    const props = await renderFilter({ value: { ...base, types: ['indoor'], playersPerSide: 6 } });
    await fireEvent.press(screen.getByTestId('book-filter-type-indoor'));
    await fireEvent.press(screen.getByTestId('book-filter-format-7-a-side'));
    expect(props.onDraftChange).toHaveBeenLastCalledWith({ ...base, types: [], format: '7-a-side', playersPerSide: 5 });
  });

  it('resets the filters and the area, and keeps the days and time', async () => {
    const value = {
      ...base,
      days: ['2026-11-26'],
      place: { kind: 'town' as const, town: 'Limassol' },
      includeUnavailable: true,
      types: ['outdoor' as const],
      minutes: 120,
    };
    const props = await renderFilter({ value });
    await fireEvent.press(screen.getByTestId('book-filter-reset'));
    await fireEvent.press(screen.getByTestId('book-filter-see-results'));
    expect(props.onApply).toHaveBeenCalledWith({
      ...value,
      place: { kind: 'all' },
      includeUnavailable: false,
      types: [],
      minutes: 60,
    });
  });

  // R5a fix 6 (decided by Panos): an Area row, one pill per town, from the
  // where-picker's towns in the same order; one at a time.
  it('fix 6: Area is one pill per town, in the where-picker’s order', async () => {
    await renderFilter();
    expect(screen.getByText('Area')).toBeTruthy();
    const ids = screen.getAllByTestId(/^book-filter-area-/).filter((n) => !String(n.props.testID).endsWith('-check'));
    expect(ids.map((n) => n.props.testID)).toEqual(['book-filter-area-Nicosia', 'book-filter-area-Limassol', 'book-filter-area-Larnaca']);
    for (const n of ids) expect(n.props.accessibilityState).toMatchObject({ selected: false });
  });

  it('fix 6: picking a town is the search bar’s place; another replaces it; again clears it', async () => {
    const props = await renderFilter();
    await fireEvent.press(screen.getByTestId('book-filter-area-Limassol'));
    expect(props.onDraftChange).toHaveBeenLastCalledWith({ ...base, place: { kind: 'town', town: 'Limassol' } });
    expect(screen.getByTestId('book-filter-area-Limassol').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('book-filter-area-Limassol-check')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('book-filter-area-Nicosia'));
    expect(screen.getByTestId('book-filter-area-Limassol').props.accessibilityState).toMatchObject({ selected: false });
    expect(props.onDraftChange).toHaveBeenLastCalledWith({ ...base, place: { kind: 'town', town: 'Nicosia' } });
    await fireEvent.press(screen.getByTestId('book-filter-area-Nicosia'));
    expect(props.onDraftChange).toHaveBeenLastCalledWith({ ...base, place: { kind: 'all' } });
    await fireEvent.press(screen.getByTestId('book-filter-area-Larnaca'));
    await fireEvent.press(screen.getByTestId('book-filter-see-results'));
    expect(props.onApply).toHaveBeenCalledWith({ ...base, place: { kind: 'town', town: 'Larnaca' } });
  });

  it('fix 6: the search bar’s town shows picked; a single venue shows no area', async () => {
    await renderFilter({ value: { ...base, place: { kind: 'town', town: 'Larnaca' } } });
    expect(screen.getByTestId('book-filter-area-Larnaca').props.accessibilityState).toMatchObject({ selected: true });
    await renderFilter({ value: { ...base, place: { kind: 'venue', venueId: 'v1', name: 'Arena' } } });
    for (const t of ['Nicosia', 'Limassol', 'Larnaca']) {
      expect(screen.getByTestId(`book-filter-area-${t}`).props.accessibilityState).toMatchObject({ selected: false });
    }
  });

  it('fix 6: Reset keeps a single venue picked in the search bar', async () => {
    const value = { ...base, place: { kind: 'venue' as const, venueId: 'v1', name: 'Arena' }, types: ['indoor' as const] };
    const props = await renderFilter({ value });
    await fireEvent.press(screen.getByTestId('book-filter-reset'));
    expect(props.onDraftChange).toHaveBeenLastCalledWith({ ...value, types: [] });
  });

  it('fix 6: no towns yet, no Area row', async () => {
    await renderFilter({ towns: [] });
    expect(screen.queryByText('Area')).toBeNull();
  });

  // R5a fix 7: Type is one row of pills (both can be on); venues without
  // free times is a switch row.
  it('fix 7: Indoor and Outdoor are pills in one Type row; both can be picked', async () => {
    const props = await renderFilter();
    expect(screen.getByTestId('book-filter-type-indoor').props.accessibilityRole).toBe('button');
    await fireEvent.press(screen.getByTestId('book-filter-type-indoor'));
    await fireEvent.press(screen.getByTestId('book-filter-type-outdoor'));
    expect(props.onDraftChange).toHaveBeenLastCalledWith({ ...base, types: ['indoor', 'outdoor'] });
    expect(screen.getByTestId('book-filter-type-indoor-check')).toBeTruthy();
    expect(screen.getByTestId('book-filter-type-outdoor-check')).toBeTruthy();
  });

  it('fix 7: Show venues without free times is a switch row', async () => {
    const props = await renderFilter();
    const row = screen.getByTestId('book-filter-unavailable');
    expect(row.props.accessibilityRole).toBe('switch');
    expect(row.props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByTestId('book-filter-unavailable-switch', { includeHiddenElements: true }).props.value).toBe(false);
    await fireEvent.press(row);
    expect(props.onDraftChange).toHaveBeenLastCalledWith({ ...base, includeUnavailable: true });
    expect(screen.getByTestId('book-filter-unavailable-switch', { includeHiddenElements: true }).props.value).toBe(true);
    await fireEvent(screen.getByTestId('book-filter-unavailable-switch', { includeHiddenElements: true }), 'valueChange', false);
    expect(props.onDraftChange).toHaveBeenLastCalledWith({ ...base, includeUnavailable: false });
  });
});

describe('MissingVenueSheet', () => {
  it('sends the name and town, then closes', async () => {
    const props = { visible: true, onClose: jest.fn(), onSend: jest.fn(() => Promise.resolve()) };
    await render(<MissingVenueSheet {...props} />);
    expect(screen.getByRole('header', { name: 'Missing a venue?' })).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('missing-venue-name'), 'Kamares Arena');
    await fireEvent.changeText(screen.getByTestId('missing-venue-town'), 'Limassol');
    await fireEvent.press(screen.getByTestId('missing-venue-send'));
    expect(props.onSend).toHaveBeenCalledWith('Kamares Arena', 'Limassol');
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  });

  it('shows why it wasn’t sent and stays open', async () => {
    const props = {
      visible: true,
      onClose: jest.fn(),
      onSend: jest.fn(() => Promise.reject(new Error('You’ve sent 5 today. Try again tomorrow.'))),
    };
    await render(<MissingVenueSheet {...props} />);
    await fireEvent.changeText(screen.getByTestId('missing-venue-name'), 'A');
    await fireEvent.changeText(screen.getByTestId('missing-venue-town'), 'B');
    await fireEvent.press(screen.getByTestId('missing-venue-send'));
    expect(await screen.findByText('You’ve sent 5 today. Try again tomorrow.')).toBeTruthy();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('can’t send with an empty field', async () => {
    const props = { visible: true, onClose: jest.fn(), onSend: jest.fn(() => Promise.resolve()) };
    await render(<MissingVenueSheet {...props} />);
    await fireEvent.changeText(screen.getByTestId('missing-venue-name'), 'A');
    await fireEvent.press(screen.getByTestId('missing-venue-send'));
    expect(props.onSend).not.toHaveBeenCalled();
  });
});
