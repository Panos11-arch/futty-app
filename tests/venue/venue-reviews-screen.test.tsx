// N3b: "See all" reviews (app/venue-reviews/[id].tsx): loading, empty,
// error with Try again, the list, "Show more" for the next page, and the
// staff's Reply when the server says they can. Light and dark, 100% and 200%.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import VenueReviewsScreen from '@/app/venue-reviews/[id]';
import type { VenueReview } from '@/lib/venue-reviews';

import { CASES, expectNotCut, show } from '../r4c/scale';

jest.mock('expo-router', () => {
  const { Text: RNText } = jest.requireActual<typeof import('react-native')>('react-native');
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    useLocalSearchParams: () => mockParams,
    router: { push: jest.fn() },
    Stack: { Screen: ({ options }: { options: { title: string } }) => createElement(RNText, { testID: 'header' }, options.title) },
  };
});
let mockParams: Record<string, string> = { id: 'v1' };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: jest.fn() },
    from: () => ({ insert: jest.fn(() => Promise.resolve({ error: null })) }),
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const review = (id: string, created: string, over: Partial<VenueReview> = {}): VenueReview => ({
  id,
  name: 'Ann',
  avatar: null,
  stars: 5,
  created_at: created,
  comment: `Comment ${id}`,
  can_report: true,
  reply: null,
  ...over,
});

beforeEach(() => {
  mockRpc.mockReset();
  mockParams = { id: 'v1' };
});

function pages(...answers: { can_reply?: boolean; reviews: VenueReview[]; has_more: boolean }[]) {
  for (const a of answers) mockRpc.mockResolvedValueOnce({ data: { can_reply: false, ...a }, error: null });
}

describe('See all reviews', () => {
  it('the title, then every review newest first, 20 at a time', async () => {
    pages({ reviews: [review('a', '2026-12-05T10:00:00Z'), review('b', '2026-12-04T10:00:00Z')], has_more: false });
    await show(<VenueReviewsScreen />, 'light', 1, 1);
    expect(screen.getByTestId('header')).toHaveTextContent('Reviews');
    expect(await screen.findByTestId('venue-review-a')).toBeTruthy();
    expect(screen.getByTestId('venue-review-b')).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith('venue_reviews', { p_venue_id: 'v1', p_before: null, p_limit: 20 });
    expect(screen.queryByTestId('venue-reviews-show-more')).toBeNull();
    // A player sees Report, never the staff's Reply.
    expect(screen.getByTestId('venue-review-report-a')).toBeTruthy();
    expect(screen.queryByTestId('review-reply-a')).toBeNull();
  });

  it('Show more asks for the ones before the last', async () => {
    pages(
      { reviews: [review('a', '2026-12-05T10:00:00Z')], has_more: true },
      { reviews: [review('b', '2026-12-01T10:00:00Z')], has_more: false },
    );
    await show(<VenueReviewsScreen />, 'light', 1, 1);
    await fireEvent.press(await screen.findByTestId('venue-reviews-show-more'));
    expect(mockRpc).toHaveBeenLastCalledWith('venue_reviews', { p_venue_id: 'v1', p_before: '2026-12-05T10:00:00Z', p_limit: 20 });
    expect(await screen.findByTestId('venue-review-b')).toBeTruthy();
    expect(screen.getByTestId('venue-review-a')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('venue-reviews-show-more')).toBeNull());
  });

  it('loading, then empty', async () => {
    let answer: (v: unknown) => void = () => {};
    mockRpc.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await show(<VenueReviewsScreen />, 'light', 1, 1);
    expect(screen.getByTestId('venue-reviews-screen-loading')).toBeTruthy();
    answer({ data: { can_reply: false, reviews: [], has_more: false }, error: null });
    expect(await screen.findByText('No reviews yet.')).toBeTruthy();
  });

  it('an error says so; Try again loads again', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    pages({ reviews: [review('a', '2026-12-05T10:00:00Z')], has_more: false });
    await show(<VenueReviewsScreen />, 'light', 1, 1);
    expect(await screen.findByText("Couldn't load reviews. Try again.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('venue-review-a')).toBeTruthy();
  });

  it("from the dashboard: the staff's list (every review, blocks or not) with Reply", async () => {
    mockParams = { id: 'v1', view: 'dashboard' };
    pages({
      can_reply: true,
      reviews: [review('a', '2026-12-05T10:00:00Z'), review('b', '2026-12-04T10:00:00Z', { name: null, avatar: null, can_report: false })],
      has_more: false,
    });
    await show(<VenueReviewsScreen />, 'light', 1, 1);
    expect(await screen.findByTestId('review-reply-a')).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith('venue_dashboard_reviews', { p_venue_id: 'v1', p_before: null, p_limit: 20 });
    // A review between players who blocked each other: "A player", and still Reply.
    expect(screen.getByTestId('venue-review-b-name')).toHaveTextContent('A player');
    expect(screen.getByTestId('review-reply-b')).toBeTruthy();
    expect(screen.queryByTestId('venue-review-report-b')).toBeNull();
  });

  it('from the venue page: no staff actions, even for the staff (blocks hide reviews there)', async () => {
    pages({ can_reply: true, reviews: [review('a', '2026-12-05T10:00:00Z')], has_more: false });
    await show(<VenueReviewsScreen />, 'light', 1, 1);
    expect(await screen.findByTestId('venue-review-a')).toBeTruthy();
    expect(screen.queryByTestId('review-reply-a')).toBeNull();
    expect(mockRpc.mock.calls.map(([fn]) => fn)).toEqual(['venue_reviews']);
  });

  it.each(CASES)('%s, %s: the names and comments are never cut', async (scheme, _l, slider, phone) => {
    pages({ reviews: [review('a', '2026-12-05T10:00:00Z', { name: 'Konstantinos-Alexandros' })], has_more: true });
    await show(<VenueReviewsScreen />, scheme, slider, phone);
    await screen.findByTestId('venue-review-a');
    expectNotCut('Konstantinos-Alexandros');
    expectNotCut('Comment a');
    expect(screen.getByText('Show more').props.numberOfLines ?? 1).toBe(1);
  });
});
