// R5b C1 (Panos's testing, 3 December): Find opponent's booking card cut the
// time and the pitch ("17:30…", "E2E Pitch i…"). They are fact pills now that
// wrap, whole at 100% and at 200% (the app's slider and the phone's size).
import { render, screen, within } from '@testing-library/react-native';

import { FindOpponentView, type FindOpponentViewProps } from '@/components/match/opponent/find-opponent-view';
import type { PublishableBooking } from '@/lib/booking-posts';

let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 320, height: 568, scale: 2, fontScale: mockFontScale }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const booking: PublishableBooking = {
  booking_id: 'b1',
  venue_name: 'E2E Arena Larnaca Seafront Sports Centre',
  booking_day: '2026-12-03',
  start_time: '17:30:00',
  end_time: '18:30:00',
  format: '5-a-side',
  pitch_label: 'E2E Pitch iOS Indoor Number Two',
  kind: 'half',
  side: 'a',
  open_spots: 4,
  players_post_id: null,
  opposition_post_id: null,
  can_publish_players: true,
  can_publish_opposition: true,
};

const noop = () => {};
const props: FindOpponentViewProps = {
  bookings: { status: 'ready', data: [booking, { ...booking, booking_id: 'b2' }] },
  selectedId: 'b1',
  selected: booking,
  status: { status: 'ready', data: { status: 'none', booking_id: 'b1', level_band: 1 } as never },
  busy: false,
  error: null,
  posted: false,
  canChange: true,
  refreshing: false,
  onRefresh: noop,
  onRetry: noop,
  onSelect: noop,
  onChange: noop,
  onStart: noop,
  onWiden: noop,
  onPost: noop,
  onStop: noop,
  onChangePlayAs: noop,
  onOpenOffer: noop,
  onOpenBooking: noop,
  onBook: noop,
  onFindMatch: noop,
  playAs: null,
  playAsTeamId: null,
  onSelectPlayAs: noop,
  onPlayAsStart: noop,
};

async function show(slider: number, phone: number) {
  mockFontScale = phone;
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(
    <TestThemeProvider settings={{ textScale: slider }} system={{ fontScale: phone }}>
      <FindOpponentView {...props} />
    </TestThemeProvider>,
  );
}

describe('Find opponent: the booking card shows its facts whole (R5b C1)', () => {
  it.each([
    ['100%', 1, 1],
    ['200% from the slider', 2, 1],
    ['200% from the phone', 1, 2],
  ])('%s: day, time, venue, pitch and format are pills, never cut', async (_n, slider, phone) => {
    await show(slider, phone);
    const card = screen.getByTestId('find-opponent-booking');
    for (const words of ['Thu 3 Dec', '17:30–18:30', booking.venue_name, booking.pitch_label!, '5-a-side']) {
      const text = within(card).getByText(words);
      expect(text.props.numberOfLines).toBeUndefined();
      expect(text.props.ellipsizeMode).toBeUndefined();
    }
    // The pills wrap onto more lines rather than running off the card.
    const row = screen.getByTestId('find-opponent-booking-facts');
    const style = Object.assign({}, ...[row.props.style].flat(Infinity).filter(Boolean));
    expect(style.flexWrap).toBe('wrap');
  });

  it('the card reads the whole booking as one line', async () => {
    await show(1, 1);
    expect(screen.getByTestId('find-opponent-booking-facts').props.accessibilityLabel).toBe(
      `Thu 3 Dec · 17:30–18:30, ${booking.venue_name}, ${booking.pitch_label}, 5-a-side`,
    );
  });
});
