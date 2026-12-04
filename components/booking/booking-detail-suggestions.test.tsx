// R5a bugs B and C (Panos, 3 December) on the booking page: Invite a player
// scrolls to the top when focused or typed in, so its suggestions are above
// the keyboard, and while they're open, dragging the names keeps the
// keyboard (useSuggestionScroll, shared with Booked).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Keyboard, ScrollView } from 'react-native';

import { BookingDetailView, type BookingDetailViewProps } from '@/components/booking/booking-detail-view';
import { BOX_TOP_GAP } from '@/components/booking/suggestion-scroll';
import type { BookingDetailData } from '@/lib/booking-detail';
import { bookerDetail, mySpotQuote, wholeTeamQuote } from '@/lib/booking-detail.fixtures';
import { primeRules } from '@/lib/rules.fixtures';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/lib/calendar', () => ({ addBookingToCalendar: jest.fn(), syncBookingInCalendar: jest.fn() }));
const mockSearchPlayers = jest.fn();
jest.mock('@/lib/community', () => ({ searchPlayers: (...a: unknown[]) => mockSearchPlayers(...a) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const now = new Date('2026-11-16T08:00:00Z');
const stavros = { id: 'u1', username: 'stavros', full_name: 'Stavros Charalambous' };

function props(detail: BookingDetailData): BookingDetailViewProps {
  return {
    state: { status: 'ready', data: detail },
    onRetry: jest.fn(),
    onRefresh: jest.fn(),
    onQuote: jest.fn(async (scope) => ({ quote: scope === 'my_spot' ? mySpotQuote() : wholeTeamQuote() })),
    onConfirmCancel: jest.fn(async () => ({ status: 'cancelled' as const })),
    onInvite: jest.fn(async () => null),
    onShare: jest.fn(),
    onAddToCalendar: jest.fn(),
    inCalendar: false,
    onDirections: jest.fn(),
    onPayShare: jest.fn(),
    notice: null,
    now,
  };
}

const layout = (y: number) => ({ nativeEvent: { layout: { x: 0, y, width: 360, height: 48 } } });

beforeEach(() => {
  primeRules();
  mockSearchPlayers.mockResolvedValue({ data: [stavros], error: null });
});

describe('Booking page: Invite a player (R5a bugs B and C)', () => {
  it('B: focusing or typing in the box scrolls it to the top, with the box’s place', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo');
    try {
      await render(<BookingDetailView {...props(bookerDetail())} />);
      await fireEvent(screen.getByTestId('booking-detail-invite'), 'layout', layout(900));
      await fireEvent(screen.getByTestId('booking-detail-invite-wrap'), 'layout', layout(44));
      const field = screen.getByLabelText('Username');
      scrollTo.mockClear();
      await fireEvent(field, 'focus');
      expect(scrollTo).toHaveBeenCalledWith({ y: 900 + 44 - BOX_TOP_GAP, animated: true });
      scrollTo.mockClear();
      await fireEvent.changeText(field, 's');
      expect(scrollTo).toHaveBeenCalledWith({ y: 900 + 44 - BOX_TOP_GAP, animated: true });
    } finally {
      scrollTo.mockRestore();
    }
  });

  it('B: the list opens right under the box', async () => {
    await render(<BookingDetailView {...props(bookerDetail())} />);
    await fireEvent.changeText(screen.getByLabelText('Username'), 's');
    expect(await screen.findByText('Stavros Charalambous')).toBeTruthy();
    const list = screen.getByTestId('booking-detail-invite-suggestions');
    const row = screen.getByTestId('booking-detail-invite-box').parent!;
    const kids = row.parent!.children;
    expect(list.parent).toBe(row.parent);
    expect(kids.indexOf(list)).toBe(kids.indexOf(row) + 1);
  });

  it('C: with the list open, dragging keeps the keyboard; a name is picked on the first tap; then a drag closes it again', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    try {
      await render(<BookingDetailView {...props(bookerDetail())} />);
      const page = () => screen.getByTestId('booking-detail-page');
      expect(page().props.keyboardDismissMode).toBe('on-drag');
      await fireEvent.changeText(screen.getByLabelText('Username'), 's');
      await screen.findByText('Stavros Charalambous');
      expect(page().props.keyboardDismissMode).toBe('none');
      expect(page().props.keyboardShouldPersistTaps).toBe('handled');
      const inner = screen.getByTestId('booking-detail-invite-suggestions-scroll');
      expect(inner.props.nestedScrollEnabled).toBe(true);
      expect(inner.props.keyboardShouldPersistTaps).toBe('handled');
      await act(async () => {
        fireEvent.press(screen.getByTestId('booking-detail-invite-suggestion-u1'));
      });
      expect(screen.getByLabelText('Username').props.value).toBe('stavros');
      expect(screen.queryByTestId('booking-detail-invite-suggestions')).toBeNull();
      expect(page().props.keyboardDismissMode).toBe('on-drag');
    } finally {
      dismiss.mockRestore();
    }
  });
});
