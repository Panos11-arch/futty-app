// R3: 2 or more notifications of one type in one day section, as one card
// (Futty Redesign 2, 07 and 08). Closed, it shows the newest one; opened in
// place, each item opens what that notification opens today.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { hasInviteActions, InviteActions } from '@/components/notifications/invite-actions';
import { DISC_SIZE, NotificationDisc } from '@/components/notifications/notification-disc';
import { UnreadDot } from '@/components/notifications/unread-dot';
import { Button } from '@/components/ui/button';
import { ICON, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import type { InviteStatus } from '@/lib/invites';
import {
  discFor,
  groupLabel,
  groupLine,
  groupOpenLine,
  iconFor,
  inboxTimeLabel,
  type DiscPlayer,
  type DiscTeam,
  type InboxGroup,
} from '@/lib/notification-inbox';
import { notificationText } from '@/lib/notification-words';
import { notificationLabel, type AppNotification } from '@/lib/notifications';
import { makeStyles, useTheme } from '@/lib/theme';

export type NotificationGroupProps = {
  /** Its section and type, for the testIDs: "today-no-opponent". */
  id: string;
  group: InboxGroup;
  open: boolean;
  onToggle: () => void;
  /** Tapping an item: marks it read and opens what it's about. */
  onOpen: (notification: AppNotification) => void;
  /** Resolves to the error line, or null. */
  onMarkRead: (ids: string[]) => Promise<string | null>;
  players: Record<string, DiscPlayer>;
  teams: Record<string, DiscTeam>;
  discsLoading: boolean;
  inviteStatusOf: (notification: AppNotification) => InviteStatus | undefined;
  onInviteAnswered: (notification: AppNotification, status: InviteStatus) => void;
};

export function NotificationGroup({
  id,
  group,
  open,
  onToggle,
  onOpen,
  onMarkRead,
  players,
  teams,
  discsLoading,
  inviteStatusOf,
  onInviteAnswered,
}: NotificationGroupProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newest] = group.items;
  // N4c-1a: built from its values in the app's language, or as stored.
  const newestText = notificationText(newest);
  const count = group.items.length;
  const unread = group.unreadIds.length > 0;
  const icon = iconFor(group.type);
  const counts = { games: group.games, count };

  async function markAll() {
    if (marking) return;
    setMarking(true);
    setError(null);
    const problem = await onMarkRead(group.unreadIds);
    setMarking(false);
    setError(problem);
  }

  const toggle = (
    <Pressable
      testID={`notifications-group-toggle-${id}`}
      accessibilityRole="button"
      accessibilityLabel={t(open ? 'inbox.showLessLabel' : 'inbox.showAllLabel', { type: notificationLabel(group.type) })}
      accessibilityState={{ expanded: open }}
      hitSlop={slopTo44(controlSize.pill.sm)}
      onPress={onToggle}
      style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
      <Text variant="callout" style={styles.toggleText}>
        {open ? t('inbox.showLess') : t('inbox.showAll')}
      </Text>
      <IconSymbol name={open ? 'chevron.up' : 'chevron.down'} size={ICON.small} color={colors.selectedIcon} />
    </Pressable>
  );

  return (
    <View testID={`notifications-group-${id}`}>
      <View style={[styles.card, open && styles.cardOpen]}>
        <View style={styles.top}>
          <NotificationDisc
            id={newest.id}
            disc={discFor(newest)}
            icon={icon}
            count={count}
            players={players}
            teams={teams}
            loading={discsLoading}
          />
          <Pressable
            testID={`notifications-group-open-${id}`}
            accessibilityRole="button"
            accessibilityLabel={groupLabel(group)}
            accessibilityState={{ expanded: open }}
            onPress={onToggle}
            style={({ pressed }) => [styles.head, pressed && styles.pressed]}>
            <View style={styles.titleLine}>
              <Text variant={unread ? 'headline' : 'body'} numberOfLines={1} style={styles.shrink}>
                {newestText.title}
              </Text>
              <StatusPill label={`×${count}`} tone={icon.tone} size="sm" testID={`notifications-group-count-${id}`} />
              <View style={styles.flex} />
              <Text variant="caption" tone="muted" tabular>
                {inboxTimeLabel(newest.created_at)}
              </Text>
              {unread ? <UnreadDot /> : null}
            </View>
            <Text variant="callout" tone="inkMuted" numberOfLines={2}>
              {open ? groupOpenLine(counts) : newestText.body}
            </Text>
          </Pressable>
        </View>

        {open ? (
          <View style={styles.items}>
            {group.items.map((item) => (
              <GroupItem
                key={item.id}
                item={item}
                onOpen={() => onOpen(item)}
                players={players}
                teams={teams}
                discsLoading={discsLoading}
                inviteStatus={inviteStatusOf(item)}
                onInviteAnswered={(status) => onInviteAnswered(item, status)}
              />
            ))}
          </View>
        ) : null}
        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        {open ? (
          <View style={styles.footer}>
            {unread ? (
              <Button
                testID={`notifications-group-mark-read-${id}`}
                label={t('inbox.markAllRead')}
                variant="secondary"
                size="sm"
                loading={marking}
                onPress={() => void markAll()}
              />
            ) : (
              <View />
            )}
            {toggle}
          </View>
        ) : (
          <View style={[styles.footer, styles.footerClosed]}>
            <Text variant="callout" tone="muted" style={styles.shrink}>
              {groupLine(counts)}
            </Text>
            {toggle}
          </View>
        )}
      </View>
      {open ? null : (
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <View style={styles.edge} />
          <View style={[styles.edge, styles.edgeBack]} />
        </View>
      )}
    </View>
  );
}

/** One notification inside an opened group: its dot, body and time. */
function GroupItem({
  item,
  onOpen,
  players,
  teams,
  discsLoading,
  inviteStatus,
  onInviteAnswered,
}: {
  item: AppNotification;
  onOpen: () => void;
  players: Record<string, DiscPlayer>;
  teams: Record<string, DiscTeam>;
  discsLoading: boolean;
  inviteStatus: InviteStatus | undefined;
  onInviteAnswered: (status: InviteStatus) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const unread = !item.read_at;
  const disc = discFor(item);
  const text = notificationText(item);
  return (
    <View testID={`notifications-row-${item.id}`} style={styles.item}>
      <View style={styles.itemTop}>
        {/* The player or team this one is about, to open them; Futty's own have only the card's icon. */}
        {disc.kind === 'futty' ? null : (
          <NotificationDisc
            id={`item-${item.id}`}
            disc={disc}
            icon={iconFor(item.type)}
            players={players}
            teams={teams}
            loading={discsLoading}
          />
        )}
        <Pressable
          testID={`notifications-row-open-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={t(unread ? 'inbox.rowLabelUnread' : 'inbox.rowLabel', { title: text.title, body: text.body })}
          onPress={onOpen}
          style={({ pressed }) => [styles.itemMain, pressed && styles.pressed]}>
          {unread ? (
            <View style={styles.itemDot}>
              <UnreadDot />
            </View>
          ) : null}
          <Text variant="callout" style={styles.flex}>
            {text.body}
          </Text>
          <Text variant="caption" tone="muted" tabular>
            {inboxTimeLabel(item.created_at)}
          </Text>
        </Pressable>
      </View>
      {hasInviteActions(item) ? (
        <InviteActions notification={item} status={inviteStatus} onAnswered={onInviteAnswered} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // The border is always there, so opening moves nothing.
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.surface,
    padding: space.md - 2,
    gap: space.md,
  },
  cardOpen: { borderColor: colors.selectedFill },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  head: { flex: 1, minHeight: DISC_SIZE, justifyContent: 'center', gap: space.xs / 2 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  shrink: { flexShrink: 1 },
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  items: { gap: space.sm },
  item: { backgroundColor: colors.fill, borderRadius: radius.card, paddingHorizontal: space.md, paddingVertical: space.xs },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  itemMain: { flex: 1, minHeight: DISC_SIZE, flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.sm },
  itemDot: { paddingTop: space.sm - space.xs / 2 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  footerClosed: { paddingLeft: DISC_SIZE + space.md },
  toggle: {
    minHeight: controlSize.pill.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.selectedFill,
  },
  toggleText: { color: colors.onSelected },
  // The cards stacked behind a closed group.
  edge: {
    height: space.xs + 2,
    marginHorizontal: space.lg,
    borderBottomLeftRadius: radius.control,
    borderBottomRightRadius: radius.control,
    backgroundColor: colors.border,
  },
  edgeBack: { marginHorizontal: space.xl, opacity: 0.6 },
}));
