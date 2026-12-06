// N1: the dashboard's Insights card: this week so far beside last week, each
// with its change pill, and Open. Light and dark, 100% and 200%.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { InsightsCard } from '@/components/venue/insights-card';
import { rpc as mockRpc, resetRpc } from '@/components/venue/setup-test-helpers';
import { emptyWeek, weeklyKpis } from '@/lib/venue-insights.fixtures';

import { CASES, expectNotCut, show } from '../../tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../../tests/r4c/scale')>('../../tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (fn: string, args: unknown) => mockRpc(fn, args) } }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/venue-today', () => ({
  ...jest.requireActual('@/lib/venue-today'),
  cyprusToday: () => '2026-12-09',
}));

function answer(make: (start: string) => unknown) {
  mockRpc.mockImplementation((fn: string, args: unknown) =>
    Promise.resolve(
      fn === 'venue_weekly_kpis'
        ? { data: make((args as { p_week_start: string }).p_week_start), error: null }
        : { data: null, error: null },
    ),
  );
}

// This week so far (64 made, €2310.00, 58% full) against last week.
const weeks = (start: string) =>
  start === '2026-12-07'
    ? weeklyKpis(start, {
        bookings: { made: 64, played: 30, cancelled: 2 },
        revenue_cents: 231000,
        occupancy: { ...weeklyKpis(start).occupancy, pct: 58 },
      })
    : weeklyKpis(start);

beforeEach(() => {
  resetRpc();
  mockRpc.mockReset();
});

describe('InsightsCard', () => {
  it('this week so far against last week, with the change', async () => {
    answer(weeks);
    await show(<InsightsCard venueId="v1" onOpen={jest.fn()} />, 'light', 1, 1);
    expect(await screen.findByText('64')).toBeTruthy();
    expect(mockRpc.mock.calls.map(([, a]) => a)).toEqual([
      { p_venue_id: 'v1', p_week_start: '2026-12-07' },
      { p_venue_id: 'v1', p_week_start: '2026-11-30' },
    ]);
    expect(screen.getByTestId('insights-tile-made').props.accessibilityLabel).toBe(
      'Bookings made: 64, up 7 since last week',
    );
    expect(screen.getByTestId('insights-tile-total').props.accessibilityLabel).toBe(
      'Total: €2310.00, up 12% since last week',
    );
    expect(screen.getByTestId('insights-tile-full').props.accessibilityLabel).toBe('How full: 58%, up 6 points since last week');
    expect(screen.getByText('+12%')).toBeTruthy();
  });

  it('Open shows the Insights screen', async () => {
    answer(weeks);
    const onOpen = jest.fn();
    await show(<InsightsCard venueId="v1" onOpen={onOpen} />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('insights-open'));
    expect(onOpen).toHaveBeenCalled();
    expect(screen.getByTestId('insights-open').props.accessibilityLabel).toBe('Open insights');
  });

  it('keeps its tiles while loading, so nothing below moves', async () => {
    mockRpc.mockImplementation(() => new Promise(() => {}));
    await show(<InsightsCard venueId="v1" onOpen={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByTestId('insights-tile-made')).toBeTruthy();
    expect(screen.getByTestId('insights-tile-full')).toBeTruthy();
    expect(screen.getByText('Bookings made')).toBeTruthy();
  });

  it('empty: one line', async () => {
    answer((start) => emptyWeek(start));
    await show(<InsightsCard venueId="v1" onOpen={jest.fn()} />, 'light', 1, 1);
    expect(await screen.findByText('No bookings this week or last week yet.')).toBeTruthy();
    expect(screen.getByTestId('insights-open')).toBeTruthy();
  });

  it('error: the words and Try again', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await show(<InsightsCard venueId="v1" onOpen={jest.fn()} />, 'light', 1, 1);
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    answer(weeks);
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(screen.getByText('64')).toBeTruthy());
  });

  it.each(CASES)('%s at %s: nothing cut', async (scheme, _label, slider, phone) => {
    answer(weeks);
    await show(<InsightsCard venueId="v1" onOpen={jest.fn()} />, scheme, slider, phone);
    await screen.findByText('64');
    for (const text of ['€2310.00', '58%', 'Bookings made', 'How full', 'Insights']) expectNotCut(text);
  });
});
