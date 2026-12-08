import { useState, type ReactNode } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import type { ChatLook } from '@/components/messages/chat-look';
import { DISABLED_OPACITY, ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, hairline, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { draftState, INPUT_MAX_LINES, MESSAGE_MAX_LENGTH, tooLongLine } from '@/lib/messages';
import { makeStyles, useTheme } from '@/lib/theme';

export type ChatInputProps = {
  /** Sends the trimmed text; resolves false when it didn't go (the text stays). */
  onSend: (body: string) => Promise<boolean> | boolean;
  disabled?: boolean;
  placeholder?: string;
  /** Put the text back when the send fails (chats without a retry bubble). */
  keepOnFailure?: boolean;
  /** Left of the field (Futty AI: the attach button). */
  leading?: ReactNode;
  /** Above the bar (Futty AI: the photos about to be sent). */
  above?: ReactNode;
  /** Send with no text (Futty AI: photos alone). */
  canSendEmpty?: boolean;
  /** R8: 'pills' (Fixture chat): a 48 pt pill field and a green circle Send
   *  that always sits in its place, off until there is something to send. */
  look?: ChatLook;
};

/**
 * The growing input (up to five lines, then it scrolls) and a round send
 * button that appears once there is text. The draft clears as soon as the
 * message is on its way: a failed one stays in the list with a retry.
 */
export function ChatInput({
  onSend,
  disabled = false,
  placeholder,
  keepOnFailure = false,
  leading,
  above,
  canSendEmpty = false,
  look = 'classic',
}: ChatInputProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors, type, maxFontSizeMultiplier } = useTheme();
  const [text, setText] = useState('');
  const draft = draftState(text);
  const canSend = draft.canSend || (canSendEmpty && draft.body === '');
  const maxHeight = type.body.lineHeight * INPUT_MAX_LINES + space.sm * 2;
  const pills = look === 'pills';
  const ready = canSend && !disabled;

  function send() {
    if (!canSend || disabled) return;
    haptic.tap();
    setText('');
    const sent = draft.body;
    void Promise.resolve(onSend(sent)).then((ok) => {
      if (ok) haptic.success();
      else if (keepOnFailure) setText((now) => (now === '' ? sent : now));
    });
  }

  return (
    <View style={[styles.wrap, pills && styles.wrapPills]}>
      {above}
      <View style={styles.bar}>
        {leading}
        <View style={styles.field}>
          <TextInput
            testID="chat-input"
            accessibilityLabel={t('messages.input')}
            value={text}
            onChangeText={setText}
            placeholder={placeholder ?? t('messages.input')}
            placeholderTextColor={colors.muted}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            multiline
            editable={!disabled}
            maxLength={MESSAGE_MAX_LENGTH + 50}
            style={[styles.input, pills && styles.inputPill, type.body, { color: colors.ink, maxHeight }]}
          />
          {draft.tooLong ? (
            <Text variant="caption" tone="danger" accessibilityLiveRegion="polite">
              {tooLongLine()}
            </Text>
          ) : null}
        </View>
        {pills ? (
          <Pressable
            testID="chat-send"
            accessibilityRole="button"
            accessibilityLabel={t('messages.send')}
            accessibilityState={{ disabled: !ready }}
            disabled={!ready}
            onPress={send}
            style={({ pressed }) => [styles.send, styles.sendPill, !ready && styles.off, pressed && styles.pressed]}>
            <IconSymbol name="paperplane.fill" size={ICON.small} color={colors.greenInk} />
          </Pressable>
        ) : ready ? (
          <Pressable
            testID="chat-send"
            accessibilityRole="button"
            accessibilityLabel={t('messages.send')}
            onPress={send}
            style={({ pressed }) => [styles.send, pressed && styles.pressed]}>
            <IconSymbol name="paperplane.fill" size={ICON.small} color={colors.greenInk} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: {
    borderTopWidth: hairline,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  field: { flex: 1, gap: space.xs },
  input: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.lg,
    paddingTop: space.sm + space.xs / 2,
    paddingBottom: space.sm + space.xs / 2,
    borderRadius: radius.sheet,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
  },
  send: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
  // R8: 48 pt, and a radius of half that: a pill at one line, the card
  // radius once it grows (multi-line text uses the card radius).
  inputPill: { minHeight: controlSize.input, borderRadius: radius.card, backgroundColor: colors.surface },
  sendPill: { width: controlSize.input, height: controlSize.input },
  off: { opacity: DISABLED_OPACITY },
  // On the canvas, so the white pill field stands out.
  wrapPills: { backgroundColor: colors.canvas, borderTopWidth: 0 },
}));
