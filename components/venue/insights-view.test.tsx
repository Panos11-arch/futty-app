// N1: the Insights screen. Every number is the fixture's, shown as
// venue_weekly_kpis sent it: loading, empty, error and data; the segment;
// the empty state's button; one accessibility label per chart; light and
// dark at 100% and 200% (the app's slider and the phone's text size), with
// no "…" on a number, a week or a pitch.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ScrollView } from 'react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { InsightsView } from '@/components/venue/insights-view';
import { rpc as mockRpc, rpcReplies, resetRpc } from '@/components/venue/setup-test-helpers';
import { emptyWeek, weeklyKpis } from '@/lib/venue-insights.fixtures';

import { CASES, expectLastCardClear, expectNoSidewaysScroll, expectNotCut, show } from '../../tests/r4c/scale';

loadWithFile(ScrollView);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../../tests/r4c/scale')>('../../tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (fn: string, args: unknown) => mockRpc(fn, args) } }));
const mockFocus: (() => void)[] = [];
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    // Runs on mount, and again when a test calls refocus().
    useFocusEffect: (cb: () => void) => {
      mockFocus.push(cb);
      useEffect(() => cb(), [cb]);
    },
  };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
// Wednesday 9 December 2026 in Cyprus: last week is 30 November to 6 December.
jest.mock('@/lib/venue-today', () => ({
  ...jest.requireActual('@/lib/venue-today'),
  cyprusToday: () => '2026-12-09',
}));

const week = (start: string) => (start === '2026-11-30' ? weeklyKpis(start) : weeklyKpis(start, {
  bookings: { made: 53, played: 49, cancelled: 4 },
  revenue_cents: 193000,
  app_bookings: 28,
  no_shows: 6,
  occupancy: { ...weeklyKpis(start).occupancy, pct: 49 },
}));

let mockSettings: { data: unknown; error: { message: string } | null } = {
  data: { email: 'desk@arena.example.com', weekly_report_on: true },
  error: null,
};
let mockWeeklyReply: { data: unknown; error: { message: string } | null } = { data: null, error: null };

function answer(make: (start: string) => unknown = week) {
  rpcReplies.venue_weekly_kpis = () => ({ data: null, error: null });
  mockRpc.mockImplementation((fn: string, args: unknown) =>
    Promise.resolve(
      fn === 'venue_weekly_kpis'
        ? { data: make((args as { p_week_start: string }).p_week_start), error: null }
        : fn === 'venue_weekly_email_settings'
          ? mockSettings
          : fn === 'set_venue_weekly_report'
            ? mockWeeklyReply
            : { data: null, error: null },
    ),
  );
}

const callsOf = (name: string) => mockRpc.mock.calls.filter(([fn]) => fn === name).map(([, a]) => a);

beforeEach(() => {
  mockSettings = { data: { email: 'desk@arena.example.com', weekly_report_on: true }, error: null };
  mockWeeklyReply = { data: null, error: null };
  mockFocus.length = 0;
  resetRpc();
  mockRpc.mockReset();
  (router.push as jest.Mock).mockClear();
});

const view = () => show(<InsightsView venueId="v1" />, 'light', 1, 1);

describe('InsightsView', () => {
  it('loads the last 4 weeks that are over, for this venue', async () => {
    answer();
    await view();
    await screen.findByTestId('insights-compare');
    const weeks = mockRpc.mock.calls.filter(([fn]) => fn === 'venue_weekly_kpis').map(([, a]) => a);
    expect(weeks).toEqual([
      { p_venue_id: 'v1', p_week_start: '2026-11-30' },
      { p_venue_id: 'v1', p_week_start: '2026-11-23' },
      { p_venue_id: 'v1', p_week_start: '2026-11-16' },
      { p_venue_id: 'v1', p_week_start: '2026-11-09' },
    ]);
  });

  it('shows a skeleton while loading', async () => {
    mockRpc.mockImplementation(() => new Promise(() => {}));
    await view();
    expect(screen.queryByTestId('insights-compare')).toBeNull();
    expect(screen.queryByTestId('insights-empty')).toBeNull();
  });

  it('last week beside the week before, with the change as a pill', async () => {
    answer();
    await view();
    expect(await screen.findByText('30 November to 6 December')).toBeTruthy();
    const made = screen.getByTestId('insights-row-made');
    expect(made.props.accessibilityLabel).toBe('Bookings made: last week 57, the week before 53, up 4');
    expect(screen.getByText('+4')).toBeTruthy();
    expect(screen.getByTestId('insights-row-cancelled').props.accessibilityLabel).toBe(
      'Cancelled: last week 5, the week before 4, up 1',
    );
    expect(screen.getByTestId('insights-row-full').props.accessibilityLabel).toBe(
      'How full: last week 52%, the week before 49%, up 3 points',
    );
    // Money: the Money screen's Total, and its sources.
    expect(screen.getByTestId('insights-row-total').props.accessibilityLabel).toBe(
      'Total: last week €2060.00, the week before €1930.00, up 7%',
    );
    expect(screen.getByText('Futty and Stripe fees are not part of your revenue.')).toBeTruthy();
    expect(screen.getByTestId('insights-row-app_card')).toBeTruthy();
    // The rating: all time, as the venue page.
    expect(screen.getByText('4.6 of 5')).toBeTruthy();
    expect(screen.getByText('18 ratings')).toBeTruthy();
    expect(screen.getByText('Pitch 1')).toBeTruthy();
  });

  it('no rating before the venue has enough', async () => {
    answer((start) => weeklyKpis(start, { rating: null }));
    await view();
    await screen.findByTestId('insights-compare');
    expect(screen.queryByTestId('insights-rating')).toBeNull();
  });

  it('each chart is one label: each day, and each hour, with its % full', async () => {
    answer();
    await view();
    const byDay = await screen.findByTestId('insights-by-day');
    expect(byDay.props.accessible).toBe(true);
    expect(byDay.props.accessibilityLabel).toBe(
      'How full, by day: Monday 41%, Tuesday 47%, Wednesday closed, Thursday 61%, Friday 68%, Saturday 54%, Sunday 38%',
    );
    const byHour = screen.getByTestId('insights-by-hour');
    expect(byHour.props.accessible).toBe(true);
    expect(byHour.props.accessibilityLabel).toBe(
      'By hour: Monday: 18:00 0%, 19:00 50%; Tuesday: 19:00 100%; Sunday: 23:00 50%',
    );
    // 18:00 to 23:00, seven days.
    expect(screen.getByTestId('insights-cell-2-19')).toBeTruthy();
    expect(screen.getByTestId('insights-cell-7-23')).toBeTruthy();
  });

  it('decision 6: last week\'s busiest and quietest day, by how full', async () => {
    answer();
    await view();
    const busiest = await screen.findByTestId('insights-busiest');
    expect(busiest.props.accessibilityLabel).toBe('Busiest: Friday, 68% full');
    expect(screen.getByTestId('insights-quietest').props.accessibilityLabel).toBe('Quietest: Sunday, 38% full');
    expect(screen.getByText('Friday')).toBeTruthy();
    expect(screen.getByText('68% full')).toBeTruthy();
  });

  it('decision 6: no bookings all week, so neither line', async () => {
    answer((start) => weeklyKpis(start, { occupancy: { ...weeklyKpis(start).occupancy, busiest: null, quietest: null } }));
    await view();
    await screen.findByTestId('insights-compare');
    expect(screen.queryByTestId('insights-busiest')).toBeNull();
    expect(screen.queryByTestId('insights-quietest')).toBeNull();
  });

  it('4 weeks: one card a week, newest first, one fact per pill', async () => {
    answer();
    await view();
    await screen.findByTestId('insights-compare');
    const four = screen.getByLabelText('4 weeks');
    expect(four.props.accessibilityState).toEqual({ selected: false });
    await fireEvent.press(four);
    expect(screen.getByLabelText('4 weeks').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByLabelText('Last week').props.accessibilityState).toEqual({ selected: false });
    expect(screen.queryByTestId('insights-compare')).toBeNull();
    expect(screen.getByTestId('insights-week-0')).toBeTruthy();
    expect(screen.getByTestId('insights-week-3')).toBeTruthy();
    expect(screen.getByText('30 November to 6 December')).toBeTruthy();
    expect(screen.getByText('9 to 15 November')).toBeTruthy();
    expect(screen.getAllByText('57 bookings')).toHaveLength(1);
    expect(screen.getAllByText('52% full')).toHaveLength(1);
  });

  it('empty: one line and one button to the bookings', async () => {
    answer((start) => emptyWeek(start));
    await view();
    expect(await screen.findByText('No bookings in these weeks yet.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('insights-empty-action'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/venue-bookings', params: { venueId: 'v1' } });
    expect(screen.queryByTestId('insights-compare')).toBeNull();
  });

  describe('decision 7: Contact and weekly email', () => {
    it('shows where the report goes; tapping it opens Venue › Contact', async () => {
      answer();
      await view();
      expect(await screen.findByText('desk@arena.example.com')).toBeTruthy();
      expect(screen.getByText('Contact and weekly email')).toBeTruthy();
      expect(callsOf('venue_weekly_email_settings')).toEqual([{ p_venue_id: 'v1' }]);
      const address = screen.getByTestId('insights-email-address');
      expect(address.props.accessibilityLabel).toBe('Contact and weekly email: desk@arena.example.com. Opens Contact.');
      await fireEvent.press(address);
      expect(router.push).toHaveBeenCalledWith({ pathname: '/venue-contact', params: { venueId: 'v1' } });
    });

    it('with no contact email it says so, and still opens Contact', async () => {
      mockSettings = { data: { email: null, weekly_report_on: true }, error: null };
      answer();
      await view();
      expect(await screen.findByText('No contact email yet. Add one in Contact.')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('insights-email-address'));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/venue-contact', params: { venueId: 'v1' } });
    });

    it('also on the empty screen', async () => {
      answer((start) => emptyWeek(start));
      await view();
      expect(await screen.findByText('desk@arena.example.com')).toBeTruthy();
      expect(screen.getByTestId('weekly-email-switch')).toBeTruthy();
    });

    it('the one switch: on by default, turned off with this venue', async () => {
      answer();
      await view();
      await screen.findByText('desk@arena.example.com');
      const toggle = screen.getByTestId('weekly-email-switch');
      expect(toggle.props.value).toBe(true);
      expect(toggle.props.accessibilityLabel).toBe('Weekly email');
      await fireEvent(toggle, 'valueChange', false);
      expect(callsOf('set_venue_weekly_report')).toEqual([{ p_venue_id: 'v1', p_on: false }]);
      expect(screen.getByTestId('weekly-email-switch').props.value).toBe(false);
    });

    it('a refused switch goes back and says why', async () => {
      mockSettings = { data: { email: 'desk@arena.example.com', weekly_report_on: false }, error: null };
      mockWeeklyReply = { data: null, error: { message: 'not_venue_staff' } };
      answer();
      await view();
      await screen.findByText('desk@arena.example.com');
      await fireEvent(screen.getByTestId('weekly-email-switch'), 'valueChange', true);
      expect(await screen.findByText('Only this venue’s staff can change this.')).toBeTruthy();
      expect(screen.getByTestId('weekly-email-switch').props.value).toBe(false);
    });

    it('back from Contact, the new address is read again', async () => {
      mockSettings = { data: { email: null, weekly_report_on: true }, error: null };
      answer();
      await view();
      await screen.findByText('No contact email yet. Add one in Contact.');
      mockSettings = { data: { email: 'new@arena.example.com', weekly_report_on: true }, error: null };
      const { act } = jest.requireActual<typeof import('@testing-library/react-native')>('@testing-library/react-native');
      await act(async () => mockFocus[mockFocus.length - 1]());
      expect(await screen.findByText('new@arena.example.com')).toBeTruthy();
    });
  });

  it('error: the words and Try again, which loads again', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await view();
    expect(await screen.findByText('This venue isn’t linked to your account.')).toBeTruthy();
    // The numbers and the email row each say so, each with its own Try again.
    expect(screen.getAllByText('Try again')).toHaveLength(2);
    answer();
    await fireEvent.press(screen.getAllByText('Try again')[0]);
    await waitFor(() => expect(screen.getByTestId('insights-compare')).toBeTruthy());
  });

  it.each(CASES)('%s at %s: nothing cut, no sideways scroll, room under the last card', async (scheme, _label, slider, phone) => {
    answer();
    await show(<InsightsView venueId="v1" />, scheme, slider, phone);
    await screen.findByTestId('insights-compare');
    await screen.findByText('desk@arena.example.com');
    for (const text of [
      '30 November to 6 December',
      '€2060.00',
      'Bookings made',
      'Pitch 2 with a very long name for wrapping',
      'Friday',
      'Contact and weekly email',
      'desk@arena.example.com',
    ]) {
      expectNotCut(text);
    }
    expectNoSidewaysScroll();
    expectLastCardClear();
    // The charts keep their one label at every size.
    expect(screen.getByTestId('insights-by-day').props.accessibilityLabel).toMatch(/^How full, by day: Monday 41%/);
    expect(screen.getByTestId('insights-by-hour').props.accessibilityLabel).toMatch(/^By hour: Monday/);
    await fireEvent.press(screen.getByLabelText('4 weeks'));
    expectNotCut('9 to 15 November');
  });
});
