// S20A (c): futty.app/i/<code> (an invite link; PR 252 opens it in the app).
// Signed out, the code is kept and sign-in opens: Home redeems it once he's
// in. Signed in without a date of birth (needs_dob), the same, via the date
// of birth screen. Signed in, the link is redeemed: a friend request to its owner (and,
// once the owner accepts, the game it carries). One line says what happened.
//
// Not listed in app/_layout.tsx: like p/[username].tsx, the route works on
// its own and handles a signed-out player itself.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { Button, Card, SkeletonText, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { FRIENDS_HREF } from '@/lib/friends';
import { haptic } from '@/lib/haptics';
import {
  CODE_PATTERN,
  describeRedeem,
  redeemInviteLink,
  savePendingInviteCode,
  type Redeemed,
} from '@/lib/invite-links';
import { makeStyles } from '@/lib/theme';

type State = { status: 'loading' } | { status: 'error' } | { status: 'done'; redeemed: Redeemed };

function done() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function InviteLinkScreen() {
  return (
    <ProfileSheetHost>
      <InviteLinkScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function InviteLinkScreenContent() {
  const openPlayer = useOpenPlayer();
  const styles = useStyles();
  const { code = '' } = useLocalSearchParams<{ code?: string }>();
  const { user } = useAuth();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!user) {
      // Kept for Home, which redeems it once he's signed in.
      void (CODE_PATTERN.test(code) ? savePendingInviteCode(code) : Promise.resolve()).then(() =>
        router.replace('/sign-in'),
      );
      return;
    }
    let live = true;
    setState({ status: 'loading' });
    redeemInviteLink(code).then(
      (r) => {
        if (!live) return;
        if ('error' in r) {
          setState({ status: 'error' });
          return;
        }
        if (r.result === 'needs_dob') {
          // No date of birth yet: kept for Home, which redeems it once it's
          // saved (or drops it if the account locks). No error line.
          void savePendingInviteCode(code).then(() => router.replace('/date-of-birth'));
          return;
        }
        if (r.result === 'request_sent' || r.result === 'game_invite_sent') haptic.success();
        setState({ status: 'done', redeemed: r });
      },
      () => live && setState({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [user, code, attempt]);

  return (
    <View style={styles.screen} testID="invite-link-screen">
      <Stack.Screen options={{ headerShown: false }} />
      <Card style={styles.card}>
        {!user || state.status === 'loading' ? (
          <View testID="invite-link-loading">
            <SkeletonText lines={2} />
          </View>
        ) : null}

        {user && state.status === 'error' ? (
          <>
            <Text accessibilityLiveRegion="polite">{describeRedeem('error')}</Text>
            <Button testID="invite-link-retry" label="Try again" onPress={retry} />
          </>
        ) : null}

        {user && state.status === 'done' ? (
          <>
            {/* Only when the server names the owner: a refusal names nobody. */}
            {state.redeemed.ownerId && state.redeemed.ownerUsername ? (
              <Button
                testID="invite-link-owner"
                variant="plain"
                label={`@${state.redeemed.ownerUsername}`}
                onPress={() => openPlayer(state.redeemed.ownerId)}
              />
            ) : null}
            <Text accessibilityLiveRegion="polite">{describeRedeem(state.redeemed.result)}</Text>
            {state.redeemed.result === 'request_incoming' ? (
              <Button testID="invite-link-open-friends" label="Open friends" onPress={() => router.replace(FRIENDS_HREF)} />
            ) : (
              <Button testID="invite-link-done" label="Done" onPress={done} />
            )}
          </>
        ) : null}
      </Card>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas, justifyContent: 'center', padding: space.lg },
  card: { gap: space.md, alignItems: 'stretch' },
}));
