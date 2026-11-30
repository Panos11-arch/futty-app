// The friendship buttons for another player (S20), moved out of
// profile-sheet.tsx in S22 so the player page shows the same ones: one main
// button (Add friend / Requested / Accept / Friends), Decline beside Accept,
// "Message <first name>" for a friend, and Unfriend / Keep friend. The server
// decides what's allowed (friend_status from player_profile_card): no button
// for yourself or between an adult and a minor (A5).
import type { Href } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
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
};

const SHEET_IDS = {
  problemTestID: 'profile-sheet-problem',
  friendTestID: 'profile-sheet-friend',
  declineTestID: 'profile-sheet-decline',
  messageTestID: 'profile-sheet-message',
  unfriendTestID: 'profile-sheet-unfriend',
  keepTestID: 'profile-sheet-keep',
};

const PLAYER_PAGE_IDS = {
  problemTestID: 'player-profile-problem',
  friendTestID: 'player-profile-friend',
  declineTestID: 'player-profile-decline',
  messageTestID: 'player-profile-message',
  unfriendTestID: 'player-profile-unfriend',
  keepTestID: 'player-profile-keep',
};

export function FriendActions({ card, onCard, onChanged, onLeave, testIDPrefix: id = 'profile-sheet' }: FriendActionsProps) {
  const styles = useStyles();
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
        <Text testID={ids.problemTestID} tone="danger" accessibilityRole="alert">
          {problem}
        </Text>
      ) : null}

      {action && !confirming ? (
        <View style={styles.actions}>
          <View style={styles.grow}>
            <Button
              testID={ids.friendTestID}
              label={action.label}
              variant={action.kind === 'add' || action.kind === 'accept' ? 'primary' : 'secondary'}
              onPress={main}
              loading={busy === 'add' || busy === 'main'}
              accessibilityHint={
                action.kind === 'cancel' ? 'Cancels your request' : action.kind === 'unfriend' ? 'Shows Unfriend' : undefined
              }
              fullWidth
            />
          </View>
          {action.kind === 'accept' ? (
            <View style={styles.grow}>
              <Button
                testID={ids.declineTestID}
                label="Decline"
                variant="secondary"
                onPress={() => void decline()}
                loading={busy === 'decline'}
                fullWidth
              />
            </View>
          ) : null}
          {card.friend_status === 'friends' ? (
            <View style={styles.grow}>
              <Button
                testID={ids.messageTestID}
                label={messageLabel(card.first_name)}
                onPress={() => void message()}
                loading={busy === 'message'}
                fullWidth
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {confirming ? (
        <View style={styles.actions}>
          <View style={styles.grow}>
            <Button
              testID={ids.unfriendTestID}
              label="Unfriend"
              variant="destructive"
              onPress={() => void remove()}
              loading={busy === 'unfriend'}
              fullWidth
            />
          </View>
          <View style={styles.grow}>
            <Button testID={ids.keepTestID} label="Keep friend" variant="secondary" onPress={() => setConfirming(false)} fullWidth />
          </View>
        </View>
      ) : null}
    </>
  );
}

const useStyles = makeStyles(() => ({
  actions: { flexDirection: 'row', gap: space.sm },
  grow: { flex: 1 },
}));
