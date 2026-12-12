// The friendship buttons for another player (S20), moved out of
// profile-sheet.tsx in S22 so the player page shows the same ones: one main
// button (Add friend / Requested / Accept / Friends), Decline beside Accept,
// "Message <first name>" for a friend, and Unfriend / Keep friend. The server
// decides what's allowed (friend_status from player_profile_card): no button
// for yourself or between an adult and a minor (A5).
//
// R8: look 'hero' (the profile sheet's night hero) draws the same buttons as
// pills sized to their words, in a row that wraps; from 120% text they stack.
import type { Href } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useTextScale } from '@/lib/use-text-scale';
import { Button, Text } from '@/components/ui';
import { radius, space } from '@/constants/futty-theme';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  describeFriendError,
  friendAction,
  messageLabel,
  sendFriendRequest,
  unfriend,
  type ProfileCard,
} from '@/lib/friends';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { chatHref, describeMessageError, openFriendConversation } from '@/lib/messages';
import { makeStyles } from '@/lib/theme';

export type FriendActionsProps = {
  card: ProfileCard;
  /** The friendship as it is now, after a button. */
  onCard: (card: ProfileCard) => void;
  /** After the friendship changed (the Friends list reloads). */
  onChanged?: () => void;
  /** Leave for the chat. The sheet closes first and goes once it has gone;
   *  a screen just pushes. */
  onLeave: (href: Href) => void;
  /** Whose testIDs: the sheet's (kept from S20) or the player page's (S22). */
  testIDPrefix?: 'profile-sheet' | 'player-profile';
  /** R8: 'hero' for the profile sheet's night hero; 'block' (the player page) as before. */
  look?: 'block' | 'hero';
};

const SHEET_IDS = {
  problemTestID: 'profile-sheet-problem',
  requestTestID: 'profile-sheet-request-line',
  friendTestID: 'profile-sheet-friend',
  declineTestID: 'profile-sheet-decline',
  messageTestID: 'profile-sheet-message',
  unfriendTestID: 'profile-sheet-unfriend',
  keepTestID: 'profile-sheet-keep',
};

const PLAYER_PAGE_IDS = {
  problemTestID: 'player-profile-problem',
  requestTestID: 'player-profile-request-line',
  friendTestID: 'player-profile-friend',
  declineTestID: 'player-profile-decline',
  messageTestID: 'player-profile-message',
  unfriendTestID: 'player-profile-unfriend',
  keepTestID: 'player-profile-keep',
};

export function FriendActions({
  card,
  onCard,
  onChanged,
  onLeave,
  testIDPrefix: id = 'profile-sheet',
  look = 'block',
}: FriendActionsProps) {
  const styles = useStyles();
  const { large } = useTextScale();
  const { t } = useTranslation();
  const hero = look === 'hero';
  // The hero's pills fit their words; the player page's buttons share the row.
  const wide = !hero;
  const row = hero ? [styles.heroRow, large && styles.heroStack] : styles.actions;
  const cell = hero ? undefined : styles.grow;
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const action = friendAction(card.friend_status);
  // The ids are written out: .maestro's checks read them as written.
  const ids = id === 'player-profile' ? PLAYER_PAGE_IDS : SHEET_IDS;

  type Outcome = { error: { message: string } | null; next?: Partial<ProfileCard>; success?: boolean };

  async function run(key: string, work: () => Promise<Outcome>, done?: () => void) {
    if (busy) return;
    setBusy(key);
    setProblem(null);
    const { error, next, success } = await work();
    setBusy(null);
    if (error) {
      haptic.error();
      setProblem(describeFriendError(error));
      return;
    }
    if (success) haptic.success();
    onCard({ ...card, ...next });
    onChanged?.();
    done?.();
  }

  const none = { friend_status: 'none' as const, request_id: null };
  const noRequest = { error: { message: 'request_not_found' } };

  const add = () =>
    run('add', async () => {
      const { requestId, error } = await sendFriendRequest(card.profile_id);
      return { error, next: { friend_status: 'requested', request_id: requestId }, success: true };
    });
  const cancel = () =>
    run('main', async () =>
      card.request_id ? { error: (await cancelFriendRequest(card.request_id)).error, next: none } : noRequest,
    );
  const accept = () =>
    run('main', async () =>
      card.request_id
        ? {
            error: (await acceptFriendRequest(card.request_id)).error,
            next: { friend_status: 'friends', request_id: null },
            success: true,
          }
        : noRequest,
    );
  const decline = () =>
    run('decline', async () =>
      card.request_id ? { error: (await declineFriendRequest(card.request_id)).error, next: none } : noRequest,
    );
  const remove = () =>
    run('unfriend', async () => ({ error: (await unfriend(card.profile_id)).error, next: none }), () => setConfirming(false));

  async function message() {
    if (busy) return;
    setBusy('message');
    setProblem(null);
    const { conversationId, error } = await openFriendConversation(card.profile_id);
    setBusy(null);
    if (error || !conversationId) {
      setProblem(describeMessageError(error));
      return;
    }
    onLeave(chatHref(conversationId));
  }

  function main() {
    if (!action) return;
    if (action.kind === 'add') void add();
    else if (action.kind === 'cancel') void cancel();
    else if (action.kind === 'accept') void accept();
    else setConfirming(true);
  }

  return (
    <>
      {problem ? (
        <Text
          testID={ids.problemTestID}
          tone="danger"
          accessibilityRole="alert"
          style={hero ? styles.heroProblem : undefined}>
          {problem}
        </Text>
      ) : null}

      {/* Bug hunt 12 Dec (bug 20): what Accept and Decline answer. */}
      {action?.kind === 'accept' && !confirming ? (
        <Text
          testID={ids.requestTestID}
          variant="callout"
          tone={hero ? 'onNight' : 'inkMuted'}
          style={hero ? styles.heroRequest : undefined}>
          {t('friends.incomingRequest')}
        </Text>
      ) : null}
      {action && !confirming ? (
        <View style={row}>
          <View style={cell}>
            <Button
              testID={ids.friendTestID}
              label={action.label}
              variant={action.kind === 'add' || action.kind === 'accept' ? 'primary' : 'secondary'}
              onPress={main}
              loading={busy === 'add' || busy === 'main'}
              accessibilityHint={
                action.kind === 'cancel' ? t('friends.cancelHint') : action.kind === 'unfriend' ? t('friends.unfriendHint') : undefined
              }
              fullWidth={wide}
            />
          </View>
          {action.kind === 'accept' ? (
            <View style={cell}>
              <Button
                testID={ids.declineTestID}
                label={t('friends.decline')}
                variant="secondary"
                onPress={() => void decline()}
                loading={busy === 'decline'}
                fullWidth={wide}
              />
            </View>
          ) : null}
          {card.friend_status === 'friends' ? (
            <View style={cell}>
              <Button
                testID={ids.messageTestID}
                label={messageLabel(card.first_name)}
                onPress={() => void message()}
                loading={busy === 'message'}
                fullWidth={wide}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {confirming ? (
        <View style={row}>
          <View style={cell}>
            <Button
              testID={ids.unfriendTestID}
              label={t('friends.unfriend')}
              variant="destructive"
              onPress={() => void remove()}
              loading={busy === 'unfriend'}
              fullWidth={wide}
            />
          </View>
          <View style={cell}>
            <Button
              testID={ids.keepTestID}
              label={t('friends.keep')}
              variant="secondary"
              onPress={() => setConfirming(false)}
              fullWidth={wide}
            />
          </View>
        </View>
      ) : null}
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  actions: { flexDirection: 'row', gap: space.sm },
  grow: { flex: 1 },
  heroRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
  heroStack: { flexDirection: 'column', alignItems: 'center' },
  heroRequest: { textAlign: 'center' },
  // On the night hero: danger text on its light pill, so it reads.
  heroProblem: {
    alignSelf: 'center',
    textAlign: 'center',
    overflow: 'hidden',
    backgroundColor: colors.dangerLight,
    borderRadius: radius.card,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
}));
