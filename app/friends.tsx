// S20: Community → Friends. Friend requests to me first (Accept / Decline),
// then my friends (Message), one pill per person (R3). A row opens
// the player's sheet (components/friends/profile-sheet.tsx). Empty: one line,
// Scan a card and Invite friends (my invite link). Everything comes from the
// server (my_friends).
//
// Not listed in app/_layout.tsx: like check-in.tsx, the route works on its
// own (shared files change only in S1, S2 and S16).
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, SectionList, View } from 'react-native';

import { FriendRow as FriendPill, FriendsSkeleton } from '@/components/friends/friend-row';
import { ProfileSheet } from '@/components/friends/profile-sheet';
import { SectionPill } from '@/components/section-pill';
import { Banner, Button, EmptyState, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { SCAN_HREF, type FriendRow } from '@/lib/friends';
import { haptic } from '@/lib/haptics';
import { t as word, useTranslation } from '@/lib/i18n';
import { shareFuttyInvite } from '@/lib/invite-links';
import { chatHref, describeMessageError, openFriendConversation } from '@/lib/messages';
import { makeStyles, useTheme } from '@/lib/theme';
import { useFriends } from '@/lib/use-friends';

type Section = { key: 'requests' | 'friends'; title: string; data: FriendRow[] };

export function friendSections(rows: FriendRow[]): Section[] {
  const requests = rows.filter((r) => r.kind === 'request');
  const friends = rows.filter((r) => r.kind === 'friend');
  return [
    { key: 'requests' as const, title: word('friends.sections.requests'), data: requests },
    { key: 'friends' as const, title: word('friends.sections.friends'), data: friends },
  ].filter((s) => s.data.length > 0);
}

export default function FriendsScreen() {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const { t } = useTranslation();
  const friends = useFriends();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Community polish: shares my futty.app/i link (my_invite_link, S20A), as
  // Invite does for a contact; opening it sends me a friend request.
  async function inviteFriends() {
    if (inviting) return;
    haptic.tap();
    setInviting(true);
    setInviteError(null);
    const { error } = await shareFuttyInvite();
    setInviting(false);
    setInviteError(error);
  }

  async function accept(row: FriendRow) {
    if (busy) return;
    setBusy(`accept:${row.profile_id}`);
    setProblem(null);
    const { error } = await friends.accept(row);
    setBusy(null);
    if (error) setProblem({ id: row.profile_id, text: error });
    else haptic.success();
  }

  async function decline(row: FriendRow) {
    if (busy) return;
    setBusy(`decline:${row.profile_id}`);
    setProblem(null);
    const error = await friends.decline(row);
    setBusy(null);
    if (error) setProblem({ id: row.profile_id, text: error });
  }

  async function message(row: FriendRow) {
    if (busy) return;
    setBusy(`message:${row.profile_id}`);
    setProblem(null);
    const { conversationId, error } = await openFriendConversation(row.profile_id);
    setBusy(null);
    if (error || !conversationId) setProblem({ id: row.profile_id, text: describeMessageError(error) });
    else router.push(chatHref(conversationId));
  }

  function renderRow(row: FriendRow) {
    return (
      <FriendPill
        row={row}
        busy={(['accept', 'decline', 'message'] as const).find((what) => busy === `${what}:${row.profile_id}`)}
        problem={problem?.id === row.profile_id ? problem.text : null}
        onOpen={() => setOpen(row.profile_id)}
        onAccept={() => void accept(row)}
        onDecline={() => void decline(row)}
        onMessage={() => void message(row)}
      />
    );
  }

  const { state } = friends;
  return (
    <View style={styles.screen} testID="friends-screen">
      <Stack.Screen
        options={{
          title: t('friends.sections.friends'),
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      {state.status === 'loading' ? (
        <View style={styles.padded}>
          <FriendsSkeleton />
        </View>
      ) : null}
      {state.status === 'error' ? (
        <View style={styles.padded}>
          <Banner tone="danger" message={state.message} action={{ label: t('profile.tryAgain'), onPress: () => void friends.reload() }} />
        </View>
      ) : null}
      {state.status === 'ready' ? (
        <SectionList
          testID="friends-list"
          sections={friendSections(state.rows)}
          keyExtractor={(row) => `${row.kind}:${row.profile_id}`}
          renderItem={({ item }) => renderRow(item)}
          renderSectionHeader={({ section }) => (
            <View style={styles.header}>
              {/* The first section is the filled one. */}
              <SectionPill
                testID={`friends-section-${section.key}`}
                title={t('friends.sections.count', { title: section.title, n: section.data.length })}
                filled={section.key === friendSections(state.rows)[0].key}
              />
            </View>
          )}
          ItemSeparatorComponent={() => <View style={styles.gap} />}
          stickySectionHeadersEnabled={false}
          refreshControl={<RefreshControl refreshing={friends.refreshing} onRefresh={() => void friends.refresh()} tintColor={colors.muted} />}
          contentContainerStyle={state.rows.length === 0 ? styles.emptyContent : styles.listContent}
          ListEmptyComponent={
            <View testID="friends-empty">
              <EmptyState icon="person.2.fill" message={t('friends.empty')} />
              {/* Community polish: Invite friends beside Scan a card (S20A's link). */}
              <View style={styles.emptyActions}>
                <View style={styles.flex}>
                  <Button testID="friends-scan" label={t('friends.scanCard')} variant="secondary" fullWidth onPress={() => router.push(SCAN_HREF)} />
                </View>
                <View style={styles.flex}>
                  <Button
                    testID="friends-invite"
                    label={t('community.invite.title')}
                    variant="secondary"
                    fullWidth
                    loading={inviting}
                    onPress={() => void inviteFriends()}
                  />
                </View>
              </View>
              {inviteError ? (
                <Text variant="callout" tone="danger" style={styles.center} accessibilityLiveRegion="polite">
                  {inviteError}
                </Text>
              ) : null}
            </View>
          }
        />
      ) : null}
      <ProfileSheet
        visible={open !== null}
        who={open ? { profileId: open } : null}
        onClose={() => setOpen(null)}
        onChanged={() => void friends.refresh()}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  padded: { padding: space.lg },
  listContent: { padding: space.lg, paddingBottom: space.xxl },
  emptyContent: { flexGrow: 1, justifyContent: 'center', padding: space.lg },
  emptyActions: { flexDirection: 'row', gap: space.md },
  flex: { flex: 1 },
  center: { textAlign: 'center', paddingTop: space.sm },
  header: { paddingTop: space.md, paddingBottom: space.sm },
  gap: { height: space.sm },
}));
