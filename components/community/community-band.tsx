// S7 (Futty Redesign 2, 05 Community): under the tab header, the search
// field, Messages (S13's inbox, with the unread count) and Friends (S20, with
// the requests waiting), then For you | Following | Find players. The field
// is the one search on all three tabs (R2).
import { View } from 'react-native';

import { UnreadBadge, unreadLabel } from '@/components/messages/unread-badge';
import { IconButton } from '@/components/ui/icon-button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { i18n, useTranslation } from '@/lib/i18n';
import { searchInputProps } from '@/lib/keyboard';
import { makeStyles } from '@/lib/theme';

export type CommunityTab = 'for_you' | 'following' | 'find_players';

/** The three tabs, in the app's language now (a getter: never frozen at import). */
export const COMMUNITY_TABS: { value: CommunityTab; readonly label: string; testID: string }[] = [
  {
    value: 'for_you',
    get label() {
      return i18n.t('community.band.forYou');
    },
    testID: 'community-tab-for-you',
  },
  {
    value: 'following',
    get label() {
      return i18n.t('community.band.following');
    },
    testID: 'community-tab-following',
  },
  {
    value: 'find_players',
    get label() {
      return i18n.t('community.band.findPlayers');
    },
    testID: 'community-tab-find-players',
  },
];

export function CommunityBand({
  tab,
  onTab,
  query,
  onQuery,
  onSubmit,
  onFocus,
  onMessages,
  unread,
  onFriends,
  requests,
}: {
  tab: CommunityTab;
  onTab: (tab: CommunityTab) => void;
  query: string;
  onQuery: (text: string) => void;
  onSubmit: () => void;
  onFocus: () => void;
  onMessages: () => void;
  unread: number;
  /** S20: Friends, and the friend requests waiting for me. */
  onFriends: () => void;
  requests: number;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const unreadText = unreadLabel(unread);

  return (
    <View testID="community-band" style={styles.band}>
      <View style={styles.top}>
        <View testID="community-search" style={styles.search}>
          <TextField
            testID="community-search-input"
            variant="search"
            label={t('community.band.search')}
            value={query}
            onChangeText={onQuery}
            onFocus={onFocus}
            placeholder={t('community.band.searchPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            {...searchInputProps}
            onSubmitEditing={() => {
              searchInputProps.onSubmitEditing();
              onSubmit();
            }}
          />
        </View>
        <View>
          <IconButton
            testID="community-messages"
            icon="bubble.left"
            variant="night"
            accessibilityLabel={unreadText ? t('community.band.messagesUnread', { unread: unreadText }) : t('community.band.messages')}
            onPress={onMessages}
          />
          <View style={styles.badge} pointerEvents="none">
            <UnreadBadge count={unread} testID="community-messages-badge" />
          </View>
        </View>
        <View>
          <IconButton
            testID="community-friends"
            icon="person.2.fill"
            variant="night"
            accessibilityLabel={requests > 0 ? t('community.band.friendsRequests', { count: requests }) : t('community.band.friends')}
            onPress={onFriends}
          />
          <View style={styles.badge} pointerEvents="none">
            <UnreadBadge count={requests} testID="community-friends-badge" />
          </View>
        </View>
      </View>
      <SegmentedControl accessibilityLabel={t('community.band.tabs')} options={COMMUNITY_TABS} value={tab} onChange={onTab} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  band: {
    backgroundColor: colors.canvas,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.sm,
    gap: space.md,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  search: { flex: 1 },
  badge: { position: 'absolute', top: -space.xs, right: -space.xs },
}));
