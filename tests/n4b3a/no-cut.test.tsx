// Community: names and subtitles wrap instead of being cut. A card's name
// and the line under it, a squad post's chips and a suggestion's name and
// "in common" line have no line limit and no "…", in English and Greek,
// light and dark, at 100% and 200% (slider and phone). The last two words of
// a short name stay together (keepLastWords), so no word is left alone on a
// line. testIDs and VoiceOver words are unchanged.
import '../community/mocks';

import { act, screen } from '@testing-library/react-native';

import { MatchResultCard } from '@/components/community/match-result-card';
import { PostCard } from '@/components/community/post-card';
import { SquadPostCard } from '@/components/community/squad-post-card';
import { SuggestionCard } from '@/components/community/suggestion-card';
import type { PostFeedItem } from '@/lib/community';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

import { follows, post, result, suggestion } from '../community/fixtures';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/posts/photos', () => ({ signedPhotoUrls: async () => [] }));
jest.mock('@/lib/match/page-api', () => ({ getMatchPage: () => new Promise(() => {}) }));
jest.mock('@/lib/use-friends', () => ({
  useProfileCard: () => ({ state: { status: 'loading' }, reload: jest.fn(), setCard: jest.fn() }),
}));

const LONG = 'Konstantinos Christodoulou Papadopoulos';
const LONG_VENUE = 'Nicosia Municipal Football Ground North Pitches';

function userPost(over: Partial<PostFeedItem> = {}): PostFeedItem {
  return {
    kind: 'post',
    item_id: 'up1',
    sort_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    actor_kind: 'player',
    actor_id: 'u-k',
    actor_name: LONG,
    mine: false,
    post_body: 'Hi',
    post_audience: 'followers',
    photo_count: 0,
    shared_match_id: null,
    like_count: 0,
    comment_count: 0,
    liked: false,
    ...over,
  } as PostFeedItem;
}

afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe.each(['en', 'el'] as const)('%s', (language) => {
  beforeEach(async () => {
    await act(() => i18n.changeLanguage(language));
  });

  describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
    const showIt = (ui: React.ReactElement) => show(ui, scheme, slider, phoneScale);

    it('a player’s post: the name and the line under it wrap', async () => {
      const view = await showIt(<PostCard item={userPost()} />);
      expectNotCut(LONG);
      const subtitle = language === 'el' ? 'Ακόλουθοι · 5 λ' : 'Followers · 5 min';
      expectNotCut(subtitle);
      // VoiceOver still reads the whole name and the line.
      expect(screen.getByTestId('feed-actor-up1').props.accessibilityLabel).toBe(`${LONG}, ${subtitle}`);
      await view.unmount();
    });

    it('a result: the team’s name and "Match result" line wrap', async () => {
      const view = await showIt(<MatchResultCard item={result({ actor_name: LONG })} />);
      expectNotCut(LONG);
      expectNotCut(language === 'el' ? 'Αποτέλεσμα αγώνα · 2 ώ' : 'Match result · 2 h');
      await view.unmount();
    });

    it('a squad post: the name, the line under it and every chip wrap', async () => {
      const view = await showIt(<SquadPostCard item={post({ actor_name: LONG, venue_name: LONG_VENUE })} />);
      expectNotCut(LONG);
      expectNotCut(language === 'el' ? 'Ψάχνει παίκτες · 4 ώ' : 'Looking for players · 4 h');
      expectNotCut(LONG_VENUE);
      expectNotCut(language === 'el' ? '2 θέσεις' : '2 spots');
      expect(screen.getByTestId('feed-post-place-p1')).toBeTruthy();
      await view.unmount();
    });

    it('a suggestion: the name and the "in common" line wrap', async () => {
      const view = await showIt(
        <SuggestionCard suggestion={suggestion({ full_name: LONG })} follows={follows()} onDismiss={jest.fn()} />,
      );
      expectNotCut(LONG);
      expectNotCut(language === 'el' ? '3 κοινοί αγώνες' : '3 matches in common');
      expect(screen.getByTestId('suggestion-open-u-nikos').props.accessibilityLabel).toBe(
        `${LONG}, ${language === 'el' ? '3 κοινοί αγώνες' : '3 matches in common'}`,
      );
      await view.unmount();
    });
  });

  it('a short name keeps its last two words together, so neither is alone on a line', async () => {
    const view = await show(<PostCard item={userPost({ actor_name: 'Bo Day' })} />, 'light', 2, 1);
    expect(screen.getByText('Bo Day')).toBeTruthy();
    expectNotCut('Bo Day');
    // VoiceOver reads the name as it is.
    expect(screen.getByTestId('feed-actor-up1').props.accessibilityLabel).toMatch(/^Bo Day, /);
    await view.unmount();

    const card = await show(
      <SuggestionCard suggestion={suggestion({ full_name: 'Bo Day' })} follows={follows()} onDismiss={jest.fn()} />,
      'dark',
      1,
      2,
    );
    expect(screen.getByText('Bo Day')).toBeTruthy();
    expectNotCut('Bo Day');
    await card.unmount();
  });
});
