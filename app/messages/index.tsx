import { router, Stack } from 'expo-router';
import { FlatList, RefreshControl, View } from 'react-native';

import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { INBOX_AVATAR, InboxRow } from '@/components/messages/inbox-row';
import { Banner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { chatHref, FORMER_PLAYER, teamHref } from '@/lib/messages';
import { makeStyles, useTheme } from '@/lib/theme';
import { useInbox } from '@/lib/use-messages';

/**
 * S13: Messages. Every chat the player is in (captain and friend chats),
 * newest first, with unread counts. Opened from Account and Community.
 */
export default function InboxScreen() {
  return (
    <ProfileSheetHost>
      <InboxScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function InboxScreenContent() {
  const openPlayer = useOpenPlayer();
  const styles = useStyles();
  const { colors, type } = useTheme();
  const { t } = useTranslation();
  const inbox = useInbox();

  return (
    <View style={styles.screen} testID="messages-screen">
      <Stack.Screen
        options={{
          title: t('messages.title'),
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      {inbox.state.status === 'loading' ? (
        <View testID="messages-skeleton" style={styles.skeleton}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.skeletonRow}>
              <SkeletonBlock width={INBOX_AVATAR} height={INBOX_AVATAR} rounded="pill" />
              <View style={styles.flex}>
                <SkeletonText lines={2} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {inbox.state.status === 'error' ? (
        <View style={styles.padded}>
          <Banner tone="danger" message={inbox.state.message} action={{ label: t('profile.tryAgain'), onPress: inbox.retry }} />
        </View>
      ) : null}

      {inbox.state.status === 'ready' ? (
        <FlatList
          testID="messages-list"
          data={inbox.state.rows}
          keyExtractor={(row) => row.id}
          renderItem={({ item }) => (
            <InboxRow
              row={item}
              onOpen={() => router.push(chatHref(item.id))}
              onOpenProfile={
                item.other_profile_id && item.title !== FORMER_PLAYER
                  ? () => openPlayer(item.other_profile_id)
                  : item.other_team_id
                    ? () => router.push(teamHref(item.other_team_id as string))
                    : undefined
              }
              onOpenTeam={item.other_team_id ? () => router.push(teamHref(item.other_team_id as string)) : undefined}
            />
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          refreshControl={<RefreshControl refreshing={inbox.refreshing} onRefresh={inbox.refresh} tintColor={colors.muted} />}
          contentContainerStyle={inbox.state.rows.length === 0 ? styles.emptyContent : styles.listContent}
          ListEmptyComponent={
            <EmptyState
              icon="bubble.left.fill"
              message={t('messages.empty')}
              action={{ label: t('messages.openLeagues'), onPress: () => router.push('/leagues') }}
            />
          }
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  padded: { padding: space.lg },
  skeleton: { padding: space.lg, gap: space.sm },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.sm,
    paddingRight: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  listContent: { padding: space.lg },
  emptyContent: { flexGrow: 1, justifyContent: 'center', padding: space.lg },
  separator: { height: space.sm },
}));
