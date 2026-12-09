import { Pressable, View } from 'react-native';

import type { ChatLook } from '@/components/messages/chat-look';
import { Avatar } from '@/components/ui/avatar';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { clockTime, tickLabel, type Tick } from '@/lib/messages';
import { makeStyles, useTheme } from '@/lib/theme';

const TICK_ICONS: Record<Tick, IconSymbolName[]> = {
  sending: ['clock.fill'],
  failed: ['exclamationmark.circle.fill'],
  sent: ['checkmark'],
  delivered: ['checkmark', 'checkmark'],
  read: ['checkmark.circle.fill'],
};

/** R8: the sender's circle beside their messages (and the room it keeps). */
const SENDER_CIRCLE = space.xxl;

export type ChatBubbleProps = {
  body: string;
  createdAt: string;
  mine: boolean;
  /** Mine only. */
  tick?: Tick | null;
  firstInGroup: boolean;
  /** The last of a run from one sender gets the tail. */
  lastInGroup: boolean;
  onLongPress?: () => void;
  /** A failed one of mine: tap to send again. */
  onRetry?: () => void;
  testID?: string;
  /** R8: 'pills' (Fixture chat): mine on night; theirs with the sender's
   *  name above the first of a run and their circle beside the last. */
  look?: ChatLook;
  /** 'pills' only: who sent theirs (in Fixture chat, the team). */
  senderName?: string;
};

/**
 * One message, WhatsApp-style: mine on the right on green with greenInk
 * text, theirs on the left on surface. The time (and my ticks) sit inside.
 * Ticks differ in shape, not only colour: one check sent, two delivered, a
 * filled check read.
 */
export function ChatBubble({
  body,
  createdAt,
  mine,
  tick,
  firstInGroup,
  lastInGroup,
  onLongPress,
  onRetry,
  testID,
  look = 'classic',
  senderName,
}: ChatBubbleProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const pills = look === 'pills';
  const sender = pills && !mine ? senderName?.trim() || null : null;
  const time = clockTime(createdAt);
  const failed = tick === 'failed';
  const bodyTone = mine ? (pills ? 'onNight' : 'greenInk') : 'ink';
  const metaTone = mine ? (pills ? 'onNightMuted' : 'greenInk') : 'inkMuted';
  const tickColour = failed ? colors.danger : pills ? colors.onNight : colors.greenInk;
  const who = mine ? t('messages.you') : (sender ?? t('messages.them'));
  const label = [who, body, time, tick ? tickLabel(tick) : null].filter(Boolean).join(', ');

  const bubble = (
    <Pressable
      testID={testID ?? (mine ? 'bubble-mine' : 'bubble-theirs')}
      accessibilityRole={failed ? 'button' : undefined}
      accessibilityLabel={label}
      accessibilityHint={failed ? t('messages.retryHint') : undefined}
      accessibilityActions={onLongPress ? [{ name: 'longpress', label: t('messages.copyOrReport') }] : undefined}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'longpress') onLongPress?.();
      }}
      onPress={failed ? onRetry : undefined}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={[
        styles.bubble,
        mine ? (pills ? styles.mineNight : styles.mine) : styles.theirs,
        pills && !mine && styles.theirsPills,
        lastInGroup && (mine ? styles.tailMine : styles.tailTheirs),
        tick === 'sending' && styles.sending,
      ]}>
      <Text variant="body" tone={bodyTone} selectable={false}>
        {body}
      </Text>
      <View style={styles.meta}>
        <Text variant="caption" tone={metaTone} tabular>
          {time}
        </Text>
        {mine && tick ? (
          <View testID={`tick-${tick}`} style={styles.ticks}>
            {TICK_ICONS[tick].map((icon, i) => (
              <IconSymbol
                key={i}
                name={icon}
                size={ICON.small * 0.7}
                color={tickColour}
                style={i > 0 ? styles.secondTick : undefined}
              />
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );

  const failedLine = failed ? (
    <Text variant="caption" tone="danger" style={styles.failedLine}>
      {t('messages.notSentRetry')}
    </Text>
  ) : null;

  if (pills && !mine) {
    return (
      <View style={[styles.theirsRow, firstInGroup && styles.groupStart]}>
        {/* A fixed slot, so every bubble of a run lines up. */}
        <View testID="bubble-sender-slot" style={styles.senderSlot}>
          {lastInGroup && sender ? (
            <View testID="bubble-sender-avatar" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Avatar name={sender} size={SENDER_CIRCLE} />
            </View>
          ) : null}
        </View>
        <View style={styles.theirsColumn}>
          {firstInGroup && sender ? (
            <Text
              testID="bubble-sender"
              variant="caption"
              tone="inkMuted"
              style={styles.senderName}
              accessibilityElementsHidden
              importantForAccessibility="no">
              {sender}
            </Text>
          ) : null}
          {bubble}
          {failedLine}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.row, mine && styles.rowMine, firstInGroup && styles.groupStart]}>
      {bubble}
      {failedLine}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { alignItems: 'flex-start', paddingHorizontal: space.md, paddingTop: space.xs / 2 },
  rowMine: { alignItems: 'flex-end' },
  groupStart: { paddingTop: space.sm },
  bubble: {
    maxWidth: '80%',
    borderRadius: radius.card,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.xs,
    gap: space.xs / 2,
  },
  mine: { backgroundColor: colors.green },
  mineNight: { backgroundColor: colors.night },
  theirs: { backgroundColor: colors.surface, borderWidth: hairline, borderColor: colors.border },
  // R8: no heavy borders; the white bubble sits on the canvas.
  theirsPills: { borderWidth: 0, maxWidth: '100%' },
  // The tail: the corner on the sender's side goes almost square.
  tailMine: { borderBottomRightRadius: space.xs },
  tailTheirs: { borderBottomLeftRadius: space.xs },
  sending: { opacity: 0.7 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.xs },
  ticks: { flexDirection: 'row', alignItems: 'center' },
  secondTick: { marginLeft: -space.sm },
  failedLine: { paddingTop: space.xs / 2 },
  theirsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.xs / 2,
    paddingRight: '20%',
  },
  senderSlot: { width: SENDER_CIRCLE, alignItems: 'center', justifyContent: 'flex-end' },
  theirsColumn: { flexShrink: 1, alignItems: 'flex-start' },
  senderName: { paddingLeft: space.sm, paddingBottom: space.xs / 2 },
}));
