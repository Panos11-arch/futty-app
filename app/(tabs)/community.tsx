// S7 (image 18): the Community tab. S2's header (title, bell, menu) stays on
// top; under it the dark band with Search, Messages (S13's inbox), Friends
// (S20) and the tabs For you | Following | Find players, then the + button.
// S7b: while posts are on (the server's switch), For you's chips are All |
// My city | Your posts (the Following tab is the Following filter) and New
// post opens the composer. While they're off, all of this is as before.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { CommunityBand, type CommunityTab } from '@/components/community/community-band';
import { Fab } from '@/components/community/fab';
import { FeedList } from '@/components/community/feed-list';
import { FindPlayers } from '@/components/community/find-players';
import { NewSheet } from '@/components/community/new-sheet';
import { NewTeamSheet } from '@/components/community/new-team-sheet';
import { Chip } from '@/components/ui/chip';
import { space } from '@/constants/futty-theme';
import { FRIENDS_HREF } from '@/lib/friends';
import { makeStyles } from '@/lib/theme';
import { NEW_POST_HREF } from '@/lib/posts/links';
import { usePostsEnabled } from '@/lib/posts/use-posts';
import { useFollows } from '@/lib/use-follows';
import { useFriendRequestCount } from '@/lib/use-friends';
import { useUnreadMessages } from '@/lib/use-messages';

type ForYouView = 'all' | 'city' | 'mine';

function ForYou({ onCreatePost, postsOn }: { onCreatePost: () => void; postsOn: boolean }) {
  const styles = useStyles();
  const [view, setView] = useState<ForYouView>('all');
  // Posts switched off while on My city: back to All.
  useEffect(() => {
    if (!postsOn && view === 'city') setView('all');
  }, [postsOn, view]);
  const chips = (
    <View style={styles.chips}>
      <Chip testID="community-chip-all" label="All" selected={view === 'all'} onPress={() => setView('all')} />
      {postsOn ? (
        <Chip testID="community-chip-my-city" label="My city" selected={view === 'city'} onPress={() => setView('city')} />
      ) : null}
      <Chip
        testID="community-chip-your-posts"
        label="Your posts"
        selected={view === 'mine'}
        onPress={() => setView('mine')}
      />
    </View>
  );
  const empty = { message: 'No posts yet.', action: { label: 'Create post', onPress: onCreatePost } };
  if (view === 'city') {
    return <FeedList key="city" scope="city" testID="community-feed-city" header={chips} empty={empty} />;
  }
  return view === 'all' ? (
    <FeedList key="all" scope="for_you" testID="community-feed-for-you" header={chips} empty={empty} />
  ) : (
    <FeedList key="mine" scope="mine" testID="community-feed-mine" header={chips} empty={empty} />
  );
}

/** The Community tab's content under S2's header. */
export function CommunityContent() {
  const styles = useStyles();
  const [tab, setTab] = useState<CommunityTab>('for_you');
  // A tab, once opened, stays mounted (hidden with display:none) so coming
  // back doesn't load it again.
  const [opened, setOpened] = useState<Record<CommunityTab, boolean>>({
    for_you: true,
    following: false,
    find_players: false,
  });
  const [focusKey, setFocusKey] = useState(0);
  const [newOpen, setNewOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const unread = useUnreadMessages();
  const requests = useFriendRequestCount();
  const follows = useFollows();
  const postsOn = usePostsEnabled();

  function select(next: CommunityTab) {
    setOpened((o) => ({ ...o, [next]: true }));
    setTab(next);
  }

  function search() {
    select('find_players');
    setFocusKey((k) => k + 1);
  }

  // Posts on: the composer. Off: a squad post, made from a booking (S7).
  const createPost = () => router.push(postsOn ? NEW_POST_HREF : '/my-bookings');

  return (
    <View style={styles.flex}>
      <CommunityBand
        tab={tab}
        onTab={select}
        onSearch={search}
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
              empty={{ message: 'No posts yet.', action: { label: 'Find players', onPress: () => select('find_players') } }}
            />
          </View>
        ) : null}
        {opened.find_players ? (
          <View style={tab === 'find_players' ? styles.flex : styles.hidden}>
            <FindPlayers follows={follows} focusKey={focusKey} onCreateTeam={() => setTeamOpen(true)} />
          </View>
        ) : null}
        <Fab accessibilityLabel="Create a post or team" onPress={() => setNewOpen(true)} />
      </View>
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
