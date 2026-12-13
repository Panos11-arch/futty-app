// Notifications: Cyprus-day groups (Today, Last 7 days, Last 30 days,
// Earlier). A row is a round disc (lib/notification-inbox.ts discFor), a
// one-line title, a two-line body, the time and a green dot while unread.
// R3: 2 or more of one type in a day section are one card that opens in
// place. Tapping a row opens what it's about, as its push does.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, SectionList, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProfileSheetHost, useOpenPlayer, type OpenPlayer } from '@/components/friends/profile-sheet';
import { InviteActions, inviteIdOf } from '@/components/notifications/invite-actions';
import { DISC_SIZE, NotificationDisc } from '@/components/notifications/notification-disc';
import { NotificationGroup } from '@/components/notifications/notification-group';
import { UnreadDot } from '@/components/notifications/unread-dot';
import { SectionPill } from '@/components/section-pill';
import { Banner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { inviteStatuses, type InviteStatus } from '@/lib/invites';
import { discFor, groupByType, groupInbox, iconFor, inboxTimeLabel, type DiscPlayer, type DiscTeam, type InboxEntry } from '@/lib/notification-inbox';
import {
  isVenueNotificationType,
  isVenuePlayerBookerType,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
} from '@/lib/notifications';
import { notificationText } from '@/lib/notification-words';
import { POST_TYPES, routeForPushData } from '@/lib/push-tap';
import { supabase } from '@/lib/supabase';
import { useNotificationDiscs } from '@/lib/use-notification-discs';
import { useNotifications } from '@/lib/use-notifications';

/** B3 (Booking v2): opened where routeForPushData says. */
const BOOKING_V2_TYPES = new Set([
  'opposition_invite',
  'no_opponent',
  'no_opponent_reminder',
  'opposition_found',
  'opposition_left',
  'opposition_lapsed',
  // S20C: the offer's card, or Find me an opponent for the booking.
  'opponent_matched',
  'opponent_pay_now',
  'opponent_none_left',
  'opponent_search_resumed',
  'opponent_search_stopped',
]);

/** Spec 13 moving bookings (13 December): opened where routeForPushData says. */
const MOVE_TYPES = new Set<string>(['booking_moved', 'booking_move_pay_difference']);

/** S22 (b): post notifications that name who liked or commented. */
const ACTOR_POST_TYPES = new Set<string>(['post_liked', 'post_commented']);

/** Where tapping a notification goes, per the `data` payload each trigger in
 *  supabase/notifications.sql (and supabase/fixture-confirmed-notifications.sql)
 *  writes. */
async function openNotification(notification: AppNotification, openPlayer: OpenPlayer) {
  const data = notification.data as Record<string, unknown>;

  // A venue staff notice opens the venue dashboard, as its push does. Checked
  // before anything else: these carry a bookingId but aren't the staff's own.
  if (isVenueNotificationType(notification.type)) {
    router.push(routeForPushData({ ...data, type: notification.type }));
    return;
  }

  // P6e: the venue's offered player opens the booking, as its push does.
  if (isVenuePlayerBookerType(notification.type)) {
    router.push(routeForPushData({ ...data, type: notification.type }));
    return;
  }

  // S20: a friend request opens Friends; an accepted one, the friend chat.
  // S20A: becoming captain opens the team.
  // G5: Futty Games opens the hub, or that game's leaderboard.
  // Premium to play: Premium ended opens the plans.
  if (
    notification.type === 'friend_request' ||
    notification.type === 'friend_accepted' ||
    notification.type === 'team_captain' ||
    notification.type === 'futty_games' ||
    notification.type === 'premium_ended'
  ) {
    router.push(routeForPushData({ ...data, type: notification.type }));
    return;
  }

  // S22 (b): a like or a comment opens who did it in the profile sheet. The
  // server sends data.profileId only when the author may see them (PR 299);
  // without it the row opens the post below, never guessing an id.
  if (ACTOR_POST_TYPES.has(notification.type) && typeof data.profileId === 'string' && data.profileId) {
    openPlayer(data.profileId);
    return;
  }

  // S7b: a like, comment or hidden-for-review notice opens the post.
  if (POST_TYPES.has(notification.type) && typeof data.post_id === 'string') {
    router.push(routeForPushData({ ...data, type: notification.type }));
    return;
  }

  // A match notification (A2) opens the match screen, as its push does.
  if (typeof data.matchId === 'string') {
    router.push(routeForPushData(data));
    return;
  }

  if (notification.type === 'fixture_message' && typeof data.fixtureId === 'string') {
    router.push({ pathname: '/fixture-chat', params: { fixtureId: data.fixtureId } });
  } else if (notification.type === 'squad_post' && typeof data.postId === 'string') {
    // Both "someone joined your post" and "your post got matched" share this
    // notification type/payload shape — only the second should open Fixture
    // Confirmed (item 3), and only for a matched "need opposition" post
    // (a matched "need players" post has no second team to show), so check
    // the post's current state rather than trusting which trigger fired.
    if (data.postType === 'opposition') {
      const { data: post } = await supabase
        .from('squad_posts')
        .select('status')
        .eq('id', data.postId)
        .maybeSingle();
      if (post?.status === 'matched') {
        router.push({ pathname: '/fixture-confirmed', params: { kind: 'squad', id: data.postId } });
        return;
      }
    }
    router.push({
      pathname: '/squads',
      params: { view: data.postType === 'opposition' ? 'opposition' : 'players' },
    });
  } else if (notification.type === 'fixture_agreed' && typeof data.fixtureId === 'string') {
    router.push({ pathname: '/fixture-confirmed', params: { kind: 'league', id: data.fixtureId } });
  } else if (notification.type === 'booking_slot') {
    router.push('/book');
  } else if (notification.type === 'saved_search_match') {
    // A freed slot opens Book at that venue; a game asking for players, its post.
    router.push(routeForPushData({ ...data, type: notification.type }));
  } else if (BOOKING_V2_TYPES.has(notification.type)) {
    // B3 (Booking v2): an opposition invite opens side B's accept screen;
    // the rest open the booking, where the sides and the choice are. S20C:
    // an opponent offer opens its card, a search Find me an opponent.
    router.push(routeForPushData({ ...data, type: notification.type }));
  } else if (notification.type === 'booking_cancelled') {
    router.push('/my-bookings');
  } else if (notification.type === 'match_payment_due' && typeof data.bookingId === 'string') {
    router.push({ pathname: '/booking-payment', params: { bookingId: data.bookingId } });
  } else if (MOVE_TYPES.has(notification.type) && typeof data.bookingId === 'string') {
    // Spec 13 moving bookings: the booking (whose screen moves a calendar
    // event the player added), or the pay screen for the difference.
    router.push(routeForPushData({ ...data, type: notification.type }));
  }
  // Invites are answered with the buttons on the row, not by opening them.
}

const kebab = (words: string) => words.toLowerCase().replace(/[\s_]+/g, '-');

const entryKey = (entry: InboxEntry) => (entry.kind === 'single' ? entry.item.id : `group-${entry.type}`);

function NotificationRow({
  notification,
  players,
  teams,
  discsLoading,
  inviteStatus,
  onOpen,
  onInviteAnswered,
}: {
  notification: AppNotification;
  players: Record<string, DiscPlayer>;
  teams: Record<string, DiscTeam>;
  discsLoading: boolean;
  inviteStatus: InviteStatus | undefined;
  onOpen: () => void;
  onInviteAnswered: (status: InviteStatus) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const unread = !notification.read_at;
  // N4c-1a: built from its values in the app's language, or as stored.
  const text = notificationText(notification);

  return (
    <View testID={`notifications-row-${notification.id}`} style={styles.row}>
      <View style={styles.rowTop}>
        <NotificationDisc
          id={notification.id}
          disc={discFor(notification)}
          icon={iconFor(notification.type)}
          players={players}
          teams={teams}
          loading={discsLoading}
        />
        <Pressable
          testID={`notifications-row-open-${notification.id}`}
          accessibilityRole="button"
          accessibilityLabel={t(unread ? 'inbox.rowLabelUnread' : 'inbox.rowLabel', { title: text.title, body: text.body })}
          onPress={onOpen}
          style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
          <View style={styles.rowBody}>
            <View style={styles.titleLine}>
              <Text variant={unread ? 'headline' : 'body'} numberOfLines={1} style={styles.flex}>
                {text.title}
              </Text>
              <Text variant="caption" tone="muted" tabular>
                {inboxTimeLabel(notification.created_at)}
              </Text>
              {unread ? <UnreadDot /> : null}
            </View>
            <Text variant="callout" tone="inkMuted" numberOfLines={2}>
              {text.body}
            </Text>
          </View>
        </Pressable>
      </View>
      <View style={styles.actions}>
        <InviteActions notification={notification} status={inviteStatus} onAnswered={onInviteAnswered} />
      </View>
    </View>
  );
}

/** Rows in the shape of the list while it loads, so nothing jumps when it arrives. */
function InboxSkeleton() {
  const styles = useStyles();
  return (
    <View testID="notifications-skeleton" style={styles.skeleton}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.skeletonRow}>
          <View testID="notifications-skeleton-disc">
            <SkeletonBlock width={DISC_SIZE} height={DISC_SIZE} rounded="pill" />
          </View>
          <View style={styles.skeletonText}>
            <SkeletonText lines={2} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function NotificationsScreen() {
  return (
    <ProfileSheetHost>
      <NotificationsScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function NotificationsScreenContent() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, i18n } = useTranslation();
  const openPlayer = useOpenPlayer();
  const notifications = useNotifications();
  const [invites, setInvites] = useState<Map<string, InviteStatus>>(new Map());
  const [refreshing, setRefreshing] = useState(false);

  const list = notifications.status === 'ready' ? notifications.notifications : null;
  const discs = useNotificationDiscs(list);
  const sections = useMemo(
    () => (list ? groupInbox(list).map((section) => ({ id: section.id, title: section.title, data: groupByType(section.data) })) : []),
    // The titles are read in the app's language, so a switch regroups them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, i18n.language]
  );
  // Which groups are open, by section and type, so a reload leaves them open.
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());

  function toggleGroup(key: string) {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  async function open(notification: AppNotification) {
    if (!notification.read_at) await markNotificationRead(notification.id);
    void notifications.reload();
    await openNotification(notification, openPlayer);
  }

  /** Resolves to the error line, or null. */
  async function markRead(ids: string[]): Promise<string | null> {
    const { error } = await markAllNotificationsRead(ids);
    if (error) return t('inbox.markReadError');
    await notifications.reload();
    return null;
  }

  function inviteAnswered(notification: AppNotification, status: InviteStatus) {
    const id = inviteIdOf(notification);
    if (id) setInvites((current) => new Map(current).set(id, status));
  }

  useEffect(() => {
    if (!list) return;
    const ids = list.map(inviteIdOf).filter((id): id is string => id !== null);
    let active = true;
    inviteStatuses(ids).then((statuses) => {
      if (active) setInvites(statuses);
    });
    return () => {
      active = false;
    };
  }, [list]);

  useFocusEffect(
    useCallback(() => {
      notifications.reload();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  async function refresh() {
    setRefreshing(true);
    await notifications.reload();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <SectionList
        testID="notifications-list"
        sections={sections}
        keyExtractor={entryKey}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />}
        ListHeaderComponent={
          notifications.status === 'loading' ? (
            <InboxSkeleton />
          ) : notifications.status === 'error' ? (
            <View style={styles.banner}>
              <Banner
                tone="danger"
                message={t('inbox.loadError')}
                action={{ label: t('ui.tryAgain'), onPress: notifications.reload }}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={
          notifications.status === 'ready' ? (
            <EmptyState
              icon="bell.fill"
              message={t('inbox.empty')}
              action={{ label: t('inbox.openSettings'), onPress: () => router.push('/account/settings/notifications') }}
            />
          ) : null
        }
        renderSectionHeader={({ section }) => (
          <View testID={`notifications-section-${section.id}`} style={styles.sectionHeader}>
            <SectionPill title={section.title} filled={section.id === 'today'} />
          </View>
        )}
        ItemSeparatorComponent={Gap}
        renderItem={({ item: entry, section }) => {
          if (entry.kind === 'single') {
            return (
              <NotificationRow
                notification={entry.item}
                players={discs.players}
                teams={discs.teams}
                discsLoading={discs.loading}
                inviteStatus={invites.get(inviteIdOf(entry.item) ?? '')}
                onOpen={() => void open(entry.item)}
                onInviteAnswered={(status) => inviteAnswered(entry.item, status)}
              />
            );
          }
          const key = `${section.id}-${kebab(entry.type)}`;
          return (
            <NotificationGroup
              id={key}
              group={entry}
              open={openGroups.has(key)}
              onToggle={() => toggleGroup(key)}
              onOpen={(n) => void open(n)}
              onMarkRead={markRead}
              players={discs.players}
              teams={discs.teams}
              discsLoading={discs.loading}
              inviteStatusOf={(n) => invites.get(inviteIdOf(n) ?? '')}
              onInviteAnswered={inviteAnswered}
            />
          );
        }}
      />
    </SafeAreaView>
  );
}

/** The space between two cards of a section. */
function Gap() {
  return <View style={useStyles().gap} />;
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
  banner: { paddingTop: space.lg },
  sectionHeader: { paddingTop: space.lg, paddingBottom: space.sm },
  gap: { height: space.sm },
  row: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.md },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  rowMain: { flex: 1, minHeight: DISC_SIZE, justifyContent: 'center' },
  pressed: { opacity: 0.8 },
  rowBody: { gap: space.xs / 2 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  actions: { paddingLeft: DISC_SIZE + space.md },
  skeleton: { marginTop: space.xl, gap: space.sm },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
  },
  skeletonText: { flex: 1 },
}));
