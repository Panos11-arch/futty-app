// N3b: the venue's public reviews (05-product.md section 17; Panos, 6
// December). The Home tab's Reviews section and its "See all", a review with
// "A player" for an under-18, the venue's reply under it, Report, and the
// dashboard's Reviews card with Reply, Edit and Delete. Light and dark, 100%
// and 200%: no name, comment or date is ever cut.
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { ReviewItem } from '@/components/venue/review-item';
import { VenueReviewsCard } from '@/components/venue/venue-reviews-card';
import { VenueReviewsSection } from '@/components/venue/venue-reviews-section';
import type { LoadState } from '@/lib/booking-search';
import type { VenueReview, VenueReviewsPage } from '@/lib/venue-reviews';

import { CASES, expectNotCut, palette, show } from '../../tests/r4c/scale';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
let mockUser: { id: string } | null = { id: 'me' };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockInsert = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    from: (table: string) => ({ insert: (row: unknown) => mockInsert(table, row) }),
  },
}));
const mockReadFunctionError = jest.fn();
jest.mock('@/lib/edge-functions', () => ({ readFunctionError: (e: unknown) => mockReadFunctionError(e) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../../tests/r4c/scale')>('../../tests/r4c/scale').windowDimensionsMock(),
);

const LONG_NAME = 'Konstantinos-Alexandros';
const VENUE_NAME = 'Nuevo Campo Football Centre Strovolos';

function review(over: Partial<VenueReview> = {}): VenueReview {
  return {
    id: 'r1',
    name: 'Ann',
    avatar: { avatar_style: 'initials', avatar_kit_colour: null, avatar_number: null, avatar_illustration: null, avatar_player: null },
    stars: 4,
    created_at: '2026-12-05T18:30:00Z',
    comment: 'Great pitch, the lights were bright and the changing rooms clean.',
    can_report: true,
    reply: null,
    ...over,
  };
}

const reply = (over: Partial<NonNullable<VenueReview['reply']>> = {}) => ({
  id: 'rr1',
  venue_name: VENUE_NAME,
  body: 'Thank you, see you next week!',
  created_at: '2026-12-05T20:00:00Z',
  updated_at: '2026-12-05T20:00:00Z',
  can_report: true,
  ...over,
});

const ready = (data: Partial<VenueReviewsPage>): LoadState<VenueReviewsPage> => ({
  status: 'ready',
  data: { can_reply: false, reviews: [], has_more: false, ...data },
});

beforeEach(() => {
  mockPush.mockReset();
  mockRpc.mockReset();
  mockInvoke.mockReset();
  mockInsert.mockReset();
  mockReadFunctionError.mockReset();
  mockUser = { id: 'me' };
});

describe('ReviewItem', () => {
  it('the circle, first name, stars and date as two pills, and the comment', async () => {
    await show(<ReviewItem review={review()} testID="rv" onReport={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByTestId('rv-name')).toHaveTextContent('Ann');
    expect(screen.getByLabelText('Ann')).toBeTruthy();
    expect(screen.getByTestId('rv-stars')).toHaveTextContent('4 stars');
    expect(screen.getByTestId('rv-stars').props.accessibilityLabel).toBe('Rated 4 out of 5');
    expect(screen.getByTestId('rv-date')).toHaveTextContent('Sat 5 Dec');
    expect(screen.getByTestId('rv-comment')).toHaveTextContent(review().comment);
    expect(screen.queryByTestId('rv-plain-circle')).toBeNull();
  });

  it('one star is "1 star"', async () => {
    await show(<ReviewItem review={review({ stars: 1 })} testID="rv" />, 'light', 1, 1);
    expect(screen.getByTestId('rv-stars')).toHaveTextContent('1 star');
  });

  it('an under-18: "A player" with a plain circle (no photo, no initials)', async () => {
    await show(<ReviewItem review={review({ name: null, avatar: null })} testID="rv" />, 'light', 1, 1);
    expect(screen.getByTestId('rv-name')).toHaveTextContent('A player');
    const circle = screen.getByTestId('rv-plain-circle');
    expect(circle.props.accessibilityLabel).toBe('A player');
    expect(within(circle).queryByText(/./)).toBeNull();
    expect(screen.queryByTestId('avatar-photo')).toBeNull();
  });

  it("the venue's reply under the review, with the venue's name", async () => {
    await show(<ReviewItem review={review({ reply: reply() })} testID="rv" />, 'light', 1, 1);
    const box = screen.getByTestId('rv-reply');
    expect(within(box).getByText(VENUE_NAME)).toBeTruthy();
    expect(screen.getByTestId('rv-reply-body')).toHaveTextContent('Thank you, see you next week!');
    expect(box.props.accessibilityLabel).toBe(`Reply from ${VENUE_NAME}`);
  });

  it('Report opens Community’s report sheet and sends the review’s id', async () => {
    const onReport = jest.fn(() => Promise.resolve(null));
    await show(<ReviewItem review={review({ reply: reply() })} testID="rv" onReport={onReport} />, 'light', 1, 1);
    const button = screen.getByTestId('venue-review-report-r1');
    expect(button.props.accessibilityLabel).toBe('Report review');
    await fireEvent.press(button);
    await fireEvent.press(screen.getByTestId('report-reason-spam'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(onReport).toHaveBeenCalledWith('venue_review', 'r1', 'Spam');
    await fireEvent.press(screen.getByTestId('venue-review-reply-report-rr1'));
    await fireEvent.press(screen.getByTestId('report-reason-harassment'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(onReport).toHaveBeenLastCalledWith('venue_review_reply', 'rr1', 'Harassment');
  });

  it('a refused report keeps the sheet open with its line', async () => {
    const onReport = jest.fn(() => Promise.resolve("This review isn't available."));
    await show(<ReviewItem review={review()} testID="rv" onReport={onReport} />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('venue-review-report-r1'));
    await fireEvent.press(screen.getByTestId('report-reason-spam'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(await screen.findByText("This review isn't available.")).toBeTruthy();
  });

  it('no Report where the server says no (your own), nor without a reporter', async () => {
    await show(
      <ReviewItem review={review({ can_report: false, reply: reply({ can_report: false }) })} testID="rv" onReport={jest.fn()} />,
      'light',
      1,
      1,
    );
    expect(screen.queryByTestId('venue-review-report-r1')).toBeNull();
    expect(screen.queryByTestId('venue-review-reply-report-rr1')).toBeNull();
    await screen.unmount();
    await show(<ReviewItem review={review()} testID="rv" />, 'light', 1, 1);
    expect(screen.queryByTestId('venue-review-report-r1')).toBeNull();
  });

  // REVIEW-REPORT (Panos, 10 December, b): on the dashboard, a review between
  // this staff member and a player who blocked each other comes as "A player"
  // (no name, no avatar) with can_report true. Report shows, and neither the
  // row nor the report sheet names anyone.
  const blockedRow = () => review({ id: 'rb', name: null, avatar: null, can_report: true });

  it('the dashboard’s "A player" row: Report shows, the sheet names no one, the review’s id is sent', async () => {
    const onReport = jest.fn(() => Promise.resolve(null));
    await show(<ReviewItem review={blockedRow()} testID="rv" onReport={onReport} />, 'light', 1, 1);
    expect(screen.getByTestId('rv-name')).toHaveTextContent('A player');
    expect(screen.getByTestId('rv-plain-circle').props.accessibilityLabel).toBe('A player');
    const button = screen.getByTestId('venue-review-report-rb');
    expect(button.props.accessibilityLabel).toBe('Report review');
    await fireEvent.press(button);
    expect(screen.getByTestId('report-sheet-submit')).toBeTruthy();
    expect(screen.queryByText(/Ann/)).toBeNull();
    await fireEvent.press(screen.getByTestId('report-reason-spam'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(onReport).toHaveBeenCalledWith('venue_review', 'rb', 'Spam');
  });

  it.each(CASES)('%s, %s: the "A player" row keeps Report and nothing is cut', async (scheme, _l, slider, phone) => {
    await show(<ReviewItem review={blockedRow()} testID="rv" onReport={jest.fn()} />, scheme, slider, phone);
    expect(screen.getByTestId('venue-review-report-rb')).toBeTruthy();
    for (const text of ['A player', 'Sat 5 Dec', '4 stars', review().comment]) expectNotCut(text);
    expect(screen.queryByText(/Ann/)).toBeNull();
  });

  it.each(CASES)('%s, %s: nothing is cut, and Report moves under the name at large text', async (scheme, _l, slider, phone) => {
    await show(
      <ReviewItem review={review({ name: LONG_NAME, reply: reply() })} testID="rv" onReport={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    for (const text of [LONG_NAME, VENUE_NAME, 'Sat 5 Dec', '4 stars', review().comment]) expectNotCut(text);
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    const large = slider * phone >= 1.2;
    expect(flatStyle(screen.getByTestId('rv-head')).flexDirection).toBe(large ? 'column' : 'row');
    expect(flatStyle(screen.getByTestId('rv-reply')).backgroundColor).toBe(palette(scheme).fill);
  });
});

describe('VenueReviewsSection (the Home tab)', () => {
  it('the newest three, and See all when there are more', async () => {
    const reviews = [review({ id: 'a' }), review({ id: 'b', name: null, avatar: null }), review({ id: 'c' })];
    await show(<VenueReviewsSection venueId="v1" state={ready({ reviews, has_more: true })} onRetry={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByRole('header', { name: 'Reviews' })).toBeTruthy();
    for (const id of ['a', 'b', 'c']) expect(screen.getByTestId(`venue-review-${id}`)).toBeTruthy();
    const seeAll = screen.getByTestId('venue-reviews-see-all');
    expect(seeAll.props.accessibilityLabel).toBe('See all reviews');
    await fireEvent.press(seeAll);
    expect(mockPush).toHaveBeenCalledWith('/venue-reviews/v1');
  });

  it('no See all when these are all', async () => {
    await show(<VenueReviewsSection venueId="v1" state={ready({ reviews: [review()] })} onRetry={jest.fn()} />, 'light', 1, 1);
    expect(screen.queryByTestId('venue-reviews-see-all')).toBeNull();
  });

  it('hidden when the venue has no reviews', async () => {
    await show(<VenueReviewsSection venueId="v1" state={ready({ reviews: [] })} onRetry={jest.fn()} />, 'light', 1, 1);
    expect(screen.queryByTestId('venue-reviews')).toBeNull();
  });

  it('loading keeps a place for it; an error says so with Try again', async () => {
    await show(<VenueReviewsSection venueId="v1" state={{ status: 'loading' }} onRetry={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByTestId('venue-reviews-loading')).toBeTruthy();
    await screen.unmount();
    const onRetry = jest.fn();
    await show(
      <VenueReviewsSection venueId="v1" state={{ status: 'error', message: "Couldn't load reviews. Try again." }} onRetry={onRetry} />,
      'light',
      1,
      1,
    );
    expect(screen.getByText("Couldn't load reviews. Try again.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('a report goes through the page (as the signed-in player)', async () => {
    mockInsert.mockResolvedValue({ error: null });
    const onReport = jest.fn(() => Promise.resolve(null));
    await show(
      <VenueReviewsSection venueId="v1" state={ready({ reviews: [review()] })} onRetry={jest.fn()} onReport={onReport} />,
      'light',
      1,
      1,
    );
    await fireEvent.press(screen.getByTestId('venue-review-report-r1'));
    await fireEvent.press(screen.getByTestId('report-reason-hate'));
    await fireEvent.press(screen.getByTestId('report-sheet-submit'));
    expect(onReport).toHaveBeenCalledWith('venue_review', 'r1', 'Hate');
  });

  it('signed out (no reporter): no Report', async () => {
    await show(<VenueReviewsSection venueId="v1" state={ready({ reviews: [review()] })} onRetry={jest.fn()} />, 'light', 1, 1);
    expect(screen.queryByTestId('venue-review-report-r1')).toBeNull();
  });

  it.each(CASES)('%s, %s: See all stays one line, the title never cut', async (scheme, _l, slider, phone) => {
    await show(
      <VenueReviewsSection venueId="v1" state={ready({ reviews: [review()], has_more: true })} onRetry={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectNotCut('Reviews');
    expect(screen.getByText('See all').props.numberOfLines ?? 1).toBe(1);
  });
});

describe('VenueReviewsCard (the dashboard)', () => {
  function serve(page: Partial<VenueReviewsPage>) {
    mockRpc.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === 'venue_dashboard_reviews'
          ? { data: { can_reply: true, reviews: [], has_more: false, ...page }, error: null }
          : { data: null, error: null },
      ),
    );
  }

  it('the newest reviews with Reply; a written reply has Edit and Delete', async () => {
    serve({ reviews: [review({ id: 'a' }), review({ id: 'b', name: null, avatar: null, reply: reply() })] });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    expect(await screen.findByTestId('review-reply-a')).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith('venue_dashboard_reviews', { p_venue_id: 'v1', p_before: null, p_limit: 3 });
    expect(screen.getByTestId('review-reply-a').props.accessibilityLabel).toBe('Reply to Ann');
    expect(screen.queryByTestId('review-edit-a')).toBeNull();
    expect(screen.getByTestId('review-edit-b')).toBeTruthy();
    expect(screen.getByTestId('review-delete-b')).toBeTruthy();
    expect(screen.queryByTestId('review-reply-b')).toBeNull();
  });

  it('Reply: the sheet, then the text check; saved, the list loads again', async () => {
    serve({ reviews: [review()] });
    mockInvoke.mockResolvedValue({ data: { reply_id: 'rr1' }, error: null });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    await fireEvent.press(await screen.findByTestId('review-reply-r1'));
    expect(screen.getByText('Reply to review')).toBeTruthy();
    expect(screen.getByTestId('review-reply-quote')).toHaveTextContent(review().comment);
    await fireEvent.changeText(screen.getByTestId('review-reply-field'), '  Thanks Ann!  ');
    await fireEvent.press(screen.getByTestId('review-reply-save'));
    expect(mockInvoke).toHaveBeenCalledWith('review-text', { body: { kind: 'reply', review_id: 'r1', body: 'Thanks Ann!' } });
    await waitFor(() => expect(mockRpc.mock.calls.filter(([fn]) => fn === 'venue_dashboard_reviews')).toHaveLength(2));
  });

  it('a flagged reply stays in the sheet with Community’s line; nothing is saved', async () => {
    serve({ reviews: [review()] });
    mockInvoke.mockResolvedValue({ data: null, error: new Error('non-2xx') });
    mockReadFunctionError.mockResolvedValue({ message: 'text_flagged', body: { error: 'text_flagged', category: 'hate' } });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    await fireEvent.press(await screen.findByTestId('review-reply-r1'));
    await fireEvent.changeText(screen.getByTestId('review-reply-field'), 'Bad words');
    await fireEvent.press(screen.getByTestId('review-reply-save'));
    expect(await screen.findByText("This comment can't be published: it looks like hate")).toBeTruthy();
    expect(screen.getByTestId('review-reply-field').props.value).toBe('Bad words');
  });

  it('an empty reply is not sent', async () => {
    serve({ reviews: [review()] });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    await fireEvent.press(await screen.findByTestId('review-reply-r1'));
    await fireEvent.press(screen.getByTestId('review-reply-save'));
    expect(screen.getByText('Write a reply first.')).toBeTruthy();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('Edit starts from the reply and says Edit reply', async () => {
    serve({ reviews: [review({ reply: reply() })] });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    await fireEvent.press(await screen.findByTestId('review-edit-r1'));
    expect(screen.getByText('Edit reply')).toBeTruthy();
    expect(screen.getByTestId('review-reply-field').props.value).toBe('Thank you, see you next week!');
  });

  it('Delete asks first, then deletes and loads again', async () => {
    serve({ reviews: [review({ reply: reply() })] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    await fireEvent.press(await screen.findByTestId('review-delete-r1'));
    expect(alert.mock.calls[0][0]).toBe('Delete this reply?');
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> }[];
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Delete']);
    await buttons[1].onPress?.();
    expect(mockRpc).toHaveBeenCalledWith('delete_venue_review_reply', { p_review_id: 'r1' });
    await waitFor(() => expect(mockRpc.mock.calls.filter(([fn]) => fn === 'venue_dashboard_reviews')).toHaveLength(2));
    alert.mockRestore();
  });

  it('no reviews yet; an error with Try again', async () => {
    serve({ reviews: [] });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    expect(await screen.findByTestId('venue-reviews-card-empty')).toHaveTextContent('No reviews yet.');
    await screen.unmount();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await show(<VenueReviewsCard venueId="v2" />, 'light', 1, 1);
    expect(await screen.findByText("Couldn't load reviews. Try again.")).toBeTruthy();
  });

  it('See all opens the full list when there are more', async () => {
    serve({ reviews: [review()], has_more: true });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    await fireEvent.press(await screen.findByTestId('venue-reviews-card-see-all'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/venue-reviews/[id]', params: { id: 'v1', view: 'dashboard' } });
  });

  // Panos, 7 December: the staff see every review; one between this staff
  // member and a player who blocked each other comes from the server as
  // "A player" (no name, no avatar, no Report), and can still be answered.
  // The server sends the same answer for both directions (SQL tests check it).
  it.each(['the staff member blocked the reviewer', 'the reviewer blocked the staff member'])(
    'a blocked review (%s): "A player" with a plain circle, and Reply still works',
    async () => {
      serve({ reviews: [review({ name: null, avatar: null, can_report: false })] });
      mockInvoke.mockResolvedValue({ data: { reply_id: 'rr1' }, error: null });
      await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
      expect(await screen.findByTestId('venue-reviews-card-r1-name')).toHaveTextContent('A player');
      expect(screen.getByTestId('venue-reviews-card-r1-plain-circle')).toBeTruthy();
      expect(screen.queryByText('Ann')).toBeNull();
      expect(screen.queryByTestId('venue-review-report-r1')).toBeNull();
      const replyButton = screen.getByTestId('review-reply-r1');
      expect(replyButton.props.accessibilityLabel).toBe('Reply to a player');
      await fireEvent.press(replyButton);
      await fireEvent.changeText(screen.getByTestId('review-reply-field'), 'Thanks for coming');
      await fireEvent.press(screen.getByTestId('review-reply-save'));
      expect(mockInvoke).toHaveBeenCalledWith('review-text', { body: { kind: 'reply', review_id: 'r1', body: 'Thanks for coming' } });
    },
  );

  it('reads the staff list, never the venue page’s', async () => {
    serve({ reviews: [review()] });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    await screen.findByTestId('venue-reviews-card-r1');
    expect(mockRpc.mock.calls.map(([fn]) => fn)).toEqual(['venue_dashboard_reviews']);
  });

  it('only the venue’s staff get Reply (the server’s can_reply)', async () => {
    serve({ reviews: [review()], can_reply: false });
    await show(<VenueReviewsCard venueId="v1" />, 'light', 1, 1);
    expect(await screen.findByTestId('venue-reviews-card-r1')).toBeTruthy();
    expect(screen.queryByTestId('review-reply-r1')).toBeNull();
  });

  it.each(CASES)('%s, %s: the buttons stay one line and stack at large text', async (scheme, _l, slider, phone) => {
    serve({ reviews: [review({ reply: reply() })] });
    await show(<VenueReviewsCard venueId="v1" />, scheme, slider, phone);
    await screen.findByTestId('review-edit-r1');
    for (const label of ['Edit', 'Delete']) expect(screen.getByText(label).props.numberOfLines ?? 1).toBe(1);
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    const row = screen.getByTestId('review-edit-r1').parent;
    expect(flatStyle(row as never).flexDirection).toBe(slider * phone >= 1.2 ? 'column' : 'row');
  });
});
