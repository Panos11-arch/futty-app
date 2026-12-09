import { Pressable, View } from 'react-native';

import { UnreadBadge, unreadLabel } from '@/components/messages/unread-badge';
import { Avatar } from '@/components/ui/avatar';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { inboxTime, kitOf, type InboxRow as Row } from '@/lib/messages';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export type InboxRowProps = {
  row: Row;
  onOpen: () => void;
  /** The avatar and the name open their profile (or their team, when it has no captain). */
  onOpenProfile?: () => void;
  /** The team's name opens the team page. */
  onOpenTeam?: () => void;
  now?: Date;
};

/** The avatar at the start of a chat's pill (Futty Redesign 2, 09). */
export const INBOX_AVATAR = 48;

/** One pill: avatar, name, team, the last message, its time and the unread count. */
export function InboxRow({ row, onOpen, onOpenProfile, onOpenTeam, now }: InboxRowProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const unread = row.unread > 0;
  const preview = row.last_mine ? t('messages.youSaid', { body: row.last_body }) : row.last_body;
  const label = [
    row.title,
    row.subtitle,
    preview,
    inboxTime(row.last_at, now),
    unreadLabel(row.unread),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={styles.row}>
      <Pressable
        testID={`inbox-avatar-${row.id}`}
        accessibilityRole="button"
        accessibilityLabel={t('messages.profileOf', { name: row.title })}
        onPress={onOpenProfile}
        disabled={!onOpenProfile}
        style={styles.avatar}>
        <Avatar name={row.title} kit={kitOf(row)} size={INBOX_AVATAR} />
      </Pressable>
      <Pressable
        testID={`inbox-row-${row.id}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onOpen}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
        <View style={styles.text}>
          <Pressable
            testID={`inbox-name-${row.id}`}
            accessibilityRole="button"
            accessibilityLabel={t('messages.open', { name: row.title })}
            onPress={onOpenProfile}
            disabled={!onOpenProfile}
            hitSlop={NAME_SLOP}
            style={styles.fit}>
            <Text variant="headline">
              {row.title}
            </Text>
          </Pressable>
          {row.subtitle && row.subtitle !== row.title ? (
            <Pressable
              testID={`inbox-team-${row.id}`}
              accessibilityRole="button"
              accessibilityLabel={t('messages.open', { name: row.subtitle })}
              onPress={onOpenTeam}
              disabled={!onOpenTeam}
              style={styles.fit}>
              <Text variant="caption" tone="inkMuted">
                {row.subtitle}
              </Text>
            </Pressable>
          ) : null}
          <Text variant="callout" tone={unread ? 'ink' : 'inkMuted'} numberOfLines={1}>
            {preview}
          </Text>
        </View>
        <View style={styles.end}>
          <StatusPill label={inboxTime(row.last_at, now)} size="sm" testID={`inbox-time-${row.id}`} />
          <UnreadBadge count={row.unread} testID={`inbox-unread-${row.id}`} />
        </View>
      </Pressable>
    </View>
  );
}

/** Up and sideways only: below the name, the tap is the chat's. */
const NAME_SLOP = { top: space.md, left: space.xs, right: space.xs };

const useStyles = makeStyles(({ colors }) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingLeft: space.sm,
    paddingRight: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  avatar: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, minHeight: INBOX_AVATAR, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pressed: { opacity: 0.8 },
  text: { flex: 1, gap: space.xs / 2 },
  fit: { alignSelf: 'flex-start', maxWidth: '100%' },
  end: { alignItems: 'flex-end', gap: space.xs },
}));
