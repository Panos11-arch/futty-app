import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as StoreReview from 'expo-store-review';
import { Linking } from 'react-native';

import { GameFeedbackCard } from '@/components/match/game-feedback-card';
import { CASES, expectNotCut, palette, show } from '../../tests/r4c/scale';

const mockSubmit = jest.fn();
const mockDismiss = jest.fn();
jest.mock('@/lib/match/game-feedback-api', () => ({
  submitGameFeedback: (...a: unknown[]) => mockSubmit(...a),
  dismissGameFeedback: (...a: unknown[]) => mockDismiss(...a),
}));
// N3b: a comment goes through review-text (the text check); the line under
// the comment field comes from the server (an under-18: without the name).
const mockSendComment = jest.fn();
const mockShowsName = jest.fn();
jest.mock('@/lib/venue-reviews', () => ({
  sendFeedbackComment: (...a: unknown[]) => mockSendComment(...a),
  fetchMyReviewShowsName: () => mockShowsName(),
}));
const mockRequestGuidelines = jest.fn();
jest.mock('@/lib/posts/guidelines-gate', () => ({ requestGuidelines: () => mockRequestGuidelines() }));
jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'me' } } }, error: null }) } },
}));
// R5c: the store's rating pop-up after the answer, for players with 3 played
// games (the server's all-time count).
let mockPlayed = 3;
jest.mock('@/lib/match/stats-api', () => ({
  getPlayerSeasonStats: () => Promise.resolve({ stats: { appearances: mockPlayed }, error: null }),
}));
jest.mock('expo-store-review', () => ({
  isAvailableAsync: jest.fn(() => Promise.resolve(true)),
  requestReview: jest.fn(() => Promise.resolve()),
  storeUrl: jest.fn(() => null),
}));
const requestReview = StoreReview.requestReview as jest.Mock;
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../../tests/r4c/scale')>('../../tests/r4c/scale').windowDimensionsMock(),
);

const VENUE = 'Nuevo Campo Football Centre Strovolos';
const LINK = 'https://g.page/r/nuevo/review';

beforeEach(async () => {
  mockSubmit.mockReset();
  mockDismiss.mockReset();
  mockSendComment.mockReset();
  mockShowsName.mockReset().mockResolvedValue(true);
  mockRequestGuidelines.mockReset();
  requestReview.mockClear();
  mockPlayed = 3;
  await AsyncStorage.clear();
});

async function card(onDone = jest.fn(), framed = true) {
  await show(<GameFeedbackCard matchId="m1" venueName={VENUE} onDone={onDone} framed={framed} testID="gf" />, 'light', 1, 1);
  return onDone;
}

describe('GameFeedbackCard (N3, spec 05 section 17)', () => {
  it('asks how the game was: the venue, five star circles, an optional comment with the public notice', async () => {
    await card();
    expect(screen.getByRole('header', { name: `How was the game at ${VENUE}?` })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.getByLabelText('1 star')).toBeTruthy();
    expect(screen.getByLabelText('5 stars')).toBeTruthy();
    expect(screen.getByText('Comment (optional)')).toBeTruthy();
    expect(screen.getByText('May show on the venue page with your first name.')).toBeTruthy();
    // Send waits for the stars.
    expect(screen.getByTestId('gf-send').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('choosing stars fills that circle and the ones before it; only the chosen one reports selected', async () => {
    await card();
    await fireEvent.press(screen.getByTestId('gf-stars-3'));
    const p = palette('light');
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    for (const n of [1, 2, 3]) expect(flatStyle(screen.getByTestId(`gf-stars-${n}`)).backgroundColor).toBe(p.green);
    for (const n of [4, 5]) expect(flatStyle(screen.getByTestId(`gf-stars-${n}`)).backgroundColor).toBe(p.surface);
    expect(screen.getByTestId('gf-stars-3').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('gf-stars-2').props.accessibilityState).toMatchObject({ selected: false });
    // Every circle is 44 pt.
    expect(flatStyle(screen.getByTestId('gf-stars-1'))).toMatchObject({ width: 44, height: 44 });
    await fireEvent.press(screen.getByTestId('gf-stars-5'));
    expect(screen.getByTestId('gf-stars-5').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('gf-stars-3').props.accessibilityState).toMatchObject({ selected: false });
  });

  it('sends the stars and the comment through the text check, then thanks the player', async () => {
    mockSendComment.mockResolvedValue({ googleReviewUrl: null, error: null });
    const onDone = await card();
    await fireEvent.press(screen.getByTestId('gf-stars-4'));
    await fireEvent.changeText(screen.getByTestId('gf-comment'), 'Good pitch, cold showers');
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(mockSendComment).toHaveBeenCalledWith('m1', 4, 'Good pitch, cold showers');
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(await screen.findByText('Thanks for rating the game')).toBeTruthy();
    // No link from the venue: no Google pill.
    expect(screen.queryByTestId('gf-google')).toBeNull();
    await fireEvent.press(screen.getByTestId('gf-close'));
    expect(onDone).toHaveBeenCalledWith('answered');
  });

  it.each([1, 2, 3, 4, 5])('"Review on Google" for every rater: %i stars', async (stars) => {
    mockSubmit.mockResolvedValue({ googleReviewUrl: LINK, error: null });
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await card();
    await fireEvent.press(screen.getByTestId(`gf-stars-${stars}`));
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(mockSubmit).toHaveBeenCalledWith('m1', stars, null);
    expect(mockSendComment).not.toHaveBeenCalled();
    const google = await screen.findByTestId('gf-google');
    expect(within(google).getByText('Review on Google')).toBeTruthy();
    await fireEvent.press(google);
    expect(open).toHaveBeenCalledWith(LINK);
    open.mockRestore();
  });

  it('a failed send says so in words, keeps the answer, and Try again sends it again', async () => {
    mockSendComment.mockResolvedValueOnce({
      googleReviewUrl: null,
      error: { code: 'unknown', message: "That didn't go through. Try again." },
    });
    mockSendComment.mockResolvedValueOnce({ googleReviewUrl: LINK, error: null });
    await card();
    await fireEvent.press(screen.getByTestId('gf-stars-2'));
    await fireEvent.changeText(screen.getByTestId('gf-comment'), 'Dark');
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(await screen.findByText("That didn't go through. Try again.")).toBeTruthy();
    expect(screen.getByTestId('gf-stars-2').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('gf-comment').props.value).toBe('Dark');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockSendComment).toHaveBeenLastCalledWith('m1', 2, 'Dark');
    expect(await screen.findByTestId('gf-google')).toBeTruthy();
  });

  it('a refusal that ends the question has no Try again; Close hands it back', async () => {
    mockSubmit.mockResolvedValue({ googleReviewUrl: null, error: { message: 'already_answered' } });
    const onDone = await card();
    await fireEvent.press(screen.getByTestId('gf-stars-5'));
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(await screen.findByText("You've already answered for this game.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onDone).toHaveBeenCalledWith('gone');
  });

  it('a comment the server finds too long can be shortened and sent again', async () => {
    mockSubmit.mockResolvedValueOnce({ googleReviewUrl: null, error: { message: 'comment_too_long' } });
    await card();
    await fireEvent.press(screen.getByTestId('gf-stars-3'));
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(await screen.findByText('Your comment is too long. Shorten it and send.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('N3b: flagged text is refused with Community\'s line, nothing is saved, and it can be edited and sent again', async () => {
    mockSendComment.mockResolvedValueOnce({
      googleReviewUrl: null,
      error: { code: 'text_flagged', message: "This comment can't be published: it looks like harassment" },
    });
    mockSendComment.mockResolvedValueOnce({ googleReviewUrl: null, error: null });
    await card();
    await fireEvent.press(screen.getByTestId('gf-stars-1'));
    await fireEvent.changeText(screen.getByTestId('gf-comment'), 'Rude words');
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(await screen.findByText("This comment can't be published: it looks like harassment")).toBeTruthy();
    expect(screen.queryByText('Thanks for rating the game')).toBeNull();
    expect(screen.getByTestId('gf-comment').props.value).toBe('Rude words');
    await fireEvent.changeText(screen.getByTestId('gf-comment'), 'Kind words');
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(mockSendComment).toHaveBeenLastCalledWith('m1', 1, 'Kind words');
    expect(await screen.findByText('Thanks for rating the game')).toBeTruthy();
  });

  it("N3b: the check isn't available: Community's line and Try again", async () => {
    mockSendComment.mockResolvedValue({
      googleReviewUrl: null,
      error: { code: 'check_unavailable', message: "Couldn't post right now, try again." },
    });
    await card();
    await fireEvent.press(screen.getByTestId('gf-stars-3'));
    await fireEvent.changeText(screen.getByTestId('gf-comment'), 'Fine');
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(await screen.findByText("Couldn't post right now, try again.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('N3b: guidelines not agreed: the guidelines first, then the answer is sent', async () => {
    mockSendComment
      .mockResolvedValueOnce({ googleReviewUrl: null, error: { code: 'guidelines_required', message: 'Agree to the guidelines to post.' } })
      .mockResolvedValueOnce({ googleReviewUrl: null, error: null });
    mockRequestGuidelines.mockResolvedValue(true);
    await card();
    await fireEvent.press(screen.getByTestId('gf-stars-5'));
    await fireEvent.changeText(screen.getByTestId('gf-comment'), 'Great');
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(await screen.findByText('Thanks for rating the game')).toBeTruthy();
    expect(mockRequestGuidelines).toHaveBeenCalledTimes(1);
    expect(mockSendComment).toHaveBeenCalledTimes(2);
  });

  it('N3b: leaving the guidelines sends nothing and keeps the answer', async () => {
    mockSendComment.mockResolvedValue({
      googleReviewUrl: null,
      error: { code: 'guidelines_required', message: 'Agree to the guidelines to post.' },
    });
    mockRequestGuidelines.mockResolvedValue(false);
    await card();
    await fireEvent.press(screen.getByTestId('gf-stars-4'));
    await fireEvent.changeText(screen.getByTestId('gf-comment'), 'Good');
    await fireEvent.press(screen.getByTestId('gf-send'));
    await waitFor(() => expect(mockRequestGuidelines).toHaveBeenCalled());
    expect(mockSendComment).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Thanks for rating the game')).toBeNull();
    expect(screen.getByTestId('gf-comment').props.value).toBe('Good');
    expect(screen.getByTestId('gf-send').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('N3b: an under-18 is told their review shows without their name (the server decides)', async () => {
    mockShowsName.mockResolvedValue(false);
    await card();
    expect(await screen.findByText('May show on the venue page without your name.')).toBeTruthy();
    expect(screen.queryByText('May show on the venue page with your first name.')).toBeNull();
  });

  it('N3b: until the server answers, the line says "with your first name"', async () => {
    mockShowsName.mockResolvedValue(null);
    await card();
    await waitFor(() => expect(mockShowsName).toHaveBeenCalled());
    expect(screen.getByText('May show on the venue page with your first name.')).toBeTruthy();
  });

  it('Not now: not asked again about this game', async () => {
    mockDismiss.mockResolvedValue({ error: null });
    const onDone = await card();
    await fireEvent.press(screen.getByTestId('gf-not-now'));
    expect(mockDismiss).toHaveBeenCalledWith('m1');
    expect(onDone).toHaveBeenCalledWith('dismissed');
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it('a failed Not now says so and Try again tries it again', async () => {
    mockDismiss.mockResolvedValueOnce({ error: { message: 'boom' } }).mockResolvedValueOnce({ error: null });
    const onDone = await card();
    await fireEvent.press(screen.getByTestId('gf-not-now'));
    expect(await screen.findByText("That didn't go through. Try again.")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onDone).toHaveBeenCalledWith('dismissed');
  });

  it("bare under a title that already asks: the venue's name, no card", async () => {
    await card(jest.fn(), false);
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    expect(flatStyle(screen.getByTestId('gf')).borderRadius).toBeUndefined();
    expect(screen.getByRole('header', { name: VENUE })).toBeTruthy();
    expectNotCut(VENUE);
  });
});

describe('GameFeedbackCard opened from Home with stars chosen', () => {
  it('starts on those stars, so Send is ready', async () => {
    mockSubmit.mockResolvedValue({ googleReviewUrl: null, error: null });
    await show(
      <GameFeedbackCard matchId="m1" venueName={VENUE} onDone={jest.fn()} framed={false} initialStars={2} testID="gf" />,
      'light',
      1,
      1,
    );
    expect(screen.getByTestId('gf-stars-2').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(mockSubmit).toHaveBeenCalledWith('m1', 2, null);
  });
});

describe('GameFeedbackCard at every size', () => {
  it.each(CASES)('%s, %s: the venue is never cut and the buttons stack at large text', async (scheme, _l, slider, phone) => {
    await show(<GameFeedbackCard matchId="m1" venueName={VENUE} onDone={jest.fn()} testID="gf" />, scheme, slider, phone);
    expectNotCut(`How was the game at ${VENUE}?`);
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    const p = palette(scheme);
    expect(flatStyle(screen.getByTestId('gf')).backgroundColor).toBe(p.surface);
    const large = slider * phone >= 1.2;
    expect(flatStyle(screen.getByTestId('gf-actions')).flexDirection).toBe(large ? 'column' : 'row');
    for (const label of ['Send', 'Not now']) {
      expect(screen.getByText(label).props.numberOfLines ?? 1).toBe(1);
    }
  });

  it.each(CASES)('%s, %s: the thank-you and the Google pill', async (scheme, _l, slider, phone) => {
    mockSubmit.mockResolvedValue({ googleReviewUrl: LINK, error: null });
    await show(<GameFeedbackCard matchId="m1" venueName={VENUE} onDone={jest.fn()} testID="gf" />, scheme, slider, phone);
    await fireEvent.press(screen.getByTestId('gf-stars-1'));
    await fireEvent.press(screen.getByTestId('gf-send'));
    expect(await screen.findByTestId('gf-google')).toBeTruthy();
    expectNotCut('Thanks for rating the game');
  });

  describe("R5c: the store's rating pop-up (spec 05 section 17)", () => {
    async function answer(stars: number) {
      await fireEvent.press(screen.getByTestId(`gf-stars-${stars}`));
      await fireEvent.press(screen.getByTestId('gf-send'));
      await screen.findByText('Thanks for rating the game');
    }

    it.each([1, 3, 5])('asks the phone right after the answer, with 3 played games, whatever the stars: %i', async (stars) => {
      mockSubmit.mockResolvedValue({ googleReviewUrl: null, error: null });
      await card();
      expect(requestReview).not.toHaveBeenCalled();
      await answer(stars);
      await waitFor(() => expect(requestReview).toHaveBeenCalledTimes(1));
    });

    it('not with 2 played games', async () => {
      mockPlayed = 2;
      mockSubmit.mockResolvedValue({ googleReviewUrl: null, error: null });
      await card();
      await answer(5);
      await new Promise((r) => setImmediate(r));
      expect(requestReview).not.toHaveBeenCalled();
    });

    it('not before the answer: choosing stars, a failed send or Not now never asks', async () => {
      mockSubmit.mockResolvedValueOnce({ googleReviewUrl: null, error: { message: 'network down' } });
      mockDismiss.mockResolvedValue({ error: null });
      await card();
      await fireEvent.press(screen.getByTestId('gf-stars-5'));
      await fireEvent.press(screen.getByTestId('gf-send'));
      await screen.findByText('Try again');
      await new Promise((r) => setImmediate(r));
      expect(requestReview).not.toHaveBeenCalled();
    });

    it('Not now never asks', async () => {
      mockDismiss.mockResolvedValue({ error: null });
      const onDone = await card();
      await fireEvent.press(screen.getByTestId('gf-not-now'));
      expect(onDone).toHaveBeenCalledWith('dismissed');
      await new Promise((r) => setImmediate(r));
      expect(requestReview).not.toHaveBeenCalled();
    });

    it('not a second time the same day, from another game', async () => {
      mockSubmit.mockResolvedValue({ googleReviewUrl: null, error: null });
      await card();
      await answer(4);
      await waitFor(() => expect(requestReview).toHaveBeenCalledTimes(1));
      await screen.unmount();
      await show(<GameFeedbackCard matchId="m2" venueName={VENUE} onDone={jest.fn()} testID="gf" />, 'light', 1, 1);
      await answer(2);
      await new Promise((r) => setImmediate(r));
      expect(requestReview).toHaveBeenCalledTimes(1);
    });
  });
});
