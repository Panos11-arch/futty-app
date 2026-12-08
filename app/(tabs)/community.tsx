// S7 (image 18): the Community tab. S2's header (title, bell, menu) stays on
// top; under it Search (R2: one field with suggestions, for all three tabs),
// Messages (S13's inbox), Friends (S20) and the tabs For you | Following |
// Find players, then the + button.
// S7b: while posts are on (the server's switch), For you's chips are All |
// My city | Your posts (the Following tab is the Following filter) and New
// post opens the composer. While they're off, all of this is as before.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Keyboard, View } from 'react-native';

import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { useSuggestionsOpen } from '@/components/booking/search-suggestions';
import { CommunityBand, type CommunityTab } from '@/components/community/community-band';
import { Fab } from '@/components/community/fab';
import { FeedList } from '@/components/community/feed-list';
import { FindPlayers } from '@/components/community/find-players';
import { NewSheet } from '@/components/community/new-sheet';
import { NewTeamSheet } from '@/components/community/new-team-sheet';
import { SearchLayer } from '@/components/community/search-layer';
import { Chip } from '@/components/ui/chip';
import { controlSize, space } from '@/constants/futty-theme';
import { FRIENDS_HREF } from '@/lib/friends';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { NEW_POST_HREF } from '@/lib/posts/links';
import { usePostsEnabled } from '@/lib/posts/use-posts';
import { useFollows } from '@/lib/use-follows';
import { useFriendRequestCount } from '@/lib/use-friends';
import { useUnreadMessages } from '@/lib/use-messages';

type ForYouView = 'all' | 'city' | 'mine';

function ForYou({ onCreatePost, postsOn }: { onCreatePost: () => void; postsOn: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [view, setView] = useState<ForYouView>('all');
  // Posts switched off while on My city: back to All.
  useEffect(() => {
    if (!postsOn && view === 'city') setView('all');
  }, [postsOn, view]);
  const chips = (
    <View style={styles.chips}>
      <Chip testID="community-chip-all" label={t('community.tab.all')} selected={view === 'all'} onPress={() => setView('all')} />
      {postsOn ? (
        <Chip testID="community-chip-my-city" label={t('community.tab.myCity')} selected={view === 'city'} onPress={() => setView('city')} />
      ) : null}
      <Chip
        testID="community-chip-your-posts"
        label={t('community.tab.yourPosts')}
        selected={view === 'mine'}
        onPress={() => setView('mine')}
      />
    </View>
  );
  const empty = { message: t('community.tab.noPosts'), action: { label: t('community.tab.createPost'), onPress: onCreatePost } };
  if (view === 'city') {
    return <FeedList key="city" scope="city" testID="community-feed-city" header={chips} empty={empty} />;
  }
  return view === 'all' ? (
    <FeedList key="all" scope="for_you" testID="community-feed-for-you" header={chips} empty={empty} />
  ) : (
    <FeedList key="mine" scope="mine" testID="community-feed-mine" header={chips} empty={empty} />
  );
}

/** Under the search field: the band's top padding, the 48-point field and a gap. */
const SUGGESTIONS_TOP = space.md + controlSize.input + space.sm;

/** The Community tab's content under S2's header. */
export function CommunityContent() {
  const styles = useStyles();
  const { t } = useTranslation();
  const [tab, setTab] = useState<CommunityTab>('for_you');
  // A tab, once opened, stays mounted (hidden with display:none) so coming
  // back doesn't load it again.
  const [opened, setOpened] = useState<Record<CommunityTab, boolean>>({
    for_you: true,
    following: false,
    find_players: false,
  });
  const [query, setQuery] = useState('');
  // What the full results answer: set by submitting, cleared with the field.
  const [submitted, setSubmitted] = useState('');
  const { open: suggesting, show: suggest, hide: hideSuggestions } = useSuggestionsOpen();
  const [height, setHeight] = useState(0);
  const [newOpen, setNewOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const unread = useUnreadMessages();
  const requests = useFriendRequestCount();
  const follows = useFollows();
  const postsOn = usePostsEnabled();

  // Leaving the tab closes the suggestions and the keyboard.
  useFocusEffect(
    useCallback(
      () => () => {
        Keyboard.dismiss();
        hideSuggestions();
      },
      // Both are the same every time.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    ),
  );

  function select(next: CommunityTab) {
    hideSuggestions();
    setOpened((o) => ({ ...o, [next]: true }));
    setTab(next);
  }

  function type(text: string) {
    setQuery(text);
    if (text.trim() === '') {
      setSubmitted('');
      hideSuggestions();
    } else {
      suggest();
    }
  }

  function search() {
    setSubmitted(query.trim());
    select('find_players');
  }

  // Posts on: the composer. Off: a squad post, made from a booking (S7).
  const createPost = () => router.push(postsOn ? NEW_POST_HREF : '/my-bookings');

  return (
    <View style={styles.flex} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <CommunityBand
        tab={tab}
        onTab={select}
        query={query}
        onQuery={type}
        onSubmit={search}
        onFocus={suggest}
        onMessages={() => router.push('/messages')}
        unread={unread}
        onFriends={() => router.push(FRIENDS_HREF)}
        requests={requests}
      />
      <View style={styles.flex}>
        <View style={tab === 'for_you' ? styles.flex : styles.hidden}>
          <ForYou onCreatePost={createPost} postsOn={postsOn} />
        </View>
        {opened.following ? (
          <View style={tab === 'following' ? styles.flex : styles.hidden}>
            <FeedList
              scope="following"
              testID="community-feed-following"
              empty={{
                message: t('community.tab.noPosts'),
                action: { label: t('community.tab.findPlayers'), onPress: () => select('find_players') },
              }}
            />
          </View>
        ) : null}
        {opened.find_players ? (
          <View style={tab === 'find_players' ? styles.flex : styles.hidden}>
            <FindPlayers follows={follows} query={submitted} onCreateTeam={() => setTeamOpen(true)} />
          </View>
        ) : null}
        <Fab accessibilityLabel={t('community.tab.create')} onPress={() => setNewOpen(true)} />
      </View>
      <SearchLayer query={query} open={suggesting} top={SUGGESTIONS_TOP} height={height} onClose={hideSuggestions} />
      <NewSheet
        visible={newOpen}
        onClose={() => setNewOpen(false)}
        onNewTeam={() => setTeamOpen(true)}
        postsOn={postsOn}
      />
      <NewTeamSheet visible={teamOpen} onClose={() => setTeamOpen(false)} />
    </View>
  );
}

/** The Community tab (S2, spec 15 section 0.5). The header comes from the tab layout. */
export default function CommunityScreen() {
  const styles = useStyles();
  return (
    <View testID="community-screen" style={styles.screen}>
      {/* S22: every player in the feed and the lists opens one profile sheet. */}
      <ProfileSheetHost>
        <CommunityContent />
      </ProfileSheetHost>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  hidden: { display: 'none' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
