// Notifications, laid out like SofaScore's inbox: Cyprus-day groups (Today,
// Last 7 days, Last 30 days, Earlier), each one rounded card of rows split by
// a thin divider. A row is a round disc (lib/notification-inbox.ts discFor),
// a one-line title (bold while unread, with a dot on the right), a two-line
// body and a short time. Tapping a row opens what it's about, as its push does.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, SectionList, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProfileSheetHost, useOpenPlayer, type OpenPlayer } from '@/components/friends/profile-sheet';
import { DISC_SIZE, NotificationDisc } from '@/components/notifications/notification-disc';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { acceptInvite, declineInvite, describeInviteError, inviteStatuses, type InviteStatus } from '@/lib/invites';
import { discFor, groupInbox, inboxTimeLabel, type DiscPlayer, type DiscTeam } from '@/lib/notification-inbox';
import {
  isVenueNotificationType,
  isVenuePlayerBookerType,
  markNotificationRead,
  type AppNotification,
} from '@/lib/notifications';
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

function inviteIdOf(notification: AppNotification) {
  const id = (notification.data as Record<string, unknown>).inviteId;
  return (notification.type === 'team_invite' || notification.type === 'booking_invite') && typeof id === 'string'
    ? id
    : null;
}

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
  if (
    notification.type === 'friend_request' ||
    notification.type === 'friend_accepted' ||
    notification.type === 'team_captain' ||
    notification.type === 'futty_games'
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
  }
  // Invites are answered with the buttons on the row, not by opening them.
}

const ANSWERED: Record<Exclude<InviteStatus, 'pending'>, string> = {
  accepted: 'Accepted',
  declined: 'Declined',
  cancelled: 'Cancelled',
  // S20A (b): the side filled or the game started; or he didn't pay in time.
  expired: 'Expired',
  lapsed: 'Lapsed',
};

/** Accept / Decline on a team or booking invite, or what was decided. */
function InviteActions({
  notification,
  status,
  onAnswered,
}: {
  notification: AppNotification;
  status: InviteStatus | undefined;
  onAnswered: (status: InviteStatus) => void;
}) {
  const styles = useStyles();
  const inviteId = inviteIdOf(notification);
  // Which button is working ('card' and 'cash' are the two ways to accept).
  // The ref stops a second tap landing before the re-render disables them.
  const [busy, setBusy] = useState<'accept' | 'card' | 'cash' | 'decline' | null>(null);
  const working = useRef(false);
  const [error, setError] = useState<string | null>(null);

  if (!inviteId || !status) return null;
  if (status !== 'pending') {
    return (
      <Text variant="callout" tone="inkMuted">
        {ANSWERED[status]}
      </Text>
    );
  }
  // S20A (b), section 1 (Panos, 27 November): where cash is allowed, he says how he pays.
  const cashOk = notification.type === 'booking_invite' && (notification.data as Record<string, unknown>).cashOk === true;

  async function answer(choice: 'accept' | 'decline', method?: 'card' | 'cash') {
    if (!inviteId || working.current) return;
    working.current = true;
    setBusy(method ?? choice);
    setError(null);
    const { error: answerError } =
      choice === 'accept'
        ? method
          ? await acceptInvite(inviteId, method)
          : await acceptInvite(inviteId)
        : await declineInvite(inviteId);
    working.current = false;
    setBusy(null);
    if (answerError) {
      setError(describeInviteError(answerError));
      return;
    }
    onAnswered(choice === 'accept' ? 'accepted' : 'declined');
    if (notification.read_at === null) await markNotificationRead(notification.id);
    // A game invite means paying your share next.
    const bookingId = (notification.data as Record<string, unknown>).bookingId;
    if (choice === 'accept' && notification.type === 'booking_invite' && typeof bookingId === 'string') {
      router.push({ pathname: '/booking-payment', params: { bookingId } });
    }
  }

  return (
    <View style={styles.inviteActions}>
      <View style={styles.inviteButtons}>
        {cashOk ? (
          <>
            <Button testID={`notifications-invite-card-${notification.id}`} label="Pay by card" loading={busy === 'card'} disabled={!!busy} onPress={() => answer('accept', 'card')} />
            <Button testID={`notifications-invite-cash-${notification.id}`} label="Pay in cash" variant="secondary" loading={busy === 'cash'} disabled={!!busy} onPress={() => answer('accept', 'cash')} />
          </>
        ) : (
          <Button testID={`notifications-invite-accept-${notification.id}`} label="Accept" loading={busy === 'accept'} disabled={!!busy} onPress={() => answer('accept')} />
        )}
        <Button
          testID={`notifications-invite-decline-${notification.id}`}
          label="Decline"
          variant="secondary"
          loading={busy === 'decline'}
          disabled={!!busy}
          onPress={() => answer('decline')}
        />
      </View>
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const kebab = (title: string) => title.toLowerCase().replace(/\s+/g, '-');

function NotificationRow({
  notification,
  first,
  last,
  players,
  teams,
  discsLoading,
  inviteStatus,
  onOpened,
  onInviteAnswered,
}: {
  notification: AppNotification;
  /** First and last in its group: the card's rounded corners. */
  first: boolean;
  last: boolean;
  players: Record<string, DiscPlayer>;
  teams: Record<string, DiscTeam>;
  discsLoading: boolean;
  inviteStatus: InviteStatus | undefined;
  onOpened: () => void;
  onInviteAnswered: (status: InviteStatus) => void;
}) {
  const styles = useStyles();
  const unread = !notification.read_at;
  const openPlayer = useOpenPlayer();

  async function press() {
    if (unread) await markNotificationRead(notification.id);
    onOpened();
    await openNotification(notification, openPlayer);
  }

  return (
    <View testID={`notifications-row-${notification.id}`} style={[styles.row, first && styles.rowFirst, last && styles.rowLast]}>
      <View style={styles.rowTop}>
        <NotificationDisc
          id={notification.id}
          disc={discFor(notification)}
          players={players}
          teams={teams}
          loading={discsLoading}
        />
        <Pressable
          testID={`notifications-row-open-${notification.id}`}
          accessibilityRole="button"
          accessibilityLabel={`${unread ? 'Unread. ' : ''}${notification.title}. ${notification.body}`}
          onPress={press}
          style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
          <View style={styles.rowBody}>
            <Text variant={unread ? 'headline' : 'body'} numberOfLines={1}>
              {notification.title}
            </Text>
            <Text variant="callout" tone="inkMuted" numberOfLines={2}>
              {notification.body}
            </Text>
            <Text variant="caption" tone="info" tabular>
              {inboxTimeLabel(notification.created_at)}
            </Text>
          </View>
          {unread ? <View testID="notification-unread-dot" style={styles.unreadDot} /> : null}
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
          <View style={styles.rowBody}>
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
  const notifications = useNotifications();
  const [invites, setInvites] = useState<Map<string, InviteStatus>>(new Map());
  const [refreshing, setRefreshing] = useState(false);

  const list = notifications.status === 'ready' ? notifications.notifications : null;
  const discs = useNotificationDiscs(list);
  const sections = useMemo(() => (list ? groupInbox(list) : []), [list]);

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
        keyExtractor={(n) => n.id}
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
                message="Couldn’t load notifications."
                action={{ label: 'Try again', onPress: notifications.reload }}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={
          notifications.status === 'ready' ? (
            <EmptyState
              icon="bell.fill"
              message="No notifications yet"
              action={{ label: 'Open settings', onPress: () => router.push('/account/settings/notifications') }}
            />
          ) : null
        }
        renderSectionHeader={({ section }) => (
          <View testID={`notifications-section-${kebab(section.title)}`} style={styles.sectionHeader}>
            <SectionHeader title={section.title} />
          </View>
        )}
        ItemSeparatorComponent={InboxDivider}
        renderItem={({ item, index, section }) => (
          <NotificationRow
            notification={item}
            first={index === 0}
            last={index === section.data.length - 1}
            players={discs.players}
            teams={discs.teams}
            discsLoading={discs.loading}
            inviteStatus={invites.get(inviteIdOf(item) ?? '')}
            onOpened={notifications.reload}
            onInviteAnswered={(status) => {
              const id = inviteIdOf(item);
              if (id) setInvites((current) => new Map(current).set(id, status));
            }}
          />
        )}
      />
    </SafeAreaView>
  );
}

/** The thin line between two rows of a group, inset past the disc. */
function InboxDivider() {
  const styles = useStyles();
  return (
    <View style={styles.separator}>
      <View testID="notifications-divider" style={styles.divider} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
  banner: { paddingTop: space.lg },
  sectionHeader: { paddingTop: space.xl, paddingBottom: space.sm },
  row: { backgroundColor: colors.surface },
  rowFirst: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  rowLast: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingLeft: space.lg, paddingTop: space.md },
  rowMain: {
    flex: 1,
    minHeight: DISC_SIZE,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    paddingRight: space.lg,
    paddingBottom: space.md,
  },
  pressed: { backgroundColor: colors.canvas },
  rowBody: { flex: 1, gap: space.xs / 2 },
  actions: { paddingLeft: space.lg + DISC_SIZE + space.md, paddingRight: space.lg },
  inviteActions: { gap: space.sm, paddingBottom: space.md },
  inviteButtons: { flexDirection: 'row', gap: space.sm },
  unreadDot: {
    width: space.sm,
    height: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
    marginTop: space.sm - space.xs / 2,
  },
  separator: { backgroundColor: colors.surface },
  divider: { height: hairline, backgroundColor: colors.border, marginLeft: space.lg + DISC_SIZE + space.md },
  skeleton: { marginTop: space.xl, backgroundColor: colors.surface, borderRadius: radius.card, paddingVertical: space.sm },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
}));
